import {
  SAMPLE_PAPERS,
  UNIDENTIFIED_TEACHER,
  deriveSubjects,
  formatAvailabilitySummary,
  formatSemester,
  getCoursePath,
  getDepartmentBySlug,
  getDepartmentExamPath,
  getDepartmentExamYearPath,
  getDepartmentPath,
  getPaperPath,
  getPaperStatusCounts,
  getSemesterBySlug,
  getSemesterByValue,
  getSemesterPath,
  getSemesterSlug,
  getVisiblePapers,
  getYearRangeLabel,
  normalizeCourseCode,
  normalizeTeacherKey,
  parseExamSegment,
  resolveCanonicalTeacher,
  validateDepartmentValue,
  validateVisibleStatus,
  validateYearValue,
  type Department,
  type ExamType,
  type PaperStatus,
  type PaperStatusCounts,
  type SamplePaper,
  type SemesterDefinition,
  type Subject,
} from "./catalog";
import {
  filterPapers,
  type FilterSelection,
} from "./filters";
import {
  PAGE_SIZE,
  scorePaperForQuery,
  type SearchSort,
} from "./search";

/**
 * Recognized query parameter keys normalized to lowercase before parsing.
 * Values are preserved verbatim (never lowercased or transformed here).
 */
export const RECOGNIZED_QUERY_KEYS = new Set([
  "q",
  "dept",
  "semester",
  "subject",
  "course",
  "exam",
  "year",
  "teacher",
  "section",
  "status",
  "sort",
  "page",
]);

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
  /** Visible listing status filter ("Real" or "Sample"). Withdrawn is never browsable. */
  status: PaperStatus | null;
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

export type InvalidQueryFilterKey =
  | "dept"
  | "semester"
  | "subject"
  | "exam"
  | "year"
  | "teacher"
  | "section"
  | "status"
  | "q";

export type InvalidQueryFilter = {
  key: InvalidQueryFilterKey;
  /** Primary offending value (or comma-joined conflicting values for display). */
  value: string;
  /** Whether the value was unrecognized ("invalid") or contradictory ("conflict"). */
  reason: "invalid" | "conflict";
  /** All non-empty raw values observed for this query parameter. */
  values: string[];
};

export type ParsedResultsRoute = {
  state: PaperRouteState;
  /** Which filter keys were locked by the URL path (never overridden by query). */
  pathLockedKeys: Set<"department" | "semester" | "subject" | "exam" | "year">;
  /** Query filter values that were unrecognized or contradictory across repeats. */
  invalidQueryFilters: InvalidQueryFilter[];
  /** True when the raw page query param was invalid, out-of-canonical-form, or repeated. */
  pageNeedsNormalization: boolean;
  /** True when repeated page params conflicted with each other (e.g. page=2&page=3). */
  hasPageConflict: boolean;
};

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

export function getDefaultSort(q?: string | null): SearchSort {
  return q && q.trim() ? "best" : "year";
}

export function getRawQueryEntries(
  params: RawQueryParams | null | undefined,
): Array<[string, string]> {
  if (!params) {
    return [];
  }
  if (
    typeof (params as URLSearchParams).entries === "function" &&
    !(params instanceof Array)
  ) {
    return Array.from((params as URLSearchParams).entries());
  }
  if (
    typeof (params as { getAll(name: string): string[] }).getAll === "function" &&
    !(params instanceof Array)
  ) {
    const entries: Array<[string, string]> = [];
    for (const key of RECOGNIZED_QUERY_KEYS) {
      for (const value of (params as { getAll(name: string): string[] }).getAll(key)) {
        entries.push([key, value]);
      }
    }
    return entries;
  }
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(
    params as Record<string, string | string[] | undefined>,
  )) {
    if (typeof value === "string") {
      entries.push([key, value]);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        entries.push([key, item]);
      }
    }
  }
  return entries;
}

/**
 * Normalizes recognized query parameter KEYS to canonical lowercase names while
 * preserving parameter order and exact values (search text, teacher names,
 * course codes, legacy aliases). Unknown keys are kept unchanged.
 */
export function normalizeQueryParams(
  params: RawQueryParams | null | undefined,
): URLSearchParams {
  const normalized = new URLSearchParams();
  for (const [rawKey, rawValue] of getRawQueryEntries(params)) {
    const trimmedKey = rawKey.trim();
    if (!trimmedKey) continue;
    const lowerKey = trimmedKey.toLowerCase();
    normalized.append(
      RECOGNIZED_QUERY_KEYS.has(lowerKey) ? lowerKey : trimmedKey,
      rawValue,
    );
  }
  return normalized;
}

function getAllQueryValues(params: RawQueryParams, key: string): string[] {
  const target = key.toLowerCase();
  const values: string[] = [];
  for (const [rawKey, rawValue] of getRawQueryEntries(params)) {
    if (rawKey.trim().toLowerCase() === target) {
      values.push(rawValue);
    }
  }
  return values;
}

function getFirstNonEmpty(params: RawQueryParams, key: string): string {
  for (const raw of getAllQueryValues(params, key)) {
    const trimmed = raw.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

type RepeatedResolution<T> =
  | { kind: "empty" }
  | { kind: "valid"; value: T }
  | { kind: "invalid"; values: string[] }
  | { kind: "conflict"; values: string[] };

/**
 * Resolves repeated query values after normalization.
 * - Accepts equivalent duplicates (same canonical key after normalization).
 * - Rejects unrecognized values as "invalid".
 * - Rejects contradictory values or mixed valid+invalid repeats as "conflict".
 */
function resolveRepeatedParam<T>(
  rawValues: string[],
  normalize: (raw: string) => { value: T; key: string } | null | undefined,
): RepeatedResolution<T> {
  const nonEmpty: string[] = [];
  for (const raw of rawValues) {
    const trimmed = raw.trim();
    if (trimmed) nonEmpty.push(trimmed);
  }
  if (nonEmpty.length === 0) {
    return { kind: "empty" };
  }

  let hasInvalid = false;
  const validByKey = new Map<string, T>();

  for (const raw of nonEmpty) {
    const normalized = normalize(raw);
    if (!normalized) {
      hasInvalid = true;
      continue;
    }
    if (!validByKey.has(normalized.key)) {
      validByKey.set(normalized.key, normalized.value);
    }
  }

  if (hasInvalid && validByKey.size > 0) {
    return { kind: "conflict", values: nonEmpty };
  }
  if (hasInvalid) {
    return { kind: "invalid", values: nonEmpty };
  }
  if (validByKey.size > 1) {
    return { kind: "conflict", values: nonEmpty };
  }

  return { kind: "valid", value: validByKey.values().next().value as T };
}

function resolvePageParam(rawValues: string[]): {
  page: number;
  needsNormalization: boolean;
  hasConflict: boolean;
} {
  if (rawValues.length === 0) {
    return { page: 1, needsNormalization: false, hasConflict: false };
  }

  const nonEmpty = rawValues.map((raw) => raw.trim()).filter(Boolean);
  if (nonEmpty.length === 0) {
    return { page: 1, needsNormalization: true, hasConflict: false };
  }

  const parsedPages = new Set<number>();
  let hasInvalid = false;

  for (const trimmed of nonEmpty) {
    if (!/^\d+$/.test(trimmed)) {
      hasInvalid = true;
      continue;
    }
    const num = Number(trimmed);
    if (!Number.isSafeInteger(num) || num < 1) {
      hasInvalid = true;
      continue;
    }
    parsedPages.add(num);
  }

  const hasConflict =
    parsedPages.size > 1 || (hasInvalid && parsedPages.size > 0);
  if (hasInvalid || parsedPages.size !== 1) {
    return { page: 1, needsNormalization: true, hasConflict };
  }

  const page = parsedPages.values().next().value as number;
  const needsNormalization =
    rawValues.length > 1 || page === 1 || rawValues[0] !== String(page);
  return { page, needsNormalization, hasConflict: false };
}

export type PaginationResult = {
  totalItems: number;
  pageSize: number;
  totalPages: number;
  safePage: number;
  startIndex: number;
  endIndex: number;
  isOutOfRange: boolean;
};

/**
 * Shared pure pagination clamp used identically by browser UI and SEO metadata.
 * Always yields safePage >= 1 and <= totalPages; empty/invalid inputs yield page 1.
 */
export function normalizePagination(
  totalItems: number,
  requestedPage: number,
  pageSize: number = PAGE_SIZE,
): PaginationResult {
  const safeTotal =
    Number.isFinite(totalItems) && totalItems > 0 ? Math.floor(totalItems) : 0;
  const safePageSize =
    Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const normalizedRequested =
    Number.isSafeInteger(requestedPage) && requestedPage >= 1
      ? requestedPage
      : 1;
  const safePage = Math.min(Math.max(1, normalizedRequested), totalPages);
  const startIndex = (safePage - 1) * safePageSize;
  const endIndex = Math.min(startIndex + safePageSize, safeTotal);
  return {
    totalItems: safeTotal,
    pageSize: safePageSize,
    totalPages,
    safePage,
    startIndex,
    endIndex,
    isOutOfRange: normalizedRequested !== safePage,
  };
}

/**
 * Shared filter + score + sort pipeline used identically by PapersBrowser and
 * canonical pagination metadata so matching counts can never drift.
 */
export function applyResultsFilterAndSort(
  state: PaperRouteState,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
  invalidQueryFilters: readonly InvalidQueryFilter[] = [],
): { matched: SamplePaper[]; sorted: SamplePaper[]; scores: Map<string, number> } {
  if (invalidQueryFilters.length > 0) {
    return { matched: [], sorted: [], scores: new Map<string, number>() };
  }

  const baseMatched = filterPapers(toFilterSelection(state), papers);
  const scores = new Map<string, number>();
  let matched: SamplePaper[];

  if (!state.q) {
    matched = baseMatched;
  } else {
    matched = [];
    for (const paper of baseMatched) {
      const res = scorePaperForQuery(paper, state.q);
      if (res.matched) {
        scores.set(paper.id, res.score);
        matched.push(paper);
      }
    }
  }

  const sorted = [...matched];
  sorted.sort((a, b) => {
    if (state.sort === "best" && state.q) {
      const diff = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
      if (diff !== 0) return diff;
    }

    if (state.sort === "course") {
      const byCourse = a.course.localeCompare(b.course);
      if (byCourse !== 0) return byCourse;
      if (b.year !== a.year) return b.year - a.year;
      return a.examType.localeCompare(b.examType);
    }

    if (state.sort === "recent") {
      return b.addedOrder - a.addedOrder;
    }

    if (b.year !== a.year) return b.year - a.year;
    const byCourse = a.course.localeCompare(b.course);
    if (byCourse !== 0) return byCourse;
    return a.examType.localeCompare(b.examType);
  });

  return { matched, sorted, scores };
}

/**
 * Returns the normalized pagination URL when raw `page` values disagree with the
 * rendered `safePage` (or are non-canonical/repeated/uppercase). Returns null when
 * the URL already matches `safePage`, preventing redirect loops.
 */
export function buildNormalizedPageUrl(
  pathname: string,
  searchParams: RawQueryParams | { getAll(name: string): string[]; toString(): string },
  safePage: number,
): string | null {
  const normalizedParams = normalizeQueryParams(
    typeof (searchParams as URLSearchParams).entries === "function"
      ? (searchParams as RawQueryParams)
      : new URLSearchParams(searchParams.toString()),
  );
  const rawPageValues = normalizedParams.getAll("page");
  if (rawPageValues.length === 0) {
    return null;
  }

  const originalRawKeys = getRawQueryEntries(
    typeof (searchParams as URLSearchParams).entries === "function"
      ? (searchParams as RawQueryParams)
      : new URLSearchParams(searchParams.toString()),
  ).filter(([k]) => k.trim().toLowerCase() === "page");
  const hasNonLowercasePageKey = originalRawKeys.some(([k]) => k !== "page");

  const normalizedSafePage =
    Number.isSafeInteger(safePage) && safePage >= 1 ? safePage : 1;
  const alreadyCanonical =
    !hasNonLowercasePageKey &&
    (normalizedSafePage > 1
      ? rawPageValues.length === 1 &&
        rawPageValues[0] === String(normalizedSafePage)
      : false);
  if (alreadyCanonical) {
    return null;
  }

  if (normalizedSafePage <= 1) {
    normalizedParams.delete("page");
  } else {
    normalizedParams.set("page", String(normalizedSafePage));
  }
  const qs = normalizedParams.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/** Validates a department slug, legacy slug, or unique exact department alias against DEPARTMENTS. */
export function validateDepartmentParam(
  raw: string | null | undefined,
): Department | undefined {
  return validateDepartmentValue(raw);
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
  return validateYearValue(raw);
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

/**
 * Returns a department+course URL only when that offering actually exists in
 * non-withdrawn papers. Returns null instead of generating a 404 link.
 */
export function getValidDepartmentCourseUrl(
  rawDept: string | null | undefined,
  rawSubject: string | null | undefined,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string | null {
  const relation = validateDeptCourseRelation(rawDept, rawSubject, papers);
  if (!relation) return null;
  return getDepartmentCourseUrl(relation.department.slug, relation.subject.slug);
}

/**
 * Returns a department+course+exam URL only when that offering exists in
 * non-withdrawn papers AND has visible records for that exam type.
 */
export function getValidDepartmentCourseExamUrl(
  rawDept: string | null | undefined,
  rawSubject: string | null | undefined,
  examType: ExamType,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string | null {
  const relation = validateDeptCourseRelation(rawDept, rawSubject, papers);
  if (!relation) return null;
  const hasExam = getVisiblePapers(papers).some(
    (paper) =>
      paper.department === relation.department.slug &&
      paper.courseSlug === relation.subject.slug &&
      paper.examType === examType,
  );
  if (!hasExam) return null;
  return getDepartmentCourseExamUrl(
    relation.department.slug,
    relation.subject.slug,
    examType,
  );
}

/** Cross-department subject URL: /papers?subject=[slug] (validates subject exists). */
export function getCrossDepartmentSubjectUrl(
  subjectSlug: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string {
  const validated = validateSubjectParam(subjectSlug, papers);
  if (!validated) return "/papers";
  const params = new URLSearchParams();
  params.set("subject", validated.slug);
  return `/papers?${params.toString()}`;
}

export function validateStatusParam(
  raw: string | null | undefined,
): PaperStatus | null {
  return validateVisibleStatus(raw);
}

export type YearAlternative = {
  year: number;
  counts: PaperStatusCounts;
  summary: string;
};

export type SemesterAlternative = {
  semester: string;
  semesterSlug: string | null;
  href: string;
  counts: PaperStatusCounts;
  summary: string;
};

export type DepartmentAlternative = {
  department: Department;
  subjectSlug: string;
  href: string;
  counts: PaperStatusCounts;
  summary: string;
};

export type ZeroResultsScenario =
  | "invalid-query"
  | "invalid-dept-subject"
  | "empty-collection"
  | "filtered-empty";

export type ZeroResultsAnalysis = {
  scenario: ZeroResultsScenario;
  heading: string;
  contextLine: string;
  message: string;
  baseCounts: PaperStatusCounts;
  baseYearRange: string | null;
  semesterAlternatives: SemesterAlternative[];
  yearAlternatives: YearAlternative[];
  otherDepartmentOfferings: DepartmentAlternative[];
  isSampleOnlyAlternative: boolean;
};

function formatSemesterAlternativesSentence(
  alternatives: readonly SemesterAlternative[],
): string {
  if (alternatives.length === 0) return "";
  if (alternatives.length === 1) {
    const alt = alternatives[0];
    return `${alt.semester} has ${alt.summary}.`;
  }
  return alternatives
    .map((alt) => `${alt.semester} has ${alt.summary}`)
    .join("; ") + ".";
}

function buildSemesterAlternatives(
  state: PaperRouteState,
  visible: readonly SamplePaper[],
  examWord: string,
): SemesterAlternative[] {
  if (!state.semester) return [];
  const otherSemScope: FilterSelection = {
    department: state.department,
    subject: state.subject,
    exam: state.exam,
  };
  const otherSemPapers = filterPapers(otherSemScope, visible).filter(
    (p) => formatSemester(p.semester) !== state.semester,
  );
  if (otherSemPapers.length === 0) return [];

  const bySemester = new Map<string, SamplePaper[]>();
  for (const paper of otherSemPapers) {
    const semLabel = formatSemester(paper.semester);
    const bucket = bySemester.get(semLabel);
    if (bucket) bucket.push(paper);
    else bySemester.set(semLabel, [paper]);
  }

  return Array.from(bySemester.entries())
    .sort(([a], [b]) => {
      const semA = getSemesterByValue(a)?.number ?? 99;
      const semB = getSemesterByValue(b)?.number ?? 99;
      return semA !== semB ? semA - semB : a.localeCompare(b);
    })
    .map(([semLabel, items]) => {
      const counts = getPaperStatusCounts(items);
      const summary = formatAvailabilitySummary(counts, {
        qualifier: examWord || undefined,
      });
      const href = buildResultsUrl(
        {
          department: state.department,
          semester: semLabel,
          subject: state.subject,
          exam: state.exam,
          page: 1,
        },
        visible,
      );
      return {
        semester: semLabel,
        semesterSlug: getSemesterSlug(semLabel),
        href,
        counts,
        summary,
      };
    });
}

function formatYearAlternativesSentence(
  alternatives: readonly YearAlternative[],
): string {
  if (alternatives.length === 0) return "";
  if (alternatives.length === 1) {
    const alt = alternatives[0];
    const verb = alt.counts.visible === 1 ? "is" : "are";
    return `${alt.summary} ${verb} available in ${alt.year}.`;
  }
  const totalCounts: PaperStatusCounts = alternatives.reduce(
    (acc, alt) => ({
      real: acc.real + alt.counts.real,
      sample: acc.sample + alt.counts.sample,
      visible: acc.visible + alt.counts.visible,
      withdrawn: 0,
    }),
    { real: 0, sample: 0, visible: 0, withdrawn: 0 },
  );
  const yearsText = alternatives.map((a) => a.year).join(", ");
  const verb = totalCounts.visible === 1 ? "is" : "are";
  return `${formatAvailabilitySummary(totalCounts)} ${verb} available in ${yearsText}.`;
}

/**
 * Single source of truth for zero-results messaging across headings, context
 * text, and empty-state recovery. Reuses `filterPapers` and `applyResultsFilterAndSort`.
 */
export function analyzeZeroResults(
  state: PaperRouteState,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
  invalidQueryFilters: readonly InvalidQueryFilter[] = [],
): ZeroResultsAnalysis {
  const visible = getVisiblePapers(papers);
  const emptyCounts: PaperStatusCounts = {
    real: 0,
    sample: 0,
    visible: 0,
    withdrawn: 0,
  };

  if (invalidQueryFilters.length > 0) {
    return {
      scenario: "invalid-query",
      heading: "Filter needs attention",
      contextLine: "One or more filter values in the URL are invalid or contradictory.",
      message:
        "One or more filter values in the URL are invalid or contradictory. Remove the flagged filter or clear all filters to browse matching papers. We never substitute unrelated papers.",
      baseCounts: emptyCounts,
      baseYearRange: null,
      semesterAlternatives: [],
      yearAlternatives: [],
      otherDepartmentOfferings: [],
      isSampleOnlyAlternative: false,
    };
  }

  const activeDepartment = state.department
    ? validateDepartmentParam(state.department)
    : undefined;
  const activeSubject = state.subject
    ? validateSubjectParam(state.subject, visible)
    : undefined;
  const activeSemester = state.semester
    ? validateSemesterParam(state.semester)
    : undefined;
  const departmentName = activeDepartment?.name ?? state.department ?? "";
  const subjectName = activeSubject?.name ?? state.subject ?? "";
  const semesterLabel = activeSemester?.label ?? state.semester ?? "";
  const examWord = state.exam ? state.exam.toLowerCase() : "";

  // Scenario G (4B.1 Scenario D): valid department + valid subject, but NO offering in that department.
  if (activeDepartment && activeSubject) {
    const relation = validateDeptCourseRelation(
      activeDepartment.slug,
      activeSubject.slug,
      visible,
    );
    if (!relation) {
      const otherDeptPapers = filterPapers(
        { subject: activeSubject.slug },
        visible,
      );
      const byDept = new Map<string, SamplePaper[]>();
      for (const p of otherDeptPapers) {
        if (p.department === activeDepartment.slug) continue;
        const bucket = byDept.get(p.department);
        if (bucket) bucket.push(p);
        else byDept.set(p.department, [p]);
      }
      const otherDepartmentOfferings: DepartmentAlternative[] = Array.from(
        byDept.entries(),
      )
        .map(([slug, items]) => {
          const dept = getDepartmentBySlug(slug);
          if (!dept) return null;
          const counts = getPaperStatusCounts(items);
          return {
            department: dept,
            subjectSlug: activeSubject.slug,
            href: getDepartmentCourseUrl(dept.slug, activeSubject.slug),
            counts,
            summary: formatAvailabilitySummary(counts),
          };
        })
        .filter((item): item is DepartmentAlternative => item !== null)
        .sort((a, b) => a.department.name.localeCompare(b.department.name));

      const altText =
        otherDepartmentOfferings.length > 0
          ? ` This subject is listed in ${otherDepartmentOfferings
              .map((o) => `${o.department.name} (${o.summary})`)
              .join(", ")}.`
          : "";

      return {
        scenario: "invalid-dept-subject",
        heading: `No ${subjectName} listings in ${departmentName}`,
        contextLine: `${departmentName} does not have a recorded ${subjectName} offering in the archive.${altText}`,
        message: `${departmentName} does not have any ${subjectName}${examWord ? ` ${examWord}` : ""} listings recorded in the archive.${altText} We never substitute another department's papers automatically.`,
        baseCounts: emptyCounts,
        baseYearRange: null,
        semesterAlternatives: [],
        yearAlternatives: [],
        otherDepartmentOfferings,
        isSampleOnlyAlternative:
          otherDepartmentOfferings.length > 0 &&
          otherDepartmentOfferings.every((o) => o.counts.real === 0),
      };
    }
  }

  // Base collection scope (dept, semester, subject, exam — ignoring narrowing filters year/teacher/section/status/q).
  const baseScope: FilterSelection = {
    department: state.department,
    semester: state.semester,
    subject: state.subject,
    exam: state.exam,
  };
  const basePapers = filterPapers(baseScope, visible);
  const baseCounts = getPaperStatusCounts(basePapers);
  const baseYearRange = basePapers.length > 0 ? getYearRangeLabel(basePapers) : null;

  const subjectExamParts: string[] = [];
  if (subjectName) subjectExamParts.push(subjectName);
  if (examWord) subjectExamParts.push(examWord);
  const subjectExamLabel = subjectExamParts.join(" ");

  // Scenario A-E: base collection itself is empty.
  if (baseCounts.visible === 0) {
    const semesterAlternatives = buildSemesterAlternatives(
      state,
      visible,
      examWord,
    );
    const semAltSentence = formatSemesterAlternativesSentence(semesterAlternatives);
    const isSampleOnlyAlt =
      semesterAlternatives.length > 0 &&
      semesterAlternatives.every((alt) => alt.counts.real === 0);

    let emptyHeading: string;
    let emptyContext: string;

    if (semesterLabel) {
      if (subjectName && activeDepartment) {
        emptyHeading = `No ${subjectExamLabel} listings for ${semesterLabel} in ${departmentName} yet`;
        emptyContext = `No${examWord ? ` ${examWord}` : ""} listings have been added for ${subjectName} in ${semesterLabel}, ${departmentName} yet.`;
      } else if (subjectName) {
        emptyHeading = `No ${subjectExamLabel} listings for ${semesterLabel} yet`;
        emptyContext = `No${examWord ? ` ${examWord}` : ""} listings have been added for ${subjectName} in ${semesterLabel} yet.`;
      } else if (activeDepartment) {
        emptyHeading = examWord
          ? `No ${examWord} listings for ${semesterLabel} in ${departmentName} yet`
          : `No listings for ${semesterLabel} in ${departmentName} yet`;
        emptyContext = `No${examWord ? ` ${examWord}` : ""} listings have been added for ${semesterLabel} in ${departmentName} yet.`;
      } else {
        emptyHeading = examWord
          ? `No ${examWord} listings for ${semesterLabel} yet`
          : "No listings are available for this semester yet";
        emptyContext = examWord
          ? `No ${examWord} listings have been added for ${semesterLabel} yet.`
          : `No listings have been added for ${semesterLabel} yet.`;
      }
    } else if (subjectExamLabel) {
      emptyHeading = activeDepartment
        ? `No ${subjectExamLabel} listings in ${departmentName} yet`
        : `No ${subjectExamLabel} listings yet`;
      emptyContext =
        activeDepartment && subjectName
          ? `No${examWord ? ` ${examWord}` : ""} listings have been added for ${subjectName} in ${departmentName} yet.`
          : activeDepartment
            ? `No${examWord ? ` ${examWord}` : ""} listings have been added for ${departmentName} yet.`
            : `No ${subjectExamLabel} listings have been added yet.`;
    } else if (activeDepartment) {
      emptyHeading = `No listings in ${departmentName} yet`;
      emptyContext = `No listings have been added for ${departmentName} yet.`;
    } else {
      emptyHeading = "No listings available yet";
      emptyContext = "No listings have been added yet.";
    }

    const message = semAltSentence
      ? `${emptyContext} ${semAltSentence}`
      : `${emptyContext} You can request a paper or contribute one.`;

    return {
      scenario: "empty-collection",
      heading: emptyHeading,
      contextLine: emptyContext,
      message,
      baseCounts,
      baseYearRange: null,
      semesterAlternatives,
      yearAlternatives: [],
      otherDepartmentOfferings: [],
      isSampleOnlyAlternative: isSampleOnlyAlt,
    };
  }

  // Scenario F: base collection HAS records, but extra filters narrowed matches to 0.
  const yearAlternatives: YearAlternative[] = [];
  if (state.year !== null) {
    const withoutYear = applyResultsFilterAndSort(
      { ...state, year: null },
      visible,
    ).matched;
    const byYear = new Map<number, SamplePaper[]>();
    for (const p of withoutYear) {
      const bucket = byYear.get(p.year);
      if (bucket) bucket.push(p);
      else byYear.set(p.year, [p]);
    }
    for (const [year, items] of Array.from(byYear.entries()).sort(
      (a, b) => b[0] - a[0],
    )) {
      const counts = getPaperStatusCounts(items);
      yearAlternatives.push({
        year,
        counts,
        summary: formatAvailabilitySummary(counts),
      });
    }
  }

  const yearSentence = formatYearAlternativesSentence(yearAlternatives);
  const isRealUnavailable =
    state.status === "Real" && baseCounts.real === 0 && baseCounts.sample > 0;
  const isSampleFiltered = state.status === "Sample" && !subjectExamLabel;
  const onlyYearNarrowed =
    state.year !== null &&
    !state.q &&
    !state.teacher &&
    !state.section &&
    !state.status;

  const isSampleOnlyAlt =
    yearAlternatives.length > 0 &&
    yearAlternatives.every((alt) => alt.counts.real === 0);

  if (isRealUnavailable) {
    const sampleOnlySentence = `Only ${formatAvailabilitySummary(baseCounts)} ${baseCounts.sample === 1 ? "is" : "are"} available.`;
    const scopeText =
      departmentName && subjectExamLabel
        ? `${subjectExamLabel} in ${departmentName}`
        : departmentName || subjectExamLabel || "the archive";
    return {
      scenario: "filtered-empty",
      heading: "No real papers have been published yet",
      contextLine: `${scopeText === "the archive" ? "Archive status" : scopeText} — ${sampleOnlySentence}`,
      message: `No real papers have been published yet. ${sampleOnlySentence} We never substitute sample listings for real papers.`,
      baseCounts,
      baseYearRange,
      semesterAlternatives: [],
      yearAlternatives,
      otherDepartmentOfferings: [],
      isSampleOnlyAlternative: isSampleOnlyAlt,
    };
  }

  let heading: string;
  if (subjectExamLabel) {
    heading = `No ${subjectExamLabel} listings match your selected filters`;
  } else if (isSampleFiltered) {
    heading = "No sample listings match your selected filters";
  } else {
    heading = "No listings match your selected filters";
  }

  const matchPhrase = subjectExamLabel
    ? `No ${subjectExamLabel} listings`
    : isSampleFiltered
      ? "No sample listings"
      : "No listings";
  const reasonPhrase = onlyYearNarrowed
    ? `${matchPhrase} match your selected year.`
    : `${matchPhrase} match your selected filters.`;

  const contextLine = `${departmentName ? `${departmentName} · ` : ""}${formatAvailabilitySummary(baseCounts)}${
    baseYearRange ? ` (${baseYearRange})` : ""
  } — 0 match your selected filters.`;

  return {
    scenario: "filtered-empty",
    heading,
    contextLine,
    message: `${reasonPhrase}${yearSentence ? ` ${yearSentence}` : ""} We never substitute unrelated papers.`,
    baseCounts,
    baseYearRange,
    semesterAlternatives: [],
    yearAlternatives,
    otherDepartmentOfferings: [],
    isSampleOnlyAlternative: isSampleOnlyAlt,
  };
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
  const status = input.status ? validateStatusParam(input.status) : null;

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
  if (status) {
    params.set("status", status.toLowerCase());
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
 * Equivalent repeated query params are accepted after normalization;
 * contradictory or unrecognized values are surfaced in `invalidQueryFilters`
 * and must never silently broaden results.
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

  function pushIssue(
    key: InvalidQueryFilterKey,
    reason: "invalid" | "conflict",
    values: string[],
  ) {
    const uniqueValues = Array.from(new Set(values));
    invalidQueryFilters.push({
      key,
      value: uniqueValues.join(", "),
      reason,
      values: uniqueValues,
    });
  }

  // 0. Search query `q`
  let q = "";
  const qResolution = resolveRepeatedParam(
    getAllQueryValues(queryParams, "q"),
    (raw) => ({ value: raw, key: raw.toLowerCase() }),
  );
  if (qResolution.kind === "valid") {
    q = qResolution.value;
  } else if (qResolution.kind === "conflict") {
    pushIssue("q", "conflict", qResolution.values);
  }

  // 1. Department (path beats query)
  let department: string | null = null;
  if (pathFilters.department) {
    const matched = validateDepartmentParam(pathFilters.department);
    department = matched?.slug ?? pathFilters.department.trim().toLowerCase();
    pathLockedKeys.add("department");
  } else {
    const deptResolution = resolveRepeatedParam(
      getAllQueryValues(queryParams, "dept"),
      (raw) => {
        const matched = validateDepartmentParam(raw);
        return matched ? { value: matched.slug, key: matched.slug } : null;
      },
    );
    if (deptResolution.kind === "valid") {
      department = deptResolution.value;
    } else if (deptResolution.kind === "invalid") {
      department = deptResolution.values[0].toLowerCase();
      pushIssue("dept", "invalid", deptResolution.values);
    } else if (deptResolution.kind === "conflict") {
      pushIssue("dept", "conflict", deptResolution.values);
    }
  }

  // 2. Semester (path beats query)
  let semester: string | null = null;
  if (pathFilters.semester) {
    const matched = validateSemesterParam(pathFilters.semester);
    semester = matched?.label ?? pathFilters.semester.trim();
    pathLockedKeys.add("semester");
  } else {
    const semResolution = resolveRepeatedParam(
      getAllQueryValues(queryParams, "semester"),
      (raw) => {
        const matched = validateSemesterParam(raw);
        return matched ? { value: matched.label, key: matched.slug } : null;
      },
    );
    if (semResolution.kind === "valid") {
      semester = semResolution.value;
    } else if (semResolution.kind === "invalid") {
      semester = semResolution.values[0];
      pushIssue("semester", "invalid", semResolution.values);
    } else if (semResolution.kind === "conflict") {
      pushIssue("semester", "conflict", semResolution.values);
    }
  }

  // 3. Subject (path beats query; accepts legacy `course=` query alias)
  let subject: string | null = null;
  if (pathFilters.subject) {
    const matched = validateSubjectParam(pathFilters.subject, papers);
    subject = matched?.slug ?? pathFilters.subject.trim().toLowerCase();
    pathLockedKeys.add("subject");
  } else {
    const rawSubjectValues = [
      ...getAllQueryValues(queryParams, "subject"),
      ...getAllQueryValues(queryParams, "course"),
    ];
    const subjResolution = resolveRepeatedParam(rawSubjectValues, (raw) => {
      const matched = validateSubjectParam(raw, papers);
      return matched ? { value: matched.slug, key: matched.slug } : null;
    });
    if (subjResolution.kind === "valid") {
      subject = subjResolution.value;
    } else if (subjResolution.kind === "invalid") {
      subject = subjResolution.values[0].toLowerCase();
      pushIssue("subject", "invalid", subjResolution.values);
    } else if (subjResolution.kind === "conflict") {
      pushIssue("subject", "conflict", subjResolution.values);
    }
  }

  // 4. Exam (path beats query; equivalent repeats accepted, contradictions rejected)
  let exam: ExamType | null = null;
  if (pathFilters.exam) {
    exam = pathFilters.exam;
    pathLockedKeys.add("exam");
  } else {
    const examResolution = resolveRepeatedParam(
      getAllQueryValues(queryParams, "exam"),
      (raw) => {
        const parsed = validateExamParam(raw);
        return parsed ? { value: parsed, key: parsed } : null;
      },
    );
    if (examResolution.kind === "valid") {
      exam = examResolution.value;
    } else if (examResolution.kind === "invalid") {
      pushIssue("exam", "invalid", examResolution.values);
    } else if (examResolution.kind === "conflict") {
      pushIssue("exam", "conflict", examResolution.values);
    }
  }

  // 5. Year (path beats query; equivalent repeats accepted, contradictions rejected)
  let year: number | null = null;
  if (typeof pathFilters.year === "number" && Number.isInteger(pathFilters.year)) {
    year = pathFilters.year;
    pathLockedKeys.add("year");
  } else {
    const yearResolution = resolveRepeatedParam(
      getAllQueryValues(queryParams, "year"),
      (raw) => {
        const parsed = validateYearParam(raw);
        return parsed !== null ? { value: parsed, key: String(parsed) } : null;
      },
    );
    if (yearResolution.kind === "valid") {
      year = yearResolution.value;
    } else if (yearResolution.kind === "invalid") {
      pushIssue("year", "invalid", yearResolution.values);
    } else if (yearResolution.kind === "conflict") {
      pushIssue("year", "conflict", yearResolution.values);
    }
  }

  // 6. Teacher (equivalent aliases/unidentified keys accepted, contradictions rejected)
  let teacher: string | null = null;
  const teacherResolution = resolveRepeatedParam(
    getAllQueryValues(queryParams, "teacher"),
    (raw) => {
      const lower = raw.toLowerCase();
      if (lower === "all") {
        return { value: null as string | null, key: "__all__" };
      }
      const decoded = decodeTeacherQuery(raw);
      if (!decoded) return null;
      return {
        value: decoded,
        key:
          decoded === UNIDENTIFIED_TEACHER
            ? "__unidentified__"
            : normalizeTeacherKey(decoded),
      };
    },
  );
  if (teacherResolution.kind === "valid") {
    teacher = teacherResolution.value;
  } else if (teacherResolution.kind === "conflict") {
    pushIssue("teacher", "conflict", teacherResolution.values);
  }

  // 7. Section (trimmed exact duplicates accepted, contradictions rejected)
  let section: string | null = null;
  const sectionResolution = resolveRepeatedParam(
    getAllQueryValues(queryParams, "section"),
    (raw) => ({ value: raw, key: raw }),
  );
  if (sectionResolution.kind === "valid") {
    section = sectionResolution.value;
  } else if (sectionResolution.kind === "conflict") {
    pushIssue("section", "conflict", sectionResolution.values);
  }

  // 8. Status ("Real" or "Sample"; "Withdrawn" or unknown flagged invalid)
  let status: PaperStatus | null = null;
  const statusResolution = resolveRepeatedParam(
    getAllQueryValues(queryParams, "status"),
    (raw) => {
      const parsed = validateStatusParam(raw);
      return parsed ? { value: parsed, key: parsed } : null;
    },
  );
  if (statusResolution.kind === "valid") {
    status = statusResolution.value;
  } else if (statusResolution.kind === "invalid") {
    pushIssue("status", "invalid", statusResolution.values);
  } else if (statusResolution.kind === "conflict") {
    pushIssue("status", "conflict", statusResolution.values);
  }

  const sort = normalizeSort(getFirstNonEmpty(queryParams, "sort"), q);
  const pageResolution = resolvePageParam(getAllQueryValues(queryParams, "page"));

  return {
    state: {
      department,
      semester,
      subject,
      exam,
      year,
      teacher,
      section,
      status,
      q,
      sort,
      page: pageResolution.page,
    },
    pathLockedKeys,
    invalidQueryFilters,
    pageNeedsNormalization: pageResolution.needsNormalization,
    hasPageConflict: pageResolution.hasConflict,
  };
}

function stateKeyToQueryKey(
  key: keyof PaperRouteState,
): InvalidQueryFilterKey | null {
  if (key === "department") return "dept";
  if (
    key === "semester" ||
    key === "subject" ||
    key === "exam" ||
    key === "year" ||
    key === "teacher" ||
    key === "section" ||
    key === "status" ||
    key === "q"
  ) {
    return key;
  }
  return null;
}

/**
 * Rebuilds the canonical preferred results URL after applying a partial state
 * patch. When other invalid/conflicting query parameters remain outstanding,
 * rebuilds the pathname from the updated valid state and preserves those raw
 * invalid query parameters verbatim.
 */
export function buildPatchedResultsUrl(
  parsed: ParsedResultsRoute,
  searchParams: URLSearchParams | { toString(): string },
  patch: Partial<PaperRouteState>,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string {
  const nextState: PaperRouteState = {
    ...parsed.state,
    ...patch,
    page: patch.page ?? 1,
  };
  const nextQ = nextState.q.trim();
  if (!patch.sort) {
    const prevDefault = getDefaultSort(parsed.state.q);
    const nextDefault = getDefaultSort(nextQ);
    if (parsed.state.sort === prevDefault) {
      nextState.sort = nextDefault;
    }
  }

  if (parsed.invalidQueryFilters.length === 0) {
    return buildResultsUrl(nextState, papers);
  }

  const patchedQueryKeys = new Set<InvalidQueryFilterKey>();
  for (const rawKey of Object.keys(patch) as (keyof PaperRouteState)[]) {
    const qKey = stateKeyToQueryKey(rawKey);
    if (qKey) patchedQueryKeys.add(qKey);
  }
  const remainingInvalid = parsed.invalidQueryFilters.filter(
    (item) => !patchedQueryKeys.has(item.key),
  );
  if (remainingInvalid.length === 0) {
    return buildResultsUrl(nextState, papers);
  }

  // Strip still-invalid keys from the state before rebuilding the canonical URL.
  const validNextState: PaperRouteState = { ...nextState };
  for (const item of remainingInvalid) {
    const stateKey: keyof PaperRouteState =
      item.key === "dept" ? "department" : item.key;
    if (stateKey === "q") {
      validNextState.q = "";
    } else if (stateKey === "year") {
      validNextState.year = null;
    } else if (stateKey === "exam") {
      validNextState.exam = null;
    } else {
      validNextState[stateKey] = null;
    }
  }

  const baseUrl = buildResultsUrl(validNextState, papers);
  const qIndex = baseUrl.indexOf("?");
  const nextPathname = qIndex === -1 ? baseUrl : baseUrl.slice(0, qIndex);
  const nextParams = new URLSearchParams(
    qIndex === -1 ? "" : baseUrl.slice(qIndex + 1),
  );
  const rawParams = normalizeQueryParams(new URLSearchParams(searchParams.toString()));

  for (const item of remainingInvalid) {
    nextParams.delete(item.key);
    for (const value of rawParams.getAll(item.key)) {
      if (value.trim()) nextParams.append(item.key, value);
    }
    if (item.key === "subject") {
      nextParams.delete("course");
      for (const value of rawParams.getAll("course")) {
        if (value.trim()) nextParams.append("course", value);
      }
    }
  }

  const qs = nextParams.toString();
  return qs ? `${nextPathname}?${qs}` : nextPathname;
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
    status: state.status,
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
