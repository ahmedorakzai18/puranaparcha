import {
  DEPARTMENTS,
  SAMPLE_PAPERS,
  UNIDENTIFIED_TEACHER,
  deriveSubjects,
  formatSemester,
  getCoursePath,
  getDepartmentBySlug,
  getDepartmentExamPath,
  getDepartmentExamYearPath,
  getDepartmentPath,
  getPaperPath,
  getSemesterBySlug,
  getSemesterByValue,
  getSemesterPath,
  getSemesterSlug,
  getVisiblePapers,
  normalizeCourseCode,
  parseExamSegment,
  resolveCanonicalTeacher,
  type Department,
  type ExamType,
  type SamplePaper,
  type SemesterDefinition,
  type Subject,
} from "./catalog";
import type { FilterSelection } from "./filters";
import type { SearchSort } from "./search";

/**
 * Static child segments under /departments/[dept]/ that must never be treated
 * as exam slugs even if routed through a dynamic segment.
 */
export const RESERVED_DEPARTMENT_SEGMENTS = new Set(["courses", "semesters"]);

export type PathFilterInput = {
  department?: string | null;
  semester?: string | null;
  subject?: string | null;
  exam?: ExamType | null;
  year?: number | null;
};

export type PaperRouteState = {
  department: string | null;
  /** Canonical semester label (e.g. "Semester III") or raw invalid string when explicitly supplied. */
  semester: string | null;
  /** Canonical subject slug (e.g. "data-structures") or raw invalid string when explicitly supplied. */
  subject: string | null;
  exam: ExamType | null;
  year: number | null;
  /** Canonical teacher name, UNIDENTIFIED_TEACHER, or null. */
  teacher: string | null;
  section: string | null;
  q: string;
  sort: SearchSort;
  page: number;
};

export type ResultsRouteInput = Partial<FilterSelection> & {
  q?: string | null;
  sort?: SearchSort | null;
  page?: number | null;
};

export type RawQueryParams =
  | URLSearchParams
  | { getAll(name: string): string[]; get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

export type InvalidQueryFilter = {
  key: "dept" | "semester" | "subject" | "exam" | "year";
  value: string;
};

export type ParsedResultsRoute = {
  state: PaperRouteState;
  /** Which filter keys were locked by the URL path (never overridden by query). */
  pathLockedKeys: Set<"department" | "semester" | "subject" | "exam" | "year">;
  /** Query filter values that could not be matched to catalog values. */
  invalidQueryFilters: InvalidQueryFilter[];
};

const VALID_YEAR_RE = /^\d{4}$/;
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

export function getDefaultSort(q?: string | null): SearchSort {
  return q && q.trim() ? "best" : "year";
}

function getAllQueryValues(params: RawQueryParams, key: string): string[] {
  if (
    typeof (params as URLSearchParams).getAll === "function" &&
    !(params instanceof Array)
  ) {
    return (params as URLSearchParams).getAll(key);
  }
  const record = params as Record<string, string | string[] | undefined>;
  const value = record[key];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value;
  return [];
}

function getFirstNonEmpty(params: RawQueryParams, key: string): string {
  for (const raw of getAllQueryValues(params, key)) {
    const trimmed = raw.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

/** Validates a department slug, legacy slug, or unique exact department alias against DEPARTMENTS. */
export function validateDepartmentParam(
  raw: string | null | undefined,
): Department | undefined {
  if (!raw || !raw.trim()) return undefined;
  const direct = getDepartmentBySlug(raw);
  if (direct) return direct;
  const lower = raw.trim().toLowerCase();
  const aliasMatches = DEPARTMENTS.filter((dept) =>
    dept.aliases.some((alias) => alias.trim().toLowerCase() === lower),
  );
  return aliasMatches.length === 1 ? aliasMatches[0] : undefined;
}

/** Validates a semester route segment slug (strict: e.g. "semester-3"). */
export function validateSemesterSlugParam(
  raw: string | null | undefined,
): SemesterDefinition | undefined {
  if (!raw || !raw.trim()) return undefined;
  return getSemesterBySlug(raw);
}

/** Validates a semester query value (slug, label, short label, or alias). */
export function validateSemesterParam(
  raw: string | null | undefined,
): SemesterDefinition | undefined {
  if (!raw || !raw.trim()) return undefined;
  return getSemesterByValue(raw);
}

/**
 * Validates an exam route segment. Rejects reserved static segments ("courses",
 * "semesters") and only accepts supported exam slugs ("midterm", "mid", "final").
 */
export function validateExamParam(
  raw: string | null | undefined,
): ExamType | null {
  if (!raw || !raw.trim()) return null;
  const lower = raw.trim().toLowerCase();
  if (RESERVED_DEPARTMENT_SEGMENTS.has(lower)) return null;
  return parseExamSegment(lower);
}

/** Validates a 4-digit year string in a realistic academic range. */
export function validateYearParam(
  raw: string | null | undefined,
): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!VALID_YEAR_RE.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < MIN_YEAR || num > MAX_YEAR) return null;
  return num;
}

/**
 * Resolves a subject by slug, exact name, normalized course code, or known alias
 * against non-withdrawn catalog papers (stable subject identity across offerings).
 */
export function validateSubjectParam(
  raw: string | null | undefined,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): Subject | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  const normalizedCode = normalizeCourseCode(trimmed);
  const subjects = deriveSubjects(papers);

  // Exact slug / normalized code / exact name first
  const exact = subjects.find(
    (s) =>
      s.slug.toLowerCase() === lower ||
      s.name.toLowerCase() === lower ||
      (normalizedCode !== null &&
        s.normalizedCourseCode !== null &&
        s.normalizedCourseCode === normalizedCode),
  );
  if (exact) return exact;

  // Unique alias match only (never guess if an alias is ambiguous)
  const aliasMatches = subjects.filter((s) =>
    s.aliases.some((alias) => alias.trim().toLowerCase() === lower),
  );
  if (aliasMatches.length === 1) return aliasMatches[0];

  return undefined;
}

/**
 * Validates that a department + subject pair represents an actual offering in
 * non-withdrawn papers. Never guesses or substitutes another department.
 */
export function validateDeptCourseRelation(
  rawDept: string | null | undefined,
  rawSubject: string | null | undefined,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): { department: Department; subject: Subject } | undefined {
  const department = validateDepartmentParam(rawDept);
  if (!department) return undefined;
  const subject = validateSubjectParam(rawSubject, papers);
  if (!subject) return undefined;

  const hasOffering = subject.offerings.some(
    (offering) => offering.department === department.slug,
  );
  if (!hasOffering) return undefined;

  return { department, subject };
}

/**
 * Validates that a semester matches an actual offering for (department, subject)
 * in non-withdrawn papers.
 */
export function validateSemesterForOffering(
  rawDept: string | null | undefined,
  rawSubject: string | null | undefined,
  rawSemester: string | null | undefined,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): boolean {
  const relation = validateDeptCourseRelation(rawDept, rawSubject, papers);
  if (!relation) return false;
  const sem = validateSemesterParam(rawSemester);
  if (!sem) return false;
  return relation.subject.offerings.some(
    (offering) =>
      offering.department === relation.department.slug &&
      formatSemester(offering.semester) === sem.label,
  );
}

/** Returns unique actual (dept, course, exam) tuples from non-withdrawn papers. */
export function getCourseExamStaticParams(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): Array<{ dept: string; course: string; exam: string }> {
  const seen = new Set<string>();
  const out: Array<{ dept: string; course: string; exam: string }> = [];
  for (const paper of getVisiblePapers(papers)) {
    const exam = paper.examType.toLowerCase();
    const key = `${paper.department}::${paper.courseSlug}::${exam}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({
        dept: paper.department,
        course: paper.courseSlug,
        exam,
      });
    }
  }
  return out.sort(
    (a, b) =>
      a.dept.localeCompare(b.dept) ||
      a.course.localeCompare(b.course) ||
      a.exam.localeCompare(b.exam),
  );
}

/** Returns unique actual (dept, exam, year) tuples from non-withdrawn papers. */
export function getDepartmentExamYearStaticParams(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): Array<{ dept: string; exam: string; year: string }> {
  const seen = new Set<string>();
  const out: Array<{ dept: string; exam: string; year: string }> = [];
  for (const paper of getVisiblePapers(papers)) {
    const exam = paper.examType.toLowerCase();
    const year = String(paper.year);
    const key = `${paper.department}::${exam}::${year}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({
        dept: paper.department,
        exam,
        year,
      });
    }
  }
  return out.sort(
    (a, b) =>
      a.dept.localeCompare(b.dept) ||
      a.exam.localeCompare(b.exam) ||
      b.year.localeCompare(a.year),
  );
}

export function getPaperUrl(paper: SamplePaper): string {
  return getPaperPath(paper);
}

export function getDepartmentUrl(departmentSlug: string): string {
  return getDepartmentPath(departmentSlug);
}

export function getDepartmentCourseUrl(
  departmentSlug: string,
  courseSlug: string,
): string {
  return getCoursePath(departmentSlug, courseSlug);
}

export function getDepartmentCourseExamUrl(
  departmentSlug: string,
  courseSlug: string,
  examType: ExamType,
): string {
  return `${getCoursePath(departmentSlug, courseSlug)}/${examType.toLowerCase()}`;
}

/** Cross-department subject URL: /papers?subject=[slug] */
export function getCrossDepartmentSubjectUrl(
  subjectSlug: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string {
  const canonical = validateSubjectParam(subjectSlug, papers)?.slug ?? subjectSlug.trim().toLowerCase();
  const params = new URLSearchParams();
  if (canonical) {
    params.set("subject", canonical);
  }
  const qs = params.toString();
  return qs ? `/papers?${qs}` : "/papers";
}

function normalizeSort(raw: string, q: string): SearchSort {
  const lower = raw.trim().toLowerCase();
  if (
    lower === "best" ||
    lower === "year" ||
    lower === "course" ||
    lower === "recent"
  ) {
    return lower;
  }
  return getDefaultSort(q);
}

function normalizePage(raw: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 1;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) && num >= 1 ? num : 1;
}

function encodeTeacherQuery(teacher: string): string {
  return teacher === UNIDENTIFIED_TEACHER ? "none" : teacher;
}

function decodeTeacherQuery(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === "all") return null;
  if (lower === "none" || lower === "unidentified" || lower === "not recorded") {
    return UNIDENTIFIED_TEACHER;
  }
  return resolveCanonicalTeacher(trimmed);
}

/**
 * Builds the canonical preferred results URL for any filter state.
 *
 * Route priority:
 * 1. dept + subject + exam  -> /departments/[dept]/courses/[course]/[exam]
 * 2. dept + subject         -> /departments/[dept]/courses/[course]
 * 3. dept + exam + year     -> /departments/[dept]/[exam]/[year]
 * 4. dept + exam            -> /departments/[dept]/[exam]
 * 5. dept + semester        -> /departments/[dept]/semesters/[sem]
 * 6. dept                   -> /departments/[dept]
 * 7. fallback               -> /papers
 *
 * Remaining filters are encoded in deterministic order via URLSearchParams.
 * Empty values, default sort, and page=1 are omitted. Path filters are never
 * duplicated in query params.
 */
export function buildResultsUrl(
  input: ResultsRouteInput = {},
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string {
  const q = (input.q ?? "").trim();

  const rawDept = input.department?.trim() ?? "";
  const matchedDept = rawDept ? validateDepartmentParam(rawDept) : undefined;
  const deptSlug = matchedDept?.slug ?? (rawDept ? rawDept.toLowerCase() : null);

  const rawSemester = input.semester?.trim() ?? "";
  const matchedSemester = rawSemester
    ? validateSemesterParam(rawSemester)
    : undefined;
  const semesterSlug =
    matchedSemester?.slug ??
    (rawSemester ? getSemesterSlug(rawSemester) : null);

  const rawSubject = input.subject?.trim() ?? "";
  const matchedSubject = rawSubject
    ? validateSubjectParam(rawSubject, papers)
    : undefined;
  const subjectSlug =
    matchedSubject?.slug ?? (rawSubject ? rawSubject.toLowerCase() : null);

  const exam: ExamType | null =
    input.exam === "Midterm" || input.exam === "Final" ? input.exam : null;

  const year =
    typeof input.year === "number" &&
    Number.isInteger(input.year) &&
    input.year >= MIN_YEAR &&
    input.year <= MAX_YEAR
      ? input.year
      : null;

  const teacher = input.teacher ? decodeTeacherQuery(input.teacher) : null;
  const section = input.section?.trim() || null;

  const defaultSort = getDefaultSort(q);
  const sort =
    input.sort &&
    (input.sort === "best" ||
      input.sort === "year" ||
      input.sort === "course" ||
      input.sort === "recent")
      ? input.sort
      : defaultSort;
  const page =
    typeof input.page === "number" &&
    Number.isSafeInteger(input.page) &&
    input.page >= 1
      ? input.page
      : 1;

  // Determine whether dept+subject is a real validated offering before using a clean course route.
  const validDept = Boolean(matchedDept);
  const validDeptCourse =
    validDept &&
    Boolean(matchedSubject) &&
    matchedSubject!.offerings.some((o) => o.department === matchedDept!.slug);
  const validSemesterSlug = Boolean(matchedSemester);

  let pathname = "/papers";
  let deptInPath = false;
  let semesterInPath = false;
  let subjectInPath = false;
  let examInPath = false;
  let yearInPath = false;

  if (validDept && validDeptCourse && exam) {
    // 1. dept + subject + exam
    pathname = getDepartmentCourseExamUrl(
      matchedDept!.slug,
      matchedSubject!.slug,
      exam,
    );
    deptInPath = true;
    subjectInPath = true;
    examInPath = true;
  } else if (validDept && validDeptCourse) {
    // 2. dept + subject
    pathname = getDepartmentCourseUrl(matchedDept!.slug, matchedSubject!.slug);
    deptInPath = true;
    subjectInPath = true;
  } else if (validDept && exam && year !== null) {
    // 3. dept + exam + year
    pathname = getDepartmentExamYearPath(matchedDept!.slug, exam, year);
    deptInPath = true;
    examInPath = true;
    yearInPath = true;
  } else if (validDept && exam) {
    // 4. dept + exam
    pathname = getDepartmentExamPath(matchedDept!.slug, exam);
    deptInPath = true;
    examInPath = true;
  } else if (validDept && validSemesterSlug) {
    // 5. dept + semester
    pathname = getSemesterPath(matchedDept!.slug, matchedSemester!.slug);
    deptInPath = true;
    semesterInPath = true;
  } else if (validDept) {
    // 6. dept
    pathname = getDepartmentPath(matchedDept!.slug);
    deptInPath = true;
  }

  // Deterministic query param ordering, omitting defaults and path-locked params.
  const params = new URLSearchParams();
  if (q) {
    params.set("q", q);
  }
  if (!deptInPath && deptSlug) {
    params.set("dept", deptSlug);
  }
  if (!semesterInPath && (semesterSlug || rawSemester)) {
    params.set("semester", semesterSlug ?? rawSemester);
  }
  if (!subjectInPath && subjectSlug) {
    params.set("subject", subjectSlug);
  }
  if (!examInPath && exam) {
    params.set("exam", exam.toLowerCase());
  }
  if (!yearInPath && year !== null) {
    params.set("year", String(year));
  }
  if (teacher) {
    params.set("teacher", encodeTeacherQuery(teacher));
  }
  if (section) {
    params.set("section", section);
  }
  if (sort !== defaultSort) {
    params.set("sort", sort);
  }
  if (page > 1) {
    params.set("page", String(page));
  }

  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/**
 * Parses combined path + query parameters into normalized PaperRouteState.
 * Path parameters always win over contradictory query parameters.
 * Repeated query params resolve predictably to the first valid value.
 * Accepts legacy query alias `course=` for `subject=`.
 */
export function parseResultsRoute(
  pathFilters: PathFilterInput = {},
  queryParams: RawQueryParams = {},
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): ParsedResultsRoute {
  const pathLockedKeys = new Set<
    "department" | "semester" | "subject" | "exam" | "year"
  >();
  const invalidQueryFilters: InvalidQueryFilter[] = [];

  const q = getFirstNonEmpty(queryParams, "q");

  // 1. Department (path beats query)
  let department: string | null = null;
  if (pathFilters.department) {
    const matched = validateDepartmentParam(pathFilters.department);
    department = matched?.slug ?? pathFilters.department.trim().toLowerCase();
    pathLockedKeys.add("department");
  } else {
    const rawDept = getFirstNonEmpty(queryParams, "dept");
    if (rawDept) {
      const matched = validateDepartmentParam(rawDept);
      if (matched) {
        department = matched.slug;
      } else {
        department = rawDept.toLowerCase();
        invalidQueryFilters.push({ key: "dept", value: rawDept });
      }
    }
  }

  // 2. Semester (path beats query)
  let semester: string | null = null;
  if (pathFilters.semester) {
    const matched = validateSemesterParam(pathFilters.semester);
    semester = matched?.label ?? pathFilters.semester.trim();
    pathLockedKeys.add("semester");
  } else {
    const rawSemester = getFirstNonEmpty(queryParams, "semester");
    if (rawSemester) {
      const matched = validateSemesterParam(rawSemester);
      if (matched) {
        semester = matched.label;
      } else {
        semester = rawSemester;
        invalidQueryFilters.push({ key: "semester", value: rawSemester });
      }
    }
  }

  // 3. Subject (path beats query; accepts legacy `course=` query alias)
  let subject: string | null = null;
  if (pathFilters.subject) {
    const matched = validateSubjectParam(pathFilters.subject, papers);
    subject = matched?.slug ?? pathFilters.subject.trim().toLowerCase();
    pathLockedKeys.add("subject");
  } else {
    const rawSubject =
      getFirstNonEmpty(queryParams, "subject") ||
      getFirstNonEmpty(queryParams, "course");
    if (rawSubject) {
      const matched = validateSubjectParam(rawSubject, papers);
      if (matched) {
        subject = matched.slug;
      } else {
        subject = rawSubject.toLowerCase();
        invalidQueryFilters.push({ key: "subject", value: rawSubject });
      }
    }
  }

  // 4. Exam (path beats query; first valid value if repeated)
  let exam: ExamType | null = null;
  if (pathFilters.exam) {
    exam = pathFilters.exam;
    pathLockedKeys.add("exam");
  } else {
    const rawExams = getAllQueryValues(queryParams, "exam");
    let sawInvalid = false;
    let firstRaw = "";
    for (const raw of rawExams) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (!firstRaw) firstRaw = trimmed;
      const parsed = validateExamParam(trimmed);
      if (parsed) {
        exam = parsed;
        break;
      }
      sawInvalid = true;
    }
    if (!exam && sawInvalid && firstRaw) {
      invalidQueryFilters.push({ key: "exam", value: firstRaw });
    }
  }

  // 5. Year (path beats query; first valid 4-digit year if repeated)
  let year: number | null = null;
  if (typeof pathFilters.year === "number" && Number.isInteger(pathFilters.year)) {
    year = pathFilters.year;
    pathLockedKeys.add("year");
  } else {
    const rawYears = getAllQueryValues(queryParams, "year");
    let sawInvalid = false;
    let firstRaw = "";
    for (const raw of rawYears) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (!firstRaw) firstRaw = trimmed;
      const parsed = validateYearParam(trimmed);
      if (parsed !== null) {
        year = parsed;
        break;
      }
      sawInvalid = true;
    }
    if (year === null && sawInvalid && firstRaw) {
      invalidQueryFilters.push({ key: "year", value: firstRaw });
    }
  }

  const rawTeacher = getFirstNonEmpty(queryParams, "teacher");
  const teacher = rawTeacher ? decodeTeacherQuery(rawTeacher) : null;

  const section = getFirstNonEmpty(queryParams, "section") || null;

  const sort = normalizeSort(getFirstNonEmpty(queryParams, "sort"), q);
  const page = normalizePage(getFirstNonEmpty(queryParams, "page"));

  return {
    state: {
      department,
      semester,
      subject,
      exam,
      year,
      teacher,
      section,
      q,
      sort,
      page,
    },
    pathLockedKeys,
    invalidQueryFilters,
  };
}

/** Convenience helper to convert PaperRouteState into FilterSelection. */
export function toFilterSelection(state: PaperRouteState): FilterSelection {
  return {
    department: state.department,
    semester: state.semester,
    subject: state.subject,
    exam: state.exam,
    year: state.year,
    teacher: state.teacher,
    section: state.section,
  };
}

/** Helper to preserve query parameters during canonical path redirects. */
export function appendQueryParams(
  pathname: string,
  queryParams: RawQueryParams,
): string {
  const params = new URLSearchParams();
  if (queryParams instanceof URLSearchParams) {
    queryParams.forEach((value, key) => {
      params.append(key, value);
    });
  } else if (typeof (queryParams as { getAll?: unknown }).getAll !== "function") {
    const record = queryParams as Record<string, string | string[] | undefined>;
    for (const key of Object.keys(record).sort()) {
      const value = record[key];
      if (typeof value === "string") {
        params.append(key, value);
      } else if (Array.isArray(value)) {
        for (const item of value) {
          params.append(key, item);
        }
      }
    }
  }
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
