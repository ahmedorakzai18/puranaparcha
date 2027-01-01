import {
  DEPARTMENTS,
  EXAM_TYPES,
  SAMPLE_PAPERS,
  STANDARD_SEMESTERS,
  editDistance,
  formatSemester,
  formatShortCountLabel,
  getAllCourses,
  getAllRecordedSections,
  getAllRecordedTeachers,
  getAllSemesters,
  getAllStatuses,
  getAllYears,
  getCoursePath,
  getDepartmentBySlug,
  getDepartmentPath,
  getPaperPath,
  getPaperStatusCounts,
  getSemesterByValue,
  getVisiblePapers,
  normalizeCourseCode,
  parseExamSegment,
  validateDepartmentValue,
  validateSubjectValue,
  validateVisibleStatus,
  validateYearValue,
  type ExamType,
  type PaperStatus,
  type SamplePaper,
  type Subject,
} from "./catalog";

export type SearchSort = "best" | "year" | "course" | "recent";

export const PAGE_SIZE = 20;

export type InvalidSearchFilterKey =
  | "dept"
  | "exam"
  | "year"
  | "subject"
  | "semester"
  | "status";

export type InvalidSearchFilter = {
  key: InvalidSearchFilterKey;
  values: string[];
};

export type SearchInputState = {
  urlKey: string;
  value: string;
};

/**
 * Pure search input state sync:
 * - Same urlKey (typing or component rerender): preserves the current input value/draft.
 * - Different urlKey (submit, clear, chip removal, link nav, Back/Forward): syncs to urlQuery.
 */
export function syncSearchInputWithUrl(
  state: SearchInputState,
  urlKey: string,
  urlQuery: string,
): SearchInputState {
  if (state.urlKey === urlKey) {
    return state;
  }
  return { urlKey, value: urlQuery };
}

export function setSearchInputDraft(
  urlKey: string,
  value: string,
): SearchInputState {
  return { urlKey, value };
}

export type SearchFilters = {
  q: string;
  dept: string[];
  exam: ExamType[];
  year: number[];
  course: string[];
  semester: string[];
  teacher: string[];
  section: string[];
  status: PaperStatus[];
  sort: SearchSort;
  page: number;
  invalidFilters?: InvalidSearchFilter[];
};

export type FacetOption<T extends string = string> = {
  value: T;
  label: string;
  count: number;
  active: boolean;
};

export type SearchFacets = {
  department: FacetOption[];
  exam: FacetOption<ExamType>[];
  year: FacetOption[];
  semester: FacetOption[];
  teacher: FacetOption[];
  section: FacetOption[];
  status: FacetOption<PaperStatus>[];
};

export type BlockingFilterSuggestion = {
  facet:
    | "dept"
    | "exam"
    | "year"
    | "course"
    | "semester"
    | "teacher"
    | "section"
    | "status"
    | "q";
  value?: string;
  label: string;
  resultCount: number;
};

export type SearchResult = {
  filters: SearchFilters;
  items: SamplePaper[];
  total: number;
  page: number;
  totalPages: number;
  facets: SearchFacets;
  matchingDepartments: typeof DEPARTMENTS;
  exactCodeMatchIds: Set<string>;
  blockingSuggestions: BlockingFilterSuggestion[];
  /** When exact query returned 0 and a spelling fix matched papers, set clearly (never mutates filters.q). */
  appliedCorrection: string | null;
};

export type AutocompleteItem = {
  id: string;
  label: string;
  meta: string;
  badge?: string;
  href: string;
  /** Text value for filling the search input when selecting on the search page. */
  searchQuery?: string;
};

export type AutocompleteGroup = {
  key: "quick" | "departments" | "semesters" | "exams" | "courses" | "papers";
  heading: string;
  items: AutocompleteItem[];
};

const QUICK_CHOICE_NAMES = [
  "Software Engineering",
  "Computer Science",
  "Data Structures",
  "Operating Systems",
  "Digital Logic Design",
  "Multivariable Calculus",
];

function parseListParam(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
  key: string,
): string[] {
  const target = key.toLowerCase();
  const rawValues: string[] = [];
  if (params instanceof URLSearchParams) {
    for (const [k, v] of params.entries()) {
      if (k.trim().toLowerCase() === target) {
        rawValues.push(v);
      }
    }
  } else {
    for (const [k, value] of Object.entries(params)) {
      if (k.trim().toLowerCase() !== target) continue;
      if (typeof value === "string") {
        rawValues.push(value);
      } else if (Array.isArray(value)) {
        rawValues.push(...value);
      }
    }
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawValues) {
    for (const part of raw.split(",")) {
      const cleaned = part.trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        out.push(cleaned);
      }
    }
  }
  return out;
}

function getSingleParam(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
  key: string,
): string {
  const target = key.toLowerCase();
  if (params instanceof URLSearchParams) {
    for (const [k, v] of params.entries()) {
      if (k.trim().toLowerCase() === target) return v;
    }
    return "";
  }
  for (const [k, value] of Object.entries(params)) {
    if (k.trim().toLowerCase() !== target) continue;
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value[0] ?? "";
  }
  return "";
}

export function parseSearchFilters(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): SearchFilters {
  const q = getSingleParam(params, "q").trim();
  const invalidFilters: InvalidSearchFilter[] = [];

  const pushInvalid = (key: InvalidSearchFilterKey, values: string[]) => {
    const unique = Array.from(new Set(values));
    if (unique.length > 0) {
      invalidFilters.push({ key, values: unique });
    }
  };

  const deptValid: string[] = [];
  const deptInvalid: string[] = [];
  for (const raw of parseListParam(params, "dept")) {
    const matched = validateDepartmentValue(raw);
    if (matched) {
      if (!deptValid.includes(matched.slug)) deptValid.push(matched.slug);
    } else {
      deptInvalid.push(raw);
    }
  }
  pushInvalid("dept", deptInvalid);

  const examValid: ExamType[] = [];
  const examInvalid: string[] = [];
  for (const raw of parseListParam(params, "exam")) {
    const parsed = parseExamSegment(raw);
    if (parsed) {
      if (!examValid.includes(parsed)) examValid.push(parsed);
    } else {
      examInvalid.push(raw);
    }
  }
  pushInvalid("exam", examInvalid);

  const yearValid: number[] = [];
  const yearInvalid: string[] = [];
  for (const raw of parseListParam(params, "year")) {
    const parsed = validateYearValue(raw);
    if (parsed !== null) {
      if (!yearValid.includes(parsed)) yearValid.push(parsed);
    } else {
      yearInvalid.push(raw);
    }
  }
  yearValid.sort((a, b) => b - a);
  pushInvalid("year", yearInvalid);

  const rawSubjectValues = [
    ...parseListParam(params, "subject"),
    ...parseListParam(params, "course"),
  ];
  const courseValid: string[] = [];
  const courseInvalid: string[] = [];
  for (const raw of rawSubjectValues) {
    const matched = validateSubjectValue(raw, papers);
    if (matched) {
      if (!courseValid.includes(matched.slug)) courseValid.push(matched.slug);
    } else {
      courseInvalid.push(raw);
    }
  }
  courseValid.sort();
  pushInvalid("subject", courseInvalid);

  const semesterValid: string[] = [];
  const semesterInvalid: string[] = [];
  for (const raw of parseListParam(params, "semester")) {
    const matched = getSemesterByValue(raw);
    if (matched) {
      if (!semesterValid.includes(matched.label)) {
        semesterValid.push(matched.label);
      }
    } else {
      semesterInvalid.push(raw);
    }
  }
  pushInvalid("semester", semesterInvalid);

  const teacher = parseListParam(params, "teacher");
  const section = parseListParam(params, "section");

  const statusValid: PaperStatus[] = [];
  const statusInvalid: string[] = [];
  for (const raw of parseListParam(params, "status")) {
    const parsed = validateVisibleStatus(raw);
    if (parsed) {
      if (!statusValid.includes(parsed)) statusValid.push(parsed);
    } else {
      statusInvalid.push(raw);
    }
  }
  pushInvalid("status", statusInvalid);

  const rawSort = getSingleParam(params, "sort").toLowerCase();
  const sort: SearchSort =
    rawSort === "year" ||
    rawSort === "course" ||
    rawSort === "recent" ||
    rawSort === "best"
      ? rawSort
      : q
        ? "best"
        : "year";

  const rawPage = Number(getSingleParam(params, "page"));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  return {
    q,
    dept: deptValid,
    exam: examValid,
    year: yearValid,
    course: courseValid,
    semester: semesterValid,
    teacher,
    section,
    status: statusValid,
    sort,
    page,
    ...(invalidFilters.length > 0 ? { invalidFilters } : {}),
  };
}

export function buildSearchHref(filters: Partial<SearchFilters>): string {
  const params = new URLSearchParams();
  if (filters.q && filters.q.trim() !== "") {
    params.set("q", filters.q.trim());
  }
  if (filters.dept && filters.dept.length > 0) {
    params.set("dept", filters.dept.join(","));
  }
  if (filters.exam && filters.exam.length > 0) {
    params.set("exam", filters.exam.join(","));
  }
  if (filters.year && filters.year.length > 0) {
    params.set("year", filters.year.join(","));
  }
  if (filters.course && filters.course.length > 0) {
    params.set("subject", [...filters.course].sort().join(","));
  }
  if (filters.semester && filters.semester.length > 0) {
    params.set("semester", filters.semester.join(","));
  }
  if (filters.teacher && filters.teacher.length > 0) {
    params.set("teacher", filters.teacher.join(","));
  }
  if (filters.section && filters.section.length > 0) {
    params.set("section", filters.section.join(","));
  }
  if (filters.status && filters.status.length > 0) {
    params.set("status", filters.status.join(","));
  }
  if (filters.sort && filters.sort !== "best") {
    params.set("sort", filters.sort);
  }
  if (filters.page && filters.page > 1) {
    params.set("page", String(filters.page));
  }
  const qs = params.toString();
  return qs ? `/search?${qs}` : "/search";
}

/**
 * Checks whether a query parameter key matches an invalid search filter key,
 * treating `subject` and legacy `course` as equivalent aliases in both directions.
 */
export function matchesInvalidSearchKey(
  paramKey: string,
  invalidKey: string,
): boolean {
  const lower = paramKey.trim().toLowerCase();
  const target = invalidKey.trim().toLowerCase();
  if (lower === target) return true;
  if (
    (target === "subject" || target === "course") &&
    (lower === "subject" || lower === "course")
  ) {
    return true;
  }
  return false;
}

/**
 * Builds a /search URL with an invalid filter key (and any alias, e.g. both
 * `subject` and `course`) removed, resetting `page` while preserving all other params.
 */
export function removeInvalidSearchFilterHref(
  searchParams: URLSearchParams,
  targetKey: string,
): string {
  const next = new URLSearchParams();
  for (const [k, v] of searchParams.entries()) {
    if (matchesInvalidSearchKey(k, targetKey)) continue;
    if (k.trim().toLowerCase() === "page") continue;
    next.append(k, v);
  }
  const qs = next.toString();
  return qs ? `/search?${qs}` : "/search";
}

function compactText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function tokenizeWords(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function containsWord(text: string, token: string): boolean {
  return tokenizeWords(text).includes(token);
}

function containsWordPrefix(text: string, token: string): boolean {
  return tokenizeWords(text).some((word) => word.startsWith(token));
}

function hasTextMatch(
  text: string,
  token: string,
): "exact" | "prefix" | "substring" | null {
  if (containsWord(text, token)) return "exact";
  if (token.length >= 3 && containsWordPrefix(text, token)) return "prefix";
  if (token.length >= 3 && text.toLowerCase().includes(token)) {
    return "substring";
  }
  return null;
}

export type QueryScoreResult = {
  matched: boolean;
  score: number;
  exactCode: boolean;
  exactAlias: boolean;
};

export type DepartmentMatchResult = {
  matched: boolean;
  score: number;
  exactMatch: boolean;
};

/**
 * Shared department matcher/scorer for search results and autocomplete.
 * Exact name/alias matches rank first; 2-char tokens require word/prefix match
 * so short queries like "os" do not match unrelated words like "hospitality".
 */
export function scoreDepartmentForQuery(
  dept: { name: string; slug: string; aliases: readonly string[] },
  rawQuery: string,
): DepartmentMatchResult {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return { matched: false, score: 0, exactMatch: false };
  }

  const nameLower = dept.name.toLowerCase();
  const slugWords = dept.slug.toLowerCase().replace(/-/g, " ");
  const aliasesLower = dept.aliases.map((alias) => alias.toLowerCase());

  if (nameLower === query || slugWords === query) {
    return { matched: true, score: 600, exactMatch: true };
  }
  if (aliasesLower.includes(query)) {
    return { matched: true, score: 550, exactMatch: true };
  }

  const tokens = tokenizeWords(query);
  if (tokens.length === 0) {
    return { matched: false, score: 0, exactMatch: false };
  }

  let score = 0;
  let allMatch = true;
  for (const token of tokens) {
    if (aliasesLower.includes(token)) {
      score += 180;
    } else if (containsWord(nameLower, token) || containsWord(slugWords, token)) {
      score += 120;
    } else if (aliasesLower.some((alias) => containsWord(alias, token))) {
      score += 110;
    } else if (
      containsWordPrefix(nameLower, token) ||
      containsWordPrefix(slugWords, token)
    ) {
      score += 75;
    } else if (aliasesLower.some((alias) => containsWordPrefix(alias, token))) {
      score += 70;
    } else if (
      token.length >= 3 &&
      (nameLower.includes(token) ||
        slugWords.includes(token) ||
        aliasesLower.some((alias) => alias.includes(token)))
    ) {
      score += 20;
    } else {
      allMatch = false;
      break;
    }
  }

  if (!allMatch) {
    const compactQ = compactText(query);
    if (compactQ.length >= 3) {
      const compactDept = compactText(
        [dept.name, dept.slug, ...dept.aliases].join(" "),
      );
      if (compactDept.includes(compactQ)) {
        return { matched: true, score: 40, exactMatch: false };
      }
    }
    return { matched: false, score: 0, exactMatch: false };
  }

  if (nameLower.includes(query)) {
    score += 30;
  }
  return { matched: true, score, exactMatch: false };
}

/**
 * Shared deterministic comparator used across /search, /papers, and autocomplete
 * so ranking never drifts between surfaces.
 */
export function comparePapersBySearchRank(
  a: SamplePaper,
  b: SamplePaper,
  options: {
    query: string;
    scores: ReadonlyMap<string, number>;
    exactCodeIds?: ReadonlySet<string>;
    exactAliasIds?: ReadonlySet<string>;
    sort: SearchSort;
  },
): number {
  const { query, scores, exactCodeIds, exactAliasIds, sort } = options;
  const aExactCode = exactCodeIds?.has(a.id) ? 1 : 0;
  const bExactCode = exactCodeIds?.has(b.id) ? 1 : 0;
  if (aExactCode !== bExactCode) return bExactCode - aExactCode;

  if (sort === "best" && query) {
    const aExactAlias = exactAliasIds?.has(a.id) ? 1 : 0;
    const bExactAlias = exactAliasIds?.has(b.id) ? 1 : 0;
    if (aExactAlias !== bExactAlias) return bExactAlias - aExactAlias;

    const diff = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
    if (diff !== 0) return diff;
  }

  if (sort === "course") {
    const byCourse = a.course.localeCompare(b.course);
    if (byCourse !== 0) return byCourse;
    if (b.year !== a.year) return b.year - a.year;
    const byExam = a.examType.localeCompare(b.examType);
    if (byExam !== 0) return byExam;
    return a.id.localeCompare(b.id);
  }

  if (sort === "recent") {
    const byAdded = b.addedOrder - a.addedOrder;
    if (byAdded !== 0) return byAdded;
    return a.id.localeCompare(b.id);
  }

  if (b.year !== a.year) return b.year - a.year;
  const byCourse = a.course.localeCompare(b.course);
  if (byCourse !== 0) return byCourse;
  const byExam = a.examType.localeCompare(b.examType);
  if (byExam !== 0) return byExam;
  return a.id.localeCompare(b.id);
}

function buildSearchVocabulary(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): Set<string> {
  const words = new Set<string>();

  function addWords(text: string | null | undefined) {
    if (!text) return;
    for (const word of text.toLowerCase().split(/[^a-z0-9]+/)) {
      if (word.length >= 2) {
        words.add(word);
      }
    }
  }

  for (const dept of DEPARTMENTS) {
    addWords(dept.name);
    for (const alias of dept.aliases) addWords(alias);
  }
  for (const sem of STANDARD_SEMESTERS) {
    addWords(sem.label);
    for (const alias of sem.aliases) addWords(alias);
  }
  for (const exam of EXAM_TYPES) {
    addWords(exam);
  }
  for (const paper of getVisiblePapers(papers)) {
    addWords(paper.course);
    addWords(paper.title);
    addWords(paper.semester);
    addWords(paper.academicTerm);
    addWords(paper.teacher);
    addWords(paper.section);
    for (const alias of paper.courseAliases) addWords(alias);
    for (const topic of paper.topics) addWords(topic);
  }
  return words;
}

const CATALOG_WORDS = buildSearchVocabulary(SAMPLE_PAPERS);
const CATALOG_WORD_LIST = Array.from(CATALOG_WORDS);

function splitGluedWord(token: string, vocab: Set<string>): string | null {
  if (token.length < 5) return null;
  for (let i = 2; i <= token.length - 2; i += 1) {
    const left = token.slice(0, i);
    const right = token.slice(i);
    if (left.length < 3 && right.length < 3) continue;
    if (vocab.has(left) && vocab.has(right)) {
      return `${left} ${right}`;
    }
  }
  return null;
}

function correctSingleToken(
  token: string,
  vocab: Set<string>,
  wordList: string[],
): string | null {
  const lower = token.toLowerCase();
  if (lower.length < 3 || /^\d+$/.test(lower) || vocab.has(lower)) {
    return null;
  }

  const split = splitGluedWord(lower, vocab);
  if (split) {
    return split;
  }

  let bestWord: string | null = null;
  let bestDist = Infinity;
  const maxAllowed = lower.length <= 4 ? 1 : lower.length <= 8 ? 2 : 3;

  for (const candidate of wordList) {
    if (candidate.length < 3) continue;
    if (Math.abs(candidate.length - lower.length) > maxAllowed) continue;
    const dist = editDistance(lower, candidate);
    if (dist <= maxAllowed && dist < bestDist) {
      bestDist = dist;
      bestWord = candidate;
    } else if (dist === bestDist && bestWord && candidate.length > bestWord.length) {
      // Slight preference for fuller words on ties (e.g. "midterm" over "mid")
      bestWord = candidate;
    }
  }

  return bestWord;
}

/**
 * Local spelling/normalization corrector derived strictly from visible catalog words.
 * Returns null if no correction is needed or found.
 */
export function suggestCorrectedQuery(
  rawQuery: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string | null {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  const visiblePapers = getVisiblePapers(papers);

  // Never rewrite exact visible paper IDs or exact recorded course codes
  const normalizedCode = normalizeCourseCode(trimmed);
  if (
    visiblePapers.some(
      (paper) =>
        paper.id === trimmed ||
        paper.legacyId.toLowerCase() === trimmed.toLowerCase() ||
        (normalizedCode !== null &&
          paper.normalizedCourseCode === normalizedCode),
    )
  ) {
    return null;
  }

  const vocab =
    papers === SAMPLE_PAPERS ? CATALOG_WORDS : buildSearchVocabulary(visiblePapers);
  const wordList =
    papers === SAMPLE_PAPERS ? CATALOG_WORD_LIST : Array.from(vocab);

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  let changed = false;

  const corrected = tokens.map((token) => {
    const clean = token.toLowerCase().replace(/[^a-z0-9]/g, "");
    const fixed = correctSingleToken(clean, vocab, wordList);
    if (fixed) {
      changed = true;
      return fixed;
    }
    return token;
  });

  if (!changed) return null;
  const candidate = corrected.join(" ").trim();
  return candidate.toLowerCase() === trimmed.toLowerCase() ? null : candidate;
}

/**
 * Scores a subject/course against a query using the same normalized course-code
 * pinning, alias matching, and compact-text rules as paper search, without
 * matching unrelated paper topics or exam words.
 */
export function scoreSubjectForQuery(
  subject: Pick<Subject, "name" | "courseCode" | "normalizedCourseCode" | "aliases">,
  rawQuery: string,
): QueryScoreResult {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return { matched: true, score: 0, exactCode: false, exactAlias: false };
  }

  const normalizedQueryCode = normalizeCourseCode(query);
  if (
    normalizedQueryCode &&
    subject.normalizedCourseCode &&
    normalizedQueryCode === subject.normalizedCourseCode
  ) {
    return { matched: true, score: 1000, exactCode: true, exactAlias: false };
  }

  const nameLower = subject.name.toLowerCase();
  const codeLower = subject.courseCode?.toLowerCase() ?? "";
  const aliasesLower = subject.aliases.map((a) => a.toLowerCase());

  if (nameLower === query) {
    return { matched: true, score: 600, exactCode: false, exactAlias: false };
  }
  if (aliasesLower.includes(query)) {
    return { matched: true, score: 550, exactCode: false, exactAlias: true };
  }

  let score = 0;
  let allTokensMatch = true;
  const tokens = query.split(/\s+/).filter(Boolean);

  for (const token of tokens) {
    const tokenCode = normalizeCourseCode(token);
    if (
      tokenCode &&
      subject.normalizedCourseCode &&
      tokenCode === subject.normalizedCourseCode
    ) {
      score += 400;
      continue;
    }

    if (aliasesLower.includes(token)) {
      score += 180;
    } else if (aliasesLower.some((alias) => containsWord(alias, token))) {
      score += 120;
    } else if (containsWord(nameLower, token)) {
      score += 100;
    } else if (containsWordPrefix(nameLower, token)) {
      score += 75;
    } else if (aliasesLower.some((alias) => containsWordPrefix(alias, token))) {
      score += 70;
    } else if (
      codeLower.includes(token) ||
      (tokenCode !== null && (subject.normalizedCourseCode?.includes(tokenCode) ?? false))
    ) {
      score += 55;
    } else if (
      token.length >= 3 &&
      (nameLower.includes(token) || aliasesLower.some((alias) => alias.includes(token)))
    ) {
      score += 20;
    } else {
      allTokensMatch = false;
      break;
    }
  }

  if (!allTokensMatch) {
    const compactQ = compactText(query);
    if (compactQ.length >= 3) {
      const compactSubject = compactText(
        [subject.name, subject.courseCode ?? "", ...subject.aliases].join(" "),
      );
      if (compactSubject.includes(compactQ)) {
        return { matched: true, score: 45, exactCode: false, exactAlias: false };
      }
    }
    return { matched: false, score: 0, exactCode: false, exactAlias: false };
  }

  if (containsWord(nameLower, query) || aliasesLower.some((a) => containsWord(a, query))) {
    score += 30;
  } else if (query.length >= 3 && nameLower.includes(query)) {
    score += 15;
  }
  return { matched: true, score, exactCode: false, exactAlias: false };
}

export function scorePaperForQuery(
  paper: SamplePaper,
  rawQuery: string,
): QueryScoreResult {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return { matched: true, score: 0, exactCode: false, exactAlias: false };
  }

  const normalizedQueryCode = normalizeCourseCode(query);
  const dept = getDepartmentBySlug(paper.department);
  const deptAliases = dept?.aliases ?? [];
  const deptName = dept?.name ?? "";
  const semesterLabel = formatSemester(paper.semester);
  const semDef = getSemesterByValue(semesterLabel);

  // Exact normalized course code pinning (e.g. CS201 == CS-201 == cs 201)
  if (
    normalizedQueryCode &&
    paper.normalizedCourseCode &&
    normalizedQueryCode === paper.normalizedCourseCode
  ) {
    return { matched: true, score: 1000, exactCode: true, exactAlias: false };
  }

  // Exact paper ID match
  if (query === paper.id || query === paper.legacyId.toLowerCase()) {
    return { matched: true, score: 950, exactCode: true, exactAlias: false };
  }

  const courseLower = paper.course.toLowerCase();
  const titleLower = paper.title.toLowerCase();
  const topicsLower = paper.topics.map((t) => t.toLowerCase());
  const aliasesLower = paper.courseAliases.map((a) => a.toLowerCase());

  if (courseLower === query || titleLower === query) {
    return { matched: true, score: 600, exactCode: false, exactAlias: false };
  }
  if (aliasesLower.includes(query)) {
    return { matched: true, score: 550, exactCode: false, exactAlias: true };
  }

  const haystack = [
    paper.id,
    paper.title,
    paper.course,
    paper.courseCode ?? "",
    paper.normalizedCourseCode ?? "",
    ...paper.courseAliases,
    deptName,
    paper.department,
    ...deptAliases,
    paper.institute,
    semesterLabel,
    ...(semDef ? [semDef.shortLabel, semDef.slug, ...semDef.aliases] : []),
    String(paper.year),
    paper.academicTerm ?? "",
    paper.examType,
    paper.teacher ?? "",
    paper.section ?? "",
    paper.status,
    ...paper.topics,
  ]
    .join(" ")
    .toLowerCase();

  let score = 0;
  let allTokensMatch = true;
  const tokens = query.split(/\s+/).filter(Boolean);

  for (const token of tokens) {
    const tokenCode = normalizeCourseCode(token);
    if (
      tokenCode &&
      paper.normalizedCourseCode &&
      tokenCode === paper.normalizedCourseCode
    ) {
      score += 400;
      continue;
    }

    if (aliasesLower.includes(token)) {
      score += 180;
    } else if (aliasesLower.some((alias) => containsWord(alias, token))) {
      score += 120;
    } else if (containsWord(courseLower, token)) {
      score += 100;
    } else if (containsWordPrefix(courseLower, token)) {
      score += 75;
    } else if (aliasesLower.some((alias) => containsWordPrefix(alias, token))) {
      score += 70;
    } else if (hasTextMatch(titleLower, token) === "exact" || hasTextMatch(titleLower, token) === "prefix") {
      score += 55;
    } else if (
      topicsLower.some((topic) => {
        const match = hasTextMatch(topic, token);
        return match === "exact" || match === "prefix";
      })
    ) {
      score += 45;
    } else if (hasTextMatch(haystack, token) === "exact" || hasTextMatch(haystack, token) === "prefix") {
      score += 25;
    } else if (
      token.length >= 3 &&
      (courseLower.includes(token) || aliasesLower.some((alias) => alias.includes(token)))
    ) {
      score += 20;
    } else if (token.length >= 3 && titleLower.includes(token)) {
      score += 15;
    } else if (token.length >= 3 && topicsLower.some((topic) => topic.includes(token))) {
      score += 12;
    } else if (token.length >= 3 && haystack.includes(token)) {
      score += 8;
    } else {
      allTokensMatch = false;
      break;
    }
  }

  // Fallback for concatenated words or punctuation differences (e.g. "datastructures", "kmap")
  if (!allTokensMatch) {
    const compactQ = compactText(query);
    if (compactQ.length >= 3) {
      const compactHaystack = compactText(haystack);
      if (compactHaystack.includes(compactQ)) {
        return { matched: true, score: 45, exactCode: false, exactAlias: false };
      }
    }
    return { matched: false, score: 0, exactCode: false, exactAlias: false };
  }

  if (
    courseLower.includes(query) ||
    aliasesLower.some((alias) => alias === query || containsWord(alias, query))
  ) {
    score += 30;
  } else if (query.length >= 3 && haystack.includes(query)) {
    score += 15;
  }

  return { matched: true, score, exactCode: false, exactAlias: false };
}

function matchesFacetFilters(
  paper: SamplePaper,
  filters: SearchFilters,
  skipFacet?:
    | "dept"
    | "exam"
    | "year"
    | "course"
    | "semester"
    | "teacher"
    | "section"
    | "status"
    | "q",
): boolean {
  if (skipFacet !== "dept" && filters.dept.length > 0) {
    if (!filters.dept.includes(paper.department)) return false;
  }
  if (skipFacet !== "exam" && filters.exam.length > 0) {
    if (!filters.exam.includes(paper.examType)) return false;
  }
  if (skipFacet !== "year" && filters.year.length > 0) {
    if (!filters.year.includes(paper.year)) return false;
  }
  if (skipFacet !== "course" && filters.course.length > 0) {
    const matchedCourse = filters.course.some(
      (target) =>
        paper.courseSlug.toLowerCase() === target ||
        paper.course.toLowerCase() === target ||
        (paper.normalizedCourseCode !== null &&
          paper.normalizedCourseCode === normalizeCourseCode(target)),
    );
    if (!matchedCourse) return false;
  }
  if (skipFacet !== "semester" && filters.semester.length > 0) {
    const paperSem = formatSemester(paper.semester);
    if (!filters.semester.includes(paperSem)) return false;
  }
  if (skipFacet !== "teacher" && filters.teacher.length > 0) {
    if (!paper.teacher || !filters.teacher.includes(paper.teacher)) return false;
  }
  if (skipFacet !== "section" && filters.section.length > 0) {
    if (!paper.section || !filters.section.includes(paper.section)) return false;
  }
  if (skipFacet !== "status" && filters.status.length > 0) {
    if (!filters.status.includes(paper.status)) return false;
  }
  if (skipFacet !== "q" && filters.q) {
    if (!scorePaperForQuery(paper, filters.q).matched) return false;
  }
  return true;
}

export function runSearch(
  filters: SearchFilters,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): SearchResult {
  const visiblePapers = getVisiblePapers(papers);
  const hasInvalid = Boolean(
    filters.invalidFilters && filters.invalidFilters.length > 0,
  );
  let effectiveQuery = filters.q;
  let appliedCorrection: string | null = null;

  let matched = hasInvalid
    ? []
    : visiblePapers.filter((paper) => matchesFacetFilters(paper, filters));

  // If exact query returned 0 matches (and no invalid filters), try spelling-tolerant correction WITHOUT mutating filters.q
  if (!hasInvalid && matched.length === 0 && filters.q) {
    const corrected = suggestCorrectedQuery(filters.q, visiblePapers);
    if (corrected) {
      const correctedFilters: SearchFilters = { ...filters, q: corrected };
      const correctedMatches = visiblePapers.filter((paper) =>
        matchesFacetFilters(paper, correctedFilters),
      );
      if (correctedMatches.length > 0) {
        matched = correctedMatches;
        effectiveQuery = corrected;
        appliedCorrection = corrected;
      }
    }
  }

  const exactCodeMatchIds = new Set<string>();
  const exactAliasMatchIds = new Set<string>();
  const scored = new Map<string, number>();

  for (const paper of visiblePapers) {
    const result = scorePaperForQuery(paper, effectiveQuery);
    if (result.exactCode && !appliedCorrection) {
      exactCodeMatchIds.add(paper.id);
    }
    if (result.exactAlias && !appliedCorrection) {
      exactAliasMatchIds.add(paper.id);
    }
    scored.set(paper.id, result.score);
  }

  const effectiveFilters: SearchFilters = appliedCorrection
    ? { ...filters, q: effectiveQuery }
    : filters;

  matched.sort((a, b) =>
    comparePapersBySearchRank(a, b, {
      query: effectiveQuery,
      scores: scored,
      exactCodeIds: exactCodeMatchIds,
      exactAliasIds: exactAliasMatchIds,
      sort: filters.sort,
    }),
  );

  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, filters.page), totalPages);
  const start = (safePage - 1) * PAGE_SIZE;
  const items = matched.slice(start, start + PAGE_SIZE);

  // Facets show counts matching ALL other active filters (OR within facet, AND across)
  const deptPool = visiblePapers.filter((p) =>
    matchesFacetFilters(p, effectiveFilters, "dept"),
  );
  const examPool = visiblePapers.filter((p) =>
    matchesFacetFilters(p, effectiveFilters, "exam"),
  );
  const yearPool = visiblePapers.filter((p) =>
    matchesFacetFilters(p, effectiveFilters, "year"),
  );
  const semesterPool = visiblePapers.filter((p) =>
    matchesFacetFilters(p, effectiveFilters, "semester"),
  );
  const teacherPool = visiblePapers.filter((p) =>
    matchesFacetFilters(p, effectiveFilters, "teacher"),
  );
  const sectionPool = visiblePapers.filter((p) =>
    matchesFacetFilters(p, effectiveFilters, "section"),
  );
  const statusPool = visiblePapers.filter((p) =>
    matchesFacetFilters(p, effectiveFilters, "status"),
  );

  const recordedTeachers = getAllRecordedTeachers(visiblePapers);
  const recordedSections = getAllRecordedSections(visiblePapers);

  const facets: SearchFacets = {
    department: DEPARTMENTS.map((dept) => ({
      value: dept.slug,
      label: dept.name,
      count: deptPool.filter((p) => p.department === dept.slug).length,
      active: filters.dept.includes(dept.slug),
    })),
    exam: EXAM_TYPES.map((exam) => ({
      value: exam,
      label: exam,
      count: examPool.filter((p) => p.examType === exam).length,
      active: filters.exam.includes(exam),
    })),
    year: getAllYears(visiblePapers).map((year) => ({
      value: String(year),
      label: String(year),
      count: yearPool.filter((p) => p.year === year).length,
      active: filters.year.includes(year),
    })),
    semester: getAllSemesters(visiblePapers).map((semester) => ({
      value: semester,
      label: semester,
      count: semesterPool.filter((p) => formatSemester(p.semester) === semester)
        .length,
      active: filters.semester.includes(semester),
    })),
    teacher: recordedTeachers.map((teacher) => ({
      value: teacher,
      label: teacher,
      count: teacherPool.filter((p) => p.teacher === teacher).length,
      active: filters.teacher.includes(teacher),
    })),
    section: recordedSections.map((section) => ({
      value: section,
      label: section,
      count: sectionPool.filter((p) => p.section === section).length,
      active: filters.section.includes(section),
    })),
    status: getAllStatuses(visiblePapers).map((status) => ({
      value: status,
      label: status,
      count: statusPool.filter((p) => p.status === status).length,
      active: filters.status.includes(status),
    })),
  };

  const matchingDepartments =
    !hasInvalid && effectiveQuery
      ? DEPARTMENTS.map((dept) => {
          const match = scoreDepartmentForQuery(dept, effectiveQuery);
          const count = visiblePapers.filter(
            (p) => p.department === dept.slug,
          ).length;
          return { dept, match, count };
        })
          .filter((entry) => entry.match.matched)
          .sort((a, b) => {
            const aHas = a.count > 0 ? 1 : 0;
            const bHas = b.count > 0 ? 1 : 0;
            if (aHas !== bHas) return bHas - aHas;
            if (b.match.score !== a.match.score) {
              return b.match.score - a.match.score;
            }
            if (b.count !== a.count) return b.count - a.count;
            return a.dept.name.localeCompare(b.dept.name);
          })
          .map((entry) => entry.dept)
      : [];

  // Blocking filter analysis when zero results
  const blockingSuggestions: BlockingFilterSuggestion[] = [];
  if (total === 0 && !hasInvalid) {
    const checkList: Array<{
      facet: BlockingFilterSuggestion["facet"];
      active: boolean;
      label: string;
    }> = [
      { facet: "dept", active: filters.dept.length > 0, label: "Department filter" },
      { facet: "exam", active: filters.exam.length > 0, label: "Exam filter" },
      { facet: "year", active: filters.year.length > 0, label: "Year filter" },
      { facet: "course", active: filters.course.length > 0, label: "Subject filter" },
      { facet: "semester", active: filters.semester.length > 0, label: "Semester filter" },
      { facet: "teacher", active: filters.teacher.length > 0, label: "Teacher filter" },
      { facet: "section", active: filters.section.length > 0, label: "Section filter" },
      { facet: "status", active: filters.status.length > 0, label: "Status filter" },
      { facet: "q", active: Boolean(filters.q), label: `Search query "${filters.q}"` },
    ];
    for (const item of checkList) {
      if (!item.active) continue;
      const count = visiblePapers.filter((p) =>
        matchesFacetFilters(p, filters, item.facet),
      ).length;
      if (count > 0) {
        blockingSuggestions.push({
          facet: item.facet,
          label: item.label,
          resultCount: count,
        });
      }
    }
  }

  return {
    filters: { ...filters, page: safePage },
    items,
    total,
    page: safePage,
    totalPages,
    facets,
    matchingDepartments,
    exactCodeMatchIds,
    blockingSuggestions,
    appliedCorrection,
  };
}

/**
 * Shared local autocomplete builder for both HeaderSearchPanel and /search.
 * Matches prefixes before full words across departments, semesters, exam types,
 * courses/subjects, and sample papers — with typo-tolerant fallback.
 */
export function getAutocompleteSuggestions(
  rawQuery: string,
  options?: {
    idPrefix?: string;
    maxPapers?: number;
    papers?: readonly SamplePaper[];
  },
): {
  groups: AutocompleteGroup[];
  flatItems: AutocompleteItem[];
  totalMatches: number;
  correctedQuery: string | null;
} {
  const idPrefix = options?.idPrefix ?? "ac";
  const maxPapers = options?.maxPapers ?? 6;
  const visiblePapers = getVisiblePapers(options?.papers ?? SAMPLE_PAPERS);
  const allCourses = getAllCourses(visiblePapers);
  const papersForDept = (slug: string) =>
    visiblePapers.filter((p) => p.department === slug);
  const trimmed = rawQuery.trim();

  if (!trimmed) {
    const quickEntries: Array<{ item: AutocompleteItem; count: number; order: number }> = [];
    for (let i = 0; i < QUICK_CHOICE_NAMES.length; i += 1) {
      const name = QUICK_CHOICE_NAMES[i];
      const dept = DEPARTMENTS.find(
        (item) => item.name.toLowerCase() === name.toLowerCase(),
      );
      if (dept) {
        const deptPapers = papersForDept(dept.slug);
        quickEntries.push({
          count: deptPapers.length,
          order: i,
          item: {
            id: `${idPrefix}-quick-dept-${dept.slug}`,
            label: dept.name,
            meta: formatShortCountLabel(deptPapers),
            badge: "Department",
            href: getDepartmentPath(dept.slug),
            searchQuery: dept.name,
          },
        });
        continue;
      }
      const course = allCourses.find(
        (item) => item.course.toLowerCase() === name.toLowerCase(),
      );
      if (course) {
        const coursePapers = visiblePapers.filter(
          (p) =>
            p.department === course.department &&
            p.courseSlug === course.courseSlug,
        );
        quickEntries.push({
          count: coursePapers.length,
          order: i,
          item: {
            id: `${idPrefix}-quick-course-${course.courseSlug}`,
            label: course.course,
            meta: formatShortCountLabel(coursePapers),
            badge: "Course",
            href: getCoursePath(course.department, course.courseSlug),
            searchQuery: course.course,
          },
        });
      }
    }
    // Demote empty quick choices (0 visible papers) below populated ones.
    quickEntries.sort((a, b) => {
      const aHas = a.count > 0 ? 1 : 0;
      const bHas = b.count > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      return a.order - b.order;
    });
    const quickItems = quickEntries.map((entry) => entry.item);
    return {
      groups: [
        { key: "quick", heading: "Popular choices", items: quickItems },
      ],
      flatItems: quickItems,
      totalMatches: quickItems.length,
      correctedQuery: null,
    };
  }

  function matchForQuery(q: string) {
    const lower = q.toLowerCase();
    const compact = compactText(q);

    const departments: AutocompleteItem[] = DEPARTMENTS.map((department) => {
      const deptPapers = papersForDept(department.slug);
      return {
        department,
        match: scoreDepartmentForQuery(department, q),
        deptPapers,
      };
    })
      .filter((entry) => entry.match.matched)
      .sort((a, b) => {
        const aHas = a.deptPapers.length > 0 ? 1 : 0;
        const bHas = b.deptPapers.length > 0 ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        if (b.match.score !== a.match.score) return b.match.score - a.match.score;
        if (b.deptPapers.length !== a.deptPapers.length) {
          return b.deptPapers.length - a.deptPapers.length;
        }
        return a.department.name.localeCompare(b.department.name);
      })
      .map(({ department, deptPapers }) => ({
        id: `${idPrefix}-dept-${department.slug}`,
        label: department.name,
        meta: formatShortCountLabel(deptPapers),
        badge: "Department",
        href: getDepartmentPath(department.slug),
        searchQuery: department.name,
      }));

    const semesters: AutocompleteItem[] = STANDARD_SEMESTERS.map((sem) => {
      const text = [sem.label, sem.shortLabel, sem.slug, ...sem.aliases]
        .join(" ")
        .toLowerCase();
      const matched =
        hasTextMatch(text, lower) !== null ||
        (compact.length >= 2 && compactText(text).includes(compact));
      const semPapers = visiblePapers.filter(
        (paper) => formatSemester(paper.semester) === sem.label,
      );
      return { sem, matched, semPapers };
    })
      .filter((entry) => entry.matched)
      .sort((a, b) => {
        const aHas = a.semPapers.length > 0 ? 1 : 0;
        const bHas = b.semPapers.length > 0 ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        return a.sem.number - b.sem.number;
      })
      .map(({ sem, semPapers }) => ({
        id: `${idPrefix}-sem-${sem.slug}`,
        label: sem.label,
        meta: formatShortCountLabel(semPapers),
        badge: "Semester",
        href: `/search?semester=${encodeURIComponent(sem.label)}`,
        searchQuery: sem.label,
      }));

    const exams: AutocompleteItem[] = EXAM_TYPES.map((exam) => {
      const examLower = exam.toLowerCase();
      const matched =
        hasTextMatch(examLower, lower) !== null ||
        (lower === "mid" && exam === "Midterm");
      const examPapers = visiblePapers.filter((p) => p.examType === exam);
      return { exam, matched, examPapers };
    })
      .filter((entry) => entry.matched)
      .sort((a, b) => {
        const aHas = a.examPapers.length > 0 ? 1 : 0;
        const bHas = b.examPapers.length > 0 ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        return a.exam.localeCompare(b.exam);
      })
      .map(({ exam, examPapers }) => ({
        id: `${idPrefix}-exam-${exam.toLowerCase()}`,
        label: `${exam} papers`,
        meta: formatShortCountLabel(examPapers),
        badge: "Exam",
        href: `/search?exam=${encodeURIComponent(exam)}`,
        searchQuery: exam,
      }));

    const courses: AutocompleteItem[] = allCourses
      .map((course) => {
        const scored = scoreSubjectForQuery(
          {
            name: course.course,
            courseCode: course.courseCode,
            normalizedCourseCode: course.normalizedCourseCode,
            aliases: course.courseAliases,
          },
          q,
        );
        const coursePapers = visiblePapers.filter(
          (p) =>
            p.department === course.department &&
            p.courseSlug === course.courseSlug,
        );
        return { course, scored, coursePapers };
      })
      .filter((entry) => entry.scored.matched)
      .sort((a, b) => {
        if (a.scored.exactCode !== b.scored.exactCode) {
          return a.scored.exactCode ? -1 : 1;
        }
        if (a.scored.exactAlias !== b.scored.exactAlias) {
          return a.scored.exactAlias ? -1 : 1;
        }
        if (b.scored.score !== a.scored.score) {
          return b.scored.score - a.scored.score;
        }
        const aHas = a.coursePapers.length > 0 ? 1 : 0;
        const bHas = b.coursePapers.length > 0 ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        return a.course.course.localeCompare(b.course.course);
      })
      .map(({ course, coursePapers }) => ({
        id: `${idPrefix}-course-${course.courseSlug}`,
        label: course.courseCode
          ? `${course.courseCode} — ${course.course}`
          : course.course,
        meta: formatShortCountLabel(coursePapers),
        badge: "Course",
        href: getCoursePath(course.department, course.courseSlug),
        searchQuery: course.course,
      }));

    const paperScores = new Map<string, number>();
    const exactCodeIds = new Set<string>();
    const exactAliasIds = new Set<string>();
    const matchingPapers = visiblePapers.filter((paper) => {
      const scored = scorePaperForQuery(paper, q);
      if (!scored.matched) return false;
      paperScores.set(paper.id, scored.score);
      if (scored.exactCode) exactCodeIds.add(paper.id);
      if (scored.exactAlias) exactAliasIds.add(paper.id);
      return true;
    });
    matchingPapers.sort((a, b) =>
      comparePapersBySearchRank(a, b, {
        query: q,
        scores: paperScores,
        exactCodeIds,
        exactAliasIds,
        sort: "best",
      }),
    );
    const papers: AutocompleteItem[] = matchingPapers
      .slice(0, maxPapers)
      .map((paper) => ({
        id: `${idPrefix}-paper-${paper.id}`,
        label: paper.title,
        meta: `${paper.examType} · ${paper.year}`,
        badge: paper.status === "Real" ? "Past paper" : "Sample",
        href: getPaperPath(paper),
        searchQuery: paper.title,
      }));
    const paperCounts = getPaperStatusCounts(matchingPapers);
    const papersHeading =
      paperCounts.real > 0 && paperCounts.sample === 0
        ? "Past papers"
        : paperCounts.sample > 0 && paperCounts.real === 0
          ? "Sample listings"
          : "Papers & sample listings";

    return {
      departments,
      semesters,
      exams,
      courses,
      papers,
      papersHeading,
      totalMatches:
        departments.length +
        semesters.length +
        exams.length +
        courses.length +
        matchingPapers.length,
    };
  }

  let matched = matchForQuery(trimmed);
  let correctedQuery: string | null = null;

  if (matched.totalMatches === 0) {
    const candidate = suggestCorrectedQuery(trimmed, visiblePapers);
    if (candidate) {
      const retry = matchForQuery(candidate);
      if (retry.totalMatches > 0) {
        matched = retry;
        correctedQuery = candidate;
      }
    }
  }

  const groups: AutocompleteGroup[] = [
    ...(matched.departments.length > 0
      ? [
          {
            key: "departments" as const,
            heading: "Departments",
            items: matched.departments,
          },
        ]
      : []),
    ...(matched.semesters.length > 0
      ? [
          {
            key: "semesters" as const,
            heading: "Semesters",
            items: matched.semesters,
          },
        ]
      : []),
    ...(matched.exams.length > 0
      ? [
          {
            key: "exams" as const,
            heading: "Exam types",
            items: matched.exams,
          },
        ]
      : []),
    ...(matched.courses.length > 0
      ? [
          {
            key: "courses" as const,
            heading: "Courses / subjects",
            items: matched.courses,
          },
        ]
      : []),
    ...(matched.papers.length > 0
      ? [
          {
            key: "papers" as const,
            heading: matched.papersHeading,
            items: matched.papers,
          },
        ]
      : []),
  ];

  return {
    groups,
    flatItems: groups.flatMap((group) => group.items),
    totalMatches: matched.totalMatches,
    correctedQuery,
  };
}

export function splitForHighlight(
  text: string,
  query: string,
): Array<{ text: string; match: boolean }> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [{ text, match: false }];
  }

  const tokens = Array.from(
    new Set(
      trimmed
        .split(/\s+/)
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .filter((t) => t.length >= 2),
    ),
  );

  if (tokens.length === 0) {
    return [{ text, match: false }];
  }

  const regex = new RegExp(`(${tokens.join("|")})`, "gi");
  const parts = text.split(regex);
  const lowerTokens = new Set(
    trimmed
      .split(/\s+/)
      .map((t) => t.toLowerCase())
      .filter((t) => t.length >= 2),
  );

  return parts
    .filter((part) => part.length > 0)
    .map((part) => ({
      text: part,
      match: lowerTokens.has(part.toLowerCase()),
    }));
}

export function hasActiveFilters(filters: SearchFilters): boolean {
  return Boolean(
    (filters.invalidFilters && filters.invalidFilters.length > 0) ||
      filters.q ||
      filters.dept.length > 0 ||
      filters.exam.length > 0 ||
      filters.year.length > 0 ||
      filters.course.length > 0 ||
      filters.semester.length > 0 ||
      filters.teacher.length > 0 ||
      filters.section.length > 0 ||
      filters.status.length > 0,
  );
}
