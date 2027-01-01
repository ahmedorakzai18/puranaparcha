import {
  DEPARTMENTS,
  EXAM_TYPES,
  SAMPLE_PAPERS,
  STANDARD_SEMESTERS,
  TEACHER_ALIASES,
  UNIDENTIFIED_TEACHER,
  UNKNOWN_SEMESTER_LABEL,
  deriveSubjects,
  formatSemester,
  getDepartmentBySlug,
  getPaperPath,
  getSemesterByValue,
  getVisiblePapers,
  normalizeCourseCode,
  resolveCanonicalTeacher,
  type ExamType,
  type PaperStatus,
  type SamplePaper,
  type Subject,
  type SubjectOffering,
} from "./catalog";
import { scoreSubjectForQuery } from "./search";

export type FilterSelection = {
  department?: string | null;
  semester?: string | null;
  /** Subject slug, exact subject name, or course code. */
  subject?: string | null;
  exam?: ExamType | null;
  year?: number | null;
  /** Canonical teacher name or "Unidentified". */
  teacher?: string | null;
  section?: string | null;
  status?: PaperStatus | null;
};

export type FilterOption<T extends string | number = string> = {
  value: T;
  label: string;
  count: number;
  disabled: boolean;
  /** True for departments with no recorded papers/subjects in the archive yet. */
  comingSoon?: boolean;
};

export type CascadingFilterOptions = {
  departments: FilterOption<string>[];
  semesters: FilterOption<string>[];
  subjects: FilterOption<string>[];
  exams: FilterOption<ExamType>[];
  years: FilterOption<number>[];
  teachers: FilterOption<string>[];
};

export type FilterMatchSummary = {
  count: number;
  papers: SamplePaper[];
  /** Paper ID when count === 1 for direct detail navigation; otherwise null. */
  singleMatchId: string | null;
  /** Canonical paper detail path when count === 1; otherwise null. */
  singleMatchPath: string | null;
};

export type SubjectLookupResult = {
  subject: Subject;
  exactCodeMatch: boolean;
  exactAliasMatch: boolean;
  score: number;
  count: number;
  /** Set only when the subject maps unambiguously to a single {department, semester}. */
  autoFill: SubjectOffering | null;
};

type FilterKey =
  | "department"
  | "semester"
  | "subject"
  | "exam"
  | "year"
  | "teacher"
  | "section"
  | "status";

function resolveDepartmentFilter(raw: string): string {
  return getDepartmentBySlug(raw)?.slug ?? raw.trim().toLowerCase();
}

function resolveSemesterFilter(raw: string): string {
  return getSemesterByValue(raw)?.label ?? raw.trim();
}

function matchesSubjectValue(paper: SamplePaper, rawSubject: string): boolean {
  const trimmed = rawSubject.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  const normalizedCode = normalizeCourseCode(trimmed);
  return (
    paper.courseSlug.toLowerCase() === lower ||
    paper.course.toLowerCase() === lower ||
    (paper.normalizedCourseCode !== null &&
      normalizedCode !== null &&
      paper.normalizedCourseCode === normalizedCode)
  );
}

export function matchesFilterSelection(
  paper: SamplePaper,
  selection: FilterSelection,
  skipKey?: FilterKey,
  teacherAliases: Record<string, string> = TEACHER_ALIASES,
): boolean {
  if (skipKey !== "department" && selection.department) {
    if (paper.department !== resolveDepartmentFilter(selection.department)) {
      return false;
    }
  }
  if (skipKey !== "semester" && selection.semester) {
    if (formatSemester(paper.semester) !== resolveSemesterFilter(selection.semester)) {
      return false;
    }
  }
  if (skipKey !== "subject" && selection.subject) {
    if (!matchesSubjectValue(paper, selection.subject)) {
      return false;
    }
  }
  if (skipKey !== "exam" && selection.exam) {
    if (paper.examType !== selection.exam) {
      return false;
    }
  }
  if (skipKey !== "year" && selection.year !== null && selection.year !== undefined) {
    if (paper.year !== selection.year) {
      return false;
    }
  }
  if (skipKey !== "teacher" && selection.teacher) {
    const paperTeacher = resolveCanonicalTeacher(paper.teacher, teacherAliases);
    const filterTeacher = resolveCanonicalTeacher(selection.teacher, teacherAliases);
    if (paperTeacher !== filterTeacher) {
      return false;
    }
  }
  if (skipKey !== "section" && selection.section) {
    if ((paper.section?.trim() ?? "") !== selection.section.trim()) {
      return false;
    }
  }
  if (skipKey !== "status" && selection.status) {
    if (paper.status !== selection.status) {
      return false;
    }
  }
  return true;
}

/** Filters non-withdrawn papers matching any partial selection (including subject-first). */
export function filterPapers(
  selection: FilterSelection = {},
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
  teacherAliases: Record<string, string> = TEACHER_ALIASES,
): SamplePaper[] {
  return getVisiblePapers(papers).filter((paper) =>
    matchesFilterSelection(paper, selection, undefined, teacherAliases),
  );
}

/**
 * Returns live match count, matching papers, and single-match direct navigation
 * info when count === 1.
 */
export function getMatchSummary(
  selection: FilterSelection = {},
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
  teacherAliases: Record<string, string> = TEACHER_ALIASES,
): FilterMatchSummary {
  const matched = filterPapers(selection, papers, teacherAliases);
  const single = matched.length === 1 ? matched[0] : null;
  return {
    count: matched.length,
    papers: matched,
    singleMatchId: single ? single.id : null,
    singleMatchPath: single ? getPaperPath(single) : null,
  };
}

/**
 * Derives cascading filter options with real counts for every option.
 * Each group is counted against all other active selections so both
 * top-down (Department -> Semester -> Subject -> Exam/Year/Teacher) and
 * subject-first flows stay accurate. Zero-count options are included with
 * disabled: true.
 */
export function getCascadingFilterOptions(
  selection: FilterSelection = {},
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
  teacherAliases: Record<string, string> = TEACHER_ALIASES,
): CascadingFilterOptions {
  const visiblePapers = getVisiblePapers(papers);
  const deptPool = visiblePapers.filter((p) =>
    matchesFilterSelection(p, selection, "department", teacherAliases),
  );
  const semesterPool = visiblePapers.filter((p) =>
    matchesFilterSelection(p, selection, "semester", teacherAliases),
  );
  const subjectPool = visiblePapers.filter((p) =>
    matchesFilterSelection(p, selection, "subject", teacherAliases),
  );
  const examPool = visiblePapers.filter((p) =>
    matchesFilterSelection(p, selection, "exam", teacherAliases),
  );
  const yearPool = visiblePapers.filter((p) =>
    matchesFilterSelection(p, selection, "year", teacherAliases),
  );
  const teacherPool = visiblePapers.filter((p) =>
    matchesFilterSelection(p, selection, "teacher", teacherAliases),
  );

  const departmentsWithAnyPapers = new Set(visiblePapers.map((p) => p.department));
  const departments: FilterOption<string>[] = DEPARTMENTS.map((dept) => {
    const count = deptPool.filter((p) => p.department === dept.slug).length;
    return {
      value: dept.slug,
      label: dept.name,
      count,
      disabled: count === 0,
      comingSoon: !departmentsWithAnyPapers.has(dept.slug),
    };
  });

  const semesterLabels: string[] = STANDARD_SEMESTERS.map((sem) => sem.label);
  const hasUnknownSemester = visiblePapers.some(
    (p) => formatSemester(p.semester) === UNKNOWN_SEMESTER_LABEL,
  );
  if (hasUnknownSemester) {
    semesterLabels.push(UNKNOWN_SEMESTER_LABEL);
  }
  const semesters: FilterOption<string>[] = semesterLabels.map((label) => {
    const count = semesterPool.filter(
      (p) => formatSemester(p.semester) === label,
    ).length;
    return {
      value: label,
      label,
      count,
      disabled: count === 0,
    };
  });

  const allSubjects = deriveSubjects(visiblePapers);
  const subjects: FilterOption<string>[] = allSubjects.map((subject) => {
    const target = subject.normalizedCourseCode ?? subject.slug;
    const count = subjectPool.filter((p) =>
      matchesSubjectValue(p, target),
    ).length;
    return {
      value: subject.slug,
      label: subject.courseCode
        ? `${subject.courseCode} — ${subject.name}`
        : subject.name,
      count,
      disabled: count === 0,
    };
  });

  const exams: FilterOption<ExamType>[] = EXAM_TYPES.map((exam) => {
    const count = examPool.filter((p) => p.examType === exam).length;
    return {
      value: exam,
      label: exam,
      count,
      disabled: count === 0,
    };
  });

  const allYears = Array.from(new Set(visiblePapers.map((p) => p.year))).sort(
    (a, b) => b - a,
  );
  const years: FilterOption<number>[] = allYears.map((year) => {
    const count = yearPool.filter((p) => p.year === year).length;
    return {
      value: year,
      label: String(year),
      count,
      disabled: count === 0,
    };
  });

  const allTeachers = Array.from(
    new Set(
      visiblePapers.map((p) => resolveCanonicalTeacher(p.teacher, teacherAliases)),
    ),
  ).sort((a, b) => {
    if (a === UNIDENTIFIED_TEACHER) return 1;
    if (b === UNIDENTIFIED_TEACHER) return -1;
    return a.localeCompare(b);
  });
  const teachers: FilterOption<string>[] = allTeachers.map((teacher) => {
    const count = teacherPool.filter(
      (p) => resolveCanonicalTeacher(p.teacher, teacherAliases) === teacher,
    ).length;
    return {
      value: teacher,
      label: teacher,
      count,
      disabled: count === 0,
    };
  });

  return {
    departments,
    semesters,
    subjects,
    exams,
    years,
    teachers,
  };
}

/**
 * Looks up subjects using existing alias/course-code normalization and exact-code
 * pinning from src/lib/search.ts (scoreSubjectForQuery).
 */
export function lookupSubjects(
  rawQuery: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): SubjectLookupResult[] {
  const visiblePapers = getVisiblePapers(papers);
  const subjects = deriveSubjects(visiblePapers);
  const trimmed = rawQuery.trim();

  if (!trimmed) {
    return subjects.map((subject) => ({
      subject,
      exactCodeMatch: false,
      exactAliasMatch: false,
      score: 0,
      count: visiblePapers.filter((p) =>
        matchesSubjectValue(p, subject.normalizedCourseCode ?? subject.slug),
      ).length,
      autoFill: subject.offerings.length === 1 ? subject.offerings[0] : null,
    }));
  }

  const results: SubjectLookupResult[] = [];
  for (const subject of subjects) {
    const scored = scoreSubjectForQuery(subject, trimmed);
    if (!scored.matched) continue;

    const count = visiblePapers.filter((p) =>
      matchesSubjectValue(p, subject.normalizedCourseCode ?? subject.slug),
    ).length;

    results.push({
      subject,
      exactCodeMatch: scored.exactCode,
      exactAliasMatch: scored.exactAlias,
      score: scored.score,
      count,
      autoFill: subject.offerings.length === 1 ? subject.offerings[0] : null,
    });
  }

  return results.sort((a, b) => {
    if (a.exactCodeMatch !== b.exactCodeMatch) {
      return a.exactCodeMatch ? -1 : 1;
    }
    if (a.exactAliasMatch !== b.exactAliasMatch) {
      return a.exactAliasMatch ? -1 : 1;
    }
    if (b.score !== a.score) return b.score - a.score;
    const aHas = a.count > 0 ? 1 : 0;
    const bHas = b.count > 0 ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;
    return a.subject.name.localeCompare(b.subject.name);
  });
}

/**
 * Returns {department, semester} to auto-fill when a subject has exactly one
 * unambiguous offering; returns null if missing or shared across offerings.
 */
export function getSubjectAutoFill(
  subjectKey: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): SubjectOffering | null {
  const subjects = deriveSubjects(papers);
  const lower = subjectKey.trim().toLowerCase();
  const normalizedCode = normalizeCourseCode(subjectKey);

  const match = subjects.find(
    (s) =>
      s.slug.toLowerCase() === lower ||
      s.name.toLowerCase() === lower ||
      (s.normalizedCourseCode !== null &&
        normalizedCode !== null &&
        s.normalizedCourseCode === normalizedCode),
  );
  if (!match || match.offerings.length !== 1) {
    return null;
  }
  return match.offerings[0];
}
