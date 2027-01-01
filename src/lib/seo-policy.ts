import type { Metadata, MetadataRoute } from "next";
import {
  LIVE_URL,
  SAMPLE_PAPERS,
  SITE_NAME,
  SITE_TAGLINE,
  formatCourseHeading,
  formatSemester,
  getDepartmentExamPath,
  getDepartmentExamYearPath,
  getPaperFileAvailabilityText,
  getPaperStatusCounts,
  getSemesterPath,
  getVisiblePapers,
  isWithdrawnPaper,
  resolvePaperDetail,
  type ExamType,
  type PaperStatusCounts,
  type SamplePaper,
} from "./catalog";
import {
  applyResultsFilterAndSort,
  buildResultsUrl,
  getDepartmentCourseExamUrl,
  getDepartmentCourseUrl,
  getDepartmentUrl,
  getRawQueryEntries,
  normalizePagination,
  parseResultsRoute,
  validateDepartmentParam,
  validateDeptCourseRelation,
  validateExamParam,
  validateSemesterSlugParam,
  validateYearParam,
  type RawQueryParams,
} from "./paper-routes";
import { PAGE_SIZE } from "./search";

export { getPaperStatusCounts, type PaperStatusCounts };

/**
 * Single authoritative production origin for canonical URLs, sitemap, and robots.txt.
 * Never derived from request headers, window.location, or untrusted query params.
 */
export const SITE_ORIGIN = new URL(LIVE_URL).origin;

/** Reusable branded Open Graph image generated statically by src/app/opengraph-image.tsx. */
export const OG_IMAGE_PATH = "/opengraph-image";
export const OG_IMAGE_URL = `${SITE_ORIGIN}${OG_IMAGE_PATH}`;
export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;
export const OG_IMAGE_ALT = `${SITE_NAME} — Student-built archive for university past papers`;

/** Server-only environment variable name controlling owner publication permission. */
export const PUBLIC_INDEXING_ENV_VAR = "PUBLIC_INDEXING_ENABLED";

export type IndexingReason =
  | "publication-disabled"
  | "no-real-papers"
  | "sample-only"
  | "withdrawn"
  | "empty-results"
  | "filtered-results"
  | "non-canonical-alias"
  | "utility-page"
  | "eligible";

export type SeoRouteType =
  | "home"
  | "papers"
  | "department"
  | "course"
  | "course-exam"
  | "detail"
  | "semester"
  | "dept-exam"
  | "dept-exam-year"
  | "search"
  | "saved"
  | "offline"
  | "info"
  | "not-found";

export type SeoPolicyConfig = {
  /**
   * Raw value of PUBLIC_INDEXING_ENABLED or an explicit boolean override for tests.
   * When omitted in getServerSeoConfig(), read strictly from server process.env.
   */
  publicIndexingEnabled?: string | boolean | null | undefined;
  /** Catalog papers source of truth. Defaults to SAMPLE_PAPERS. */
  papers?: readonly SamplePaper[];
};

export type SeoRouteInput = {
  routeType: SeoRouteType;
  /** Relative pathname for non-dynamic routes (e.g. "/about", "/saved", "/papers"). */
  path?: string;
  /** Raw department route segment (or canonical slug when calling programmatically). */
  department?: string | null;
  /** Raw course route segment (or canonical slug when calling programmatically). */
  course?: string | null;
  /** Canonical ExamType enum or raw exam segment (e.g. "mid", "midterm"). */
  exam?: ExamType | string | null;
  /**
   * Raw URL exam segment from route params (e.g. "Midterm", "MID", "mid", "midterm").
   * When supplied, exact lowercase match is required for canonical status.
   */
  rawExamSegment?: string | null;
  /** Raw semester route segment slug (e.g. "semester-3"). */
  semester?: string | null;
  /** Numeric year or raw year route segment string. */
  year?: number | string | null;
  rawPaperParam?: string | null;
  queryParams?: RawQueryParams | null;
  /** Explicit route validity override when caller already validated route params. */
  isRouteValid?: boolean;
};

export type CanonicalResolution = {
  isRouteValid: boolean;
  isNonCanonicalAlias: boolean;
  hasQueryParams: boolean;
  canonicalPath: string | null;
  canonicalUrl: string | null;
  matchingRealCount: number;
  matchingSampleCount: number;
  matchingVisibleCount: number;
};

export type IndexingDecision = {
  indexable: boolean;
  follow: boolean;
  /** Internal classification code; never display in public UI. */
  reason: IndexingReason;
  realCount: number;
  visibleCount: number;
  canonicalPath: string | null;
  canonicalUrl: string | null;
};

const ELIGIBLE_ROUTE_TYPES = new Set<SeoRouteType>([
  "home",
  "department",
  "course",
  "course-exam",
]);

/** Listing routes whose canonical URLs preserve pagination and normalized filters. */
const COLLECTION_CANONICAL_ROUTE_TYPES = new Set<SeoRouteType>([
  "papers",
  "department",
  "course",
  "course-exam",
  "semester",
  "dept-exam",
  "dept-exam-year",
]);

const TRACKING_QUERY_KEYS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "ref",
]);

const FILTER_QUERY_KEYS = new Set([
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
]);

/**
 * Only the exact string "true" enables owner publication permission.
 * Missing, empty, whitespace-padded, uppercase, or invalid values stay disabled.
 */
export function parsePublicationFlag(raw: unknown): boolean {
  return raw === "true";
}

/**
 * Reads server-side publication gate config. Call only in Server Components,
 * route handlers, metadata generators, robots.ts, or sitemap.ts.
 */
export function getServerSeoConfig(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): SeoPolicyConfig {
  return {
    publicIndexingEnabled: process.env[PUBLIC_INDEXING_ENV_VAR],
    papers,
  };
}

/**
 * Evaluates whether owner permission is enabled under the supplied config.
 * Never falls back to process.env when a config object is explicitly passed.
 */
export function isPublicationEnabled(config?: SeoPolicyConfig): boolean {
  if (config === undefined) {
    return parsePublicationFlag(process.env[PUBLIC_INDEXING_ENV_VAR]);
  }
  const flag = config.publicIndexingEnabled;
  if (typeof flag === "boolean") {
    return flag;
  }
  return parsePublicationFlag(flag);
}

/**
 * Returns only genuinely published Real papers from the catalog.
 * Sample, Withdrawn, and any unrecognized status are strictly excluded.
 */
export function getPublishedRealPapers(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): SamplePaper[] {
  return papers.filter((paper) => paper.status === "Real");
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Formats an honest listing summary phrase for metadata descriptions.
 * Never counts Real papers as samples and never advertises PDFs/downloads.
 */
export function formatListingCountsPhrase(
  counts: PaperStatusCounts,
  qualifier?: string,
): string {
  const q = qualifier ? `${qualifier} ` : "";
  const parts: string[] = [];
  if (counts.real > 0) {
    parts.push(
      pluralize(
        counts.real,
        `${q}past paper listing`,
        `${q}past paper listings`,
      ),
    );
  }
  if (counts.sample > 0) {
    parts.push(
      pluralize(counts.sample, `${q}sample listing`, `${q}sample listings`),
    );
  }
  if (parts.length === 0) {
    return "";
  }
  return parts.join(" and ");
}

function countVisibleCourses(papers: readonly SamplePaper[]): number {
  const keys = new Set<string>();
  for (const paper of papers) {
    if (paper.status === "Real" || paper.status === "Sample") {
      keys.add(`${paper.department}::${paper.courseSlug}`);
    }
  }
  return keys.size;
}

export function buildHomeMetadataDescription(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string {
  const counts = getPaperStatusCounts(papers);
  const phrase = formatListingCountsPhrase(counts);
  if (!phrase) {
    return `${SITE_TAGLINE} No listings are published yet.`;
  }
  return `${SITE_TAGLINE} Browse ${phrase} across the archive.`;
}

export function buildPapersMetadataDescription(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string {
  const counts = getPaperStatusCounts(papers);
  const phrase = formatListingCountsPhrase(counts);
  if (!phrase) {
    return `Browse ${SITE_NAME} past paper listings by department, semester, subject, exam type, and year. No listings recorded yet.`;
  }
  return `Browse ${phrase} by department, semester, subject, exam type, and year on ${SITE_NAME}.`;
}

export function buildSearchMetadataDescription(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string {
  const counts = getPaperStatusCounts(papers);
  if (counts.real > 0 && counts.sample === 0) {
    return `Search ${SITE_NAME} departments, courses, and past paper listings with filters and sorting.`;
  }
  if (counts.sample > 0 && counts.real === 0) {
    return `Search ${SITE_NAME} departments, courses, and sample listings with filters and sorting.`;
  }
  if (counts.real > 0 && counts.sample > 0) {
    return `Search ${SITE_NAME} departments, courses, past paper listings, and sample listings with filters and sorting.`;
  }
  return `Search ${SITE_NAME} departments and courses with filters and sorting.`;
}

export function buildDepartmentMetadataDescription(
  departmentName: string,
  papers: readonly SamplePaper[],
): string {
  const counts = getPaperStatusCounts(papers);
  const phrase = formatListingCountsPhrase(counts);
  if (!phrase) {
    return `${departmentName} past papers on ${SITE_NAME}. No papers recorded yet.`;
  }
  const courses = countVisibleCourses(papers);
  const courseLabel = pluralize(courses, "course", "courses");
  return `Browse ${phrase} across ${courseLabel} for ${departmentName}.`;
}

export function buildCourseMetadataDescription(
  courseHeading: string,
  departmentName: string,
  papers: readonly SamplePaper[],
): string {
  const counts = getPaperStatusCounts(papers);
  const phrase = formatListingCountsPhrase(counts);
  if (!phrase) {
    return `No listings recorded yet for ${courseHeading} (${departmentName}).`;
  }
  const visible = papers.filter(
    (p) => p.status === "Real" || p.status === "Sample",
  );
  const midtermCount = visible.filter((p) => p.examType === "Midterm").length;
  const finalCount = visible.filter((p) => p.examType === "Final").length;
  return `${phrase} for ${courseHeading} (${departmentName}): ${midtermCount} Midterm, ${finalCount} Final.`;
}

export function buildCourseExamMetadataDescription(
  courseHeading: string,
  departmentName: string,
  examType: ExamType,
  papers: readonly SamplePaper[],
): string {
  const counts = getPaperStatusCounts(papers);
  const phrase = formatListingCountsPhrase(counts, examType.toLowerCase());
  if (!phrase) {
    return `No ${examType.toLowerCase()} listings recorded yet for ${courseHeading} (${departmentName}).`;
  }
  return `Browse ${phrase} for ${courseHeading} (${departmentName}).`;
}

export function buildSemesterMetadataDescription(
  departmentName: string,
  semesterLabel: string,
  papers: readonly SamplePaper[],
): string {
  const counts = getPaperStatusCounts(papers);
  const phrase = formatListingCountsPhrase(counts);
  if (!phrase) {
    return `No past papers listed yet for ${departmentName}, ${semesterLabel}. Request a paper on ${SITE_NAME}.`;
  }
  return `Browse ${phrase} for ${departmentName}, ${semesterLabel}.`;
}

export function buildDeptExamMetadataDescription(
  departmentName: string,
  examType: ExamType,
  papers: readonly SamplePaper[],
): string {
  const counts = getPaperStatusCounts(papers);
  const phrase = formatListingCountsPhrase(counts, examType.toLowerCase());
  if (!phrase) {
    return `No ${examType.toLowerCase()} papers listed yet for ${departmentName}.`;
  }
  return `Browse ${phrase} in ${departmentName}.`;
}

export function buildDeptExamYearMetadataDescription(
  departmentName: string,
  examType: ExamType,
  year: number,
  papers: readonly SamplePaper[],
): string {
  const counts = getPaperStatusCounts(papers);
  const phrase = formatListingCountsPhrase(counts, examType.toLowerCase());
  if (!phrase) {
    return `No ${examType.toLowerCase()} ${year} listings recorded yet for ${departmentName}.`;
  }
  return `Browse ${phrase} (${year}) for ${departmentName} on ${SITE_NAME}.`;
}

export function buildHomePageTitle(): string {
  return `${SITE_NAME} | University Past Papers`;
}

export function buildDepartmentPageTitle(departmentName: string): string {
  return `${departmentName} Past Papers | ${SITE_NAME}`;
}

export function buildCoursePageTitle(
  courseHeading: string,
  departmentName: string,
): string {
  return `${courseHeading} Past Papers - ${departmentName} | ${SITE_NAME}`;
}

export function buildCourseExamPageTitle(
  courseHeading: string,
  examType: ExamType,
  departmentName?: string | null,
): string {
  const dept = departmentName?.trim() ?? "";
  return dept
    ? `${courseHeading} ${examType} Past Papers - ${dept} | ${SITE_NAME}`
    : `${courseHeading} ${examType} Past Papers | ${SITE_NAME}`;
}

function getDetailDistinguisher(
  paper: SamplePaper,
  heading: string,
  allPapers?: readonly SamplePaper[],
): string | null {
  if (!allPapers || allPapers.length < 2) return null;
  const visiblePeers = getVisiblePapers(allPapers).filter(
    (candidate) =>
      candidate.id !== paper.id &&
      candidate.department === paper.department &&
      candidate.courseSlug === paper.courseSlug &&
      candidate.examType === paper.examType &&
      candidate.year === paper.year &&
      candidate.status === paper.status,
  );
  if (visiblePeers.length === 0) return null;

  if (paper.courseCode && !heading.includes(paper.courseCode)) {
    const codeUnique = visiblePeers.every(
      (p) => p.courseCode !== paper.courseCode,
    );
    if (codeUnique) return paper.courseCode;
  }
  if (paper.variant && paper.variant.trim()) {
    const variant = paper.variant.trim();
    const variantUnique = visiblePeers.every(
      (p) => (p.variant?.trim() ?? "") !== variant,
    );
    if (variantUnique) return variant;
  }
  if (paper.academicTerm && paper.academicTerm.trim()) {
    const term = paper.academicTerm.trim();
    const termUnique = visiblePeers.every(
      (p) => (p.academicTerm?.trim() ?? "") !== term,
    );
    if (termUnique) return term;
  }
  if (paper.section && paper.section.trim()) {
    const section = paper.section.trim();
    const sectionUnique = visiblePeers.every(
      (p) => (p.section?.trim() ?? "") !== section,
    );
    if (sectionUnique) return section;
  }
  return `ID #${paper.id}`;
}

export function buildDetailMetadataCopy(
  paper: SamplePaper,
  departmentName?: string | null,
  options?: { allPapers?: readonly SamplePaper[] },
): { title: string; description: string } {
  if (isWithdrawnPaper(paper)) {
    return {
      title: `Listing Withdrawn | ${SITE_NAME}`,
      description: `This listing (#${paper.id}) has been withdrawn from the archive and is no longer available.`,
    };
  }
  const heading = formatCourseHeading(paper);
  const deptLabel = departmentName?.trim() || "";
  const fileAvailability = getPaperFileAvailabilityText(paper);
  const distinguisher = getDetailDistinguisher(
    paper,
    heading,
    options?.allPapers,
  );
  const distinguisherSuffix = distinguisher ? ` (${distinguisher})` : "";

  const titleParts = [
    `${heading} ${paper.examType} ${paper.year}${distinguisherSuffix}`,
  ];
  if (deptLabel) {
    titleParts.push(deptLabel);
  }
  if (paper.status === "Real") {
    return {
      title: `${titleParts.join(" - ")} | ${SITE_NAME}`,
      description: `Past paper listing #${paper.id} for ${heading} ${paper.examType} ${paper.year}${distinguisherSuffix}${deptLabel ? ` (${deptLabel})` : ""}. ${fileAvailability}.`,
    };
  }
  titleParts.push("Sample Listing");
  return {
    title: `${titleParts.join(" - ")} | ${SITE_NAME}`,
    description: `Preview sample listing #${paper.id} for ${heading} ${paper.examType} ${paper.year}${distinguisherSuffix}${deptLabel ? ` (${deptLabel})` : ""}. Real paper file is not published yet.`,
  };
}

/** Strips a single trailing " | Purana Parcha" brand suffix for clean social titles. */
export function stripSiteNameSuffix(title: string): string {
  const suffix = ` | ${SITE_NAME}`;
  return title.endsWith(suffix) ? title.slice(0, -suffix.length) : title;
}

/**
 * Builds consistent Open Graph and Twitter metadata pinned to SITE_ORIGIN and
 * the single reusable branded OG image.
 */
export function buildSocialMetadata(input: {
  title: string;
  description: string;
  canonicalUrl: string | null;
  imageAlt?: string;
}): Pick<Metadata, "openGraph" | "twitter"> {
  const socialTitle = stripSiteNameSuffix(input.title);
  const imageAlt = input.imageAlt ?? OG_IMAGE_ALT;
  return {
    openGraph: {
      title: socialTitle,
      description: input.description,
      siteName: SITE_NAME,
      type: "website",
      ...(input.canonicalUrl ? { url: input.canonicalUrl } : {}),
      images: [
        {
          url: OG_IMAGE_URL,
          width: OG_IMAGE_SIZE.width,
          height: OG_IMAGE_SIZE.height,
          alt: imageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description: input.description,
      images: [OG_IMAGE_URL],
    },
  };
}

function getPapersFromConfig(config?: SeoPolicyConfig): readonly SamplePaper[] {
  return config?.papers ?? SAMPLE_PAPERS;
}

/**
 * Normalizes a relative path for canonical URLs:
 * - rejects protocol-relative or external URLs
 * - strips hash fragments
 * - collapses duplicate slashes
 * - strips trailing slash (except root "/")
 */
export function normalizeCanonicalPath(rawPath: string): string {
  const withoutHash = rawPath.split("#")[0] ?? "";
  const [pathnameRaw = "/", queryRaw] = withoutHash.split("?");

  let pathname = pathnameRaw.trim();
  // Reject absolute URLs or protocol-relative strings attempting origin control.
  if (
    pathname.startsWith("//") ||
    /^[a-z][a-z0-9+.-]*:/i.test(pathname)
  ) {
    return "/";
  }

  if (!pathname.startsWith("/")) {
    pathname = `/${pathname}`;
  }
  pathname = pathname.replace(/\/{2,}/g, "/");
  if (pathname.length > 1 && pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1);
  }

  if (!queryRaw) {
    return pathname;
  }
  return `${pathname}?${queryRaw}`;
}

/**
 * Builds an absolute canonical URL pinned strictly to SITE_ORIGIN.
 * Untrusted input can never change the scheme, host, or port, and fragments
 * are always stripped.
 */
export function buildCanonicalUrl(relativePath: string): string {
  const normalized = normalizeCanonicalPath(relativePath);
  const candidate = new URL(normalized, SITE_ORIGIN);
  if (candidate.origin !== SITE_ORIGIN || candidate.protocol !== "https:") {
    return SITE_ORIGIN;
  }
  candidate.hash = "";
  const qs = candidate.searchParams.toString();
  const pathname = candidate.pathname.replace(/\/{2,}/g, "/");
  const cleanPath =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname || "/";
  return qs ? `${SITE_ORIGIN}${cleanPath}?${qs}` : `${SITE_ORIGIN}${cleanPath}`;
}

type QueryAnalysis = {
  hasAnyParam: boolean;
  hasFilterParam: boolean;
  hasSortParam: boolean;
  hasTrackingParam: boolean;
  hasUnknownParam: boolean;
  hasPageParam: boolean;
  normalizedSearchParams: URLSearchParams;
};

function analyzeQueryParams(queryParams?: RawQueryParams | null): QueryAnalysis {
  const entries = getRawQueryEntries(queryParams);
  const normalized = new URLSearchParams();
  let hasFilterParam = false;
  let hasSortParam = false;
  let hasTrackingParam = false;
  let hasUnknownParam = false;
  let hasPageParam = false;

  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim().toLowerCase();
    if (!key) continue;

    if (TRACKING_QUERY_KEYS.has(key)) {
      hasTrackingParam = true;
      continue;
    }

    if (key === "page") {
      hasPageParam = true;
      normalized.append("page", rawValue);
      continue;
    }

    if (key === "sort") {
      hasSortParam = true;
      normalized.append("sort", rawValue);
      continue;
    }

    if (FILTER_QUERY_KEYS.has(key)) {
      hasFilterParam = true;
      normalized.append(key, rawValue);
      continue;
    }

    hasUnknownParam = true;
  }

  return {
    hasAnyParam: entries.length > 0,
    hasFilterParam,
    hasSortParam,
    hasTrackingParam,
    hasUnknownParam,
    hasPageParam,
    normalizedSearchParams: normalized,
  };
}

function resolveCollectionCanonicalPath(
  baseCleanPath: string,
  pathFilters: {
    department?: string | null;
    semester?: string | null;
    subject?: string | null;
    exam?: ExamType | null;
    year?: number | null;
  },
  query: QueryAnalysis,
  papers: readonly SamplePaper[],
): string {
  if (!query.hasAnyParam) {
    return baseCleanPath;
  }

  const parsed = parseResultsRoute(
    pathFilters,
    query.normalizedSearchParams,
    papers,
  );
  const hasFilters =
    query.hasFilterParam || parsed.invalidQueryFilters.length > 0;

  // Compute actual matching count with the exact same pipeline as PapersBrowser
  // so out-of-range page numbers normalize identically in metadata and browser UI.
  const visiblePapers = getVisiblePapers(papers);
  const matchingCount = applyResultsFilterAndSort(
    parsed.state,
    visiblePapers,
    parsed.invalidQueryFilters,
  ).sorted.length;
  const page = normalizePagination(
    matchingCount,
    parsed.state.page,
    PAGE_SIZE,
  ).safePage;

  // Tracking-only, page=1 (or clamped-to-1)-only, unknown-only, or sorting-only
  // without filters or genuine page 2+ canonicalize to the clean collection URL.
  if (!hasFilters && page <= 1) {
    return baseCleanPath;
  }

  // Invalid/conflicting query filters must not canonicalize to an invalid route or
  // claim the unfiltered parent is equivalent when meaningful filters are present.
  if (parsed.invalidQueryFilters.length > 0) {
    const safeParams = new URLSearchParams();
    for (const [k, v] of query.normalizedSearchParams.entries()) {
      if (k === "page") continue;
      if (k === "sort" && !hasFilters) continue;
      safeParams.append(k, v);
    }
    if (page > 1) {
      safeParams.set("page", String(page));
    }
    const qs = safeParams.toString();
    return qs ? `${baseCleanPath}?${qs}` : baseCleanPath;
  }

  // If only pagination (>1) (and optional non-default sort) is present on a clean landing,
  // keep it anchored on baseCleanPath while omitting default sort and page=1.
  if (!hasFilters && page > 1) {
    const params = new URLSearchParams();
    if (query.hasSortParam && parsed.state.sort !== "year") {
      params.set("sort", parsed.state.sort);
    }
    params.set("page", String(page));
    return `${baseCleanPath}?${params.toString()}`;
  }

  // Valid filtered and/or paginated view: use Step 3.2 URL builder for deterministic
  // param ordering, omitting default sort and page=1, excluding tracking params.
  const built = buildResultsUrl(
    {
      department: parsed.state.department,
      semester: parsed.state.semester,
      subject: parsed.state.subject,
      exam: parsed.state.exam,
      year: parsed.state.year,
      teacher: parsed.state.teacher,
      section: parsed.state.section,
      status: parsed.state.status,
      q: parsed.state.q,
      sort: hasFilters || page > 1 ? parsed.state.sort : undefined,
      page,
    },
    papers,
  );

  return normalizeCanonicalPath(built);
}

function resolveExamSegment(input: SeoRouteInput): {
  examType: ExamType | null;
  isAlias: boolean;
} {
  const hasRaw =
    input.rawExamSegment !== undefined && input.rawExamSegment !== null;
  const rawPrimary = hasRaw ? input.rawExamSegment! : input.exam ?? null;
  const examType = validateExamParam(
    rawPrimary !== null ? String(rawPrimary) : null,
  );
  if (!examType) {
    return { examType: null, isAlias: false };
  }

  if (hasRaw) {
    if (input.exam !== undefined && input.exam !== null) {
      const expected = validateExamParam(String(input.exam));
      if (!expected || expected !== examType) {
        return { examType: null, isAlias: false };
      }
    }
    return {
      examType,
      isAlias: input.rawExamSegment !== examType.toLowerCase(),
    };
  }

  if (typeof input.exam === "string") {
    const isExactCanonical =
      input.exam === examType || input.exam === examType.toLowerCase();
    return { examType, isAlias: !isExactCanonical };
  }

  return { examType, isAlias: false };
}

function resolveYearSegment(rawYear: number | string | null | undefined): {
  year: number | null;
  isAlias: boolean;
} {
  if (typeof rawYear === "number") {
    if (!Number.isInteger(rawYear) || rawYear < 1900 || rawYear > 2100) {
      return { year: null, isAlias: false };
    }
    return { year: rawYear, isAlias: false };
  }
  const parsed = validateYearParam(rawYear ?? null);
  if (parsed === null) {
    return { year: null, isAlias: false };
  }
  return { year: parsed, isAlias: rawYear !== String(parsed) };
}

/**
 * Computes canonical path/URL, route validity, alias status, and matching paper
 * counts independently of publication permission.
 */
export function resolveCanonicalRoute(
  input: SeoRouteInput,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): CanonicalResolution {
  const visiblePapers = getVisiblePapers(papers);
  const query = analyzeQueryParams(input.queryParams);

  const finalize = (opts: {
    isRouteValid: boolean;
    isNonCanonicalAlias: boolean;
    canonicalPath: string | null;
    matchingRealCount: number;
    matchingSampleCount: number;
    matchingVisibleCount: number;
  }): CanonicalResolution => {
    const cleanPath =
      opts.canonicalPath !== null
        ? normalizeCanonicalPath(opts.canonicalPath)
        : null;
    return {
      isRouteValid: opts.isRouteValid,
      isNonCanonicalAlias: opts.isNonCanonicalAlias,
      hasQueryParams: query.hasAnyParam,
      canonicalPath: cleanPath,
      canonicalUrl: cleanPath !== null ? buildCanonicalUrl(cleanPath) : null,
      matchingRealCount: opts.matchingRealCount,
      matchingSampleCount: opts.matchingSampleCount,
      matchingVisibleCount: opts.matchingVisibleCount,
    };
  };

  if (input.routeType === "offline" || input.routeType === "not-found") {
    return finalize({
      isRouteValid: input.routeType === "offline",
      isNonCanonicalAlias: false,
      canonicalPath: null,
      matchingRealCount: 0,
      matchingSampleCount: 0,
      matchingVisibleCount: 0,
    });
  }

  if (input.isRouteValid === false) {
    return finalize({
      isRouteValid: false,
      isNonCanonicalAlias: false,
      canonicalPath: null,
      matchingRealCount: 0,
      matchingSampleCount: 0,
      matchingVisibleCount: 0,
    });
  }

  if (input.routeType === "detail") {
    const lookup = input.rawPaperParam
      ? resolvePaperDetail(input.rawPaperParam, papers)
      : { status: "not-found" as const };
    if (lookup.status === "not-found") {
      return finalize({
        isRouteValid: false,
        isNonCanonicalAlias: false,
        canonicalPath: null,
        matchingRealCount: 0,
        matchingSampleCount: 0,
        matchingVisibleCount: 0,
      });
    }
    if (lookup.status === "withdrawn" || isWithdrawnPaper(lookup.paper)) {
      return finalize({
        isRouteValid: true,
        isNonCanonicalAlias: false,
        canonicalPath: null,
        matchingRealCount: 0,
        matchingSampleCount: 0,
        matchingVisibleCount: 0,
      });
    }
    const counts = getPaperStatusCounts([lookup.paper]);
    return finalize({
      isRouteValid: true,
      isNonCanonicalAlias: lookup.status === "redirect",
      canonicalPath: lookup.canonicalPath,
      matchingRealCount: counts.real,
      matchingSampleCount: counts.sample,
      matchingVisibleCount: counts.visible,
    });
  }

  let baseCleanPath: string | null = input.path ?? null;
  let routeValid = true;
  let isNonCanonicalAlias = false;
  let matchingPapers: readonly SamplePaper[] = visiblePapers;
  const pathFilters: {
    department?: string | null;
    semester?: string | null;
    subject?: string | null;
    exam?: ExamType | null;
    year?: number | null;
  } = {};

  if (input.routeType === "home") {
    // Homepage always retains its own canonical "/" and never turns filter-like
    // queries into /papers canonicals because "/" does not render that collection.
    const counts = getPaperStatusCounts(papers);
    return finalize({
      isRouteValid: true,
      isNonCanonicalAlias: false,
      canonicalPath: "/",
      matchingRealCount: counts.real,
      matchingSampleCount: counts.sample,
      matchingVisibleCount: counts.visible,
    });
  } else if (input.routeType === "papers") {
    baseCleanPath = "/papers";
  } else if (input.routeType === "search") {
    baseCleanPath = "/search";
  } else if (input.routeType === "saved") {
    baseCleanPath = "/saved";
  } else if (input.routeType === "info") {
    baseCleanPath = input.path ? normalizeCanonicalPath(input.path) : null;
  } else if (input.routeType === "department") {
    const dept = validateDepartmentParam(input.department);
    if (!dept) {
      routeValid = false;
      baseCleanPath = null;
      matchingPapers = [];
    } else {
      isNonCanonicalAlias = input.department !== dept.slug;
      baseCleanPath = getDepartmentUrl(dept.slug);
      pathFilters.department = dept.slug;
      matchingPapers = visiblePapers.filter((p) => p.department === dept.slug);
    }
  } else if (input.routeType === "course") {
    const relation = validateDeptCourseRelation(
      input.department,
      input.course,
      papers,
    );
    if (!relation) {
      routeValid = false;
      baseCleanPath = null;
      matchingPapers = [];
    } else {
      isNonCanonicalAlias =
        input.department !== relation.department.slug ||
        input.course !== relation.subject.slug;
      baseCleanPath = getDepartmentCourseUrl(
        relation.department.slug,
        relation.subject.slug,
      );
      pathFilters.department = relation.department.slug;
      pathFilters.subject = relation.subject.slug;
      matchingPapers = visiblePapers.filter(
        (p) =>
          p.department === relation.department.slug &&
          p.courseSlug === relation.subject.slug,
      );
    }
  } else if (input.routeType === "course-exam") {
    const relation = validateDeptCourseRelation(
      input.department,
      input.course,
      papers,
    );
    const exam = resolveExamSegment(input);
    if (!relation || !exam.examType) {
      routeValid = false;
      baseCleanPath = null;
      matchingPapers = [];
    } else {
      isNonCanonicalAlias =
        input.department !== relation.department.slug ||
        input.course !== relation.subject.slug ||
        exam.isAlias;
      baseCleanPath = getDepartmentCourseExamUrl(
        relation.department.slug,
        relation.subject.slug,
        exam.examType,
      );
      pathFilters.department = relation.department.slug;
      pathFilters.subject = relation.subject.slug;
      pathFilters.exam = exam.examType;
      matchingPapers = visiblePapers.filter(
        (p) =>
          p.department === relation.department.slug &&
          p.courseSlug === relation.subject.slug &&
          p.examType === exam.examType,
      );
    }
  } else if (input.routeType === "semester") {
    if (input.department !== undefined || input.semester !== undefined) {
      const dept = validateDepartmentParam(input.department);
      const sem = validateSemesterSlugParam(input.semester);
      if (!dept || !sem) {
        routeValid = false;
        baseCleanPath = null;
        matchingPapers = [];
      } else {
        isNonCanonicalAlias =
          input.department !== dept.slug || input.semester !== sem.slug;
        baseCleanPath = getSemesterPath(dept.slug, sem.slug);
        pathFilters.department = dept.slug;
        pathFilters.semester = sem.label;
        matchingPapers = visiblePapers.filter(
          (p) =>
            p.department === dept.slug &&
            formatSemester(p.semester) === sem.label,
        );
      }
    } else {
      matchingPapers = [];
      baseCleanPath = input.path ? normalizeCanonicalPath(input.path) : null;
    }
  } else if (input.routeType === "dept-exam") {
    if (
      input.department !== undefined ||
      input.exam !== undefined ||
      input.rawExamSegment !== undefined
    ) {
      const dept = validateDepartmentParam(input.department);
      const exam = resolveExamSegment(input);
      if (!dept || !exam.examType) {
        routeValid = false;
        baseCleanPath = null;
        matchingPapers = [];
      } else {
        isNonCanonicalAlias = input.department !== dept.slug || exam.isAlias;
        baseCleanPath = getDepartmentExamPath(dept.slug, exam.examType);
        pathFilters.department = dept.slug;
        pathFilters.exam = exam.examType;
        matchingPapers = visiblePapers.filter(
          (p) => p.department === dept.slug && p.examType === exam.examType,
        );
      }
    } else {
      matchingPapers = [];
      baseCleanPath = input.path ? normalizeCanonicalPath(input.path) : null;
    }
  } else if (input.routeType === "dept-exam-year") {
    if (
      input.department !== undefined ||
      input.exam !== undefined ||
      input.rawExamSegment !== undefined ||
      input.year !== undefined
    ) {
      const dept = validateDepartmentParam(input.department);
      const exam = resolveExamSegment(input);
      const year = resolveYearSegment(input.year);
      if (!dept || !exam.examType || year.year === null) {
        routeValid = false;
        baseCleanPath = null;
        matchingPapers = [];
      } else {
        isNonCanonicalAlias =
          input.department !== dept.slug || exam.isAlias || year.isAlias;
        baseCleanPath = getDepartmentExamYearPath(
          dept.slug,
          exam.examType,
          year.year,
        );
        pathFilters.department = dept.slug;
        pathFilters.exam = exam.examType;
        pathFilters.year = year.year;
        matchingPapers = visiblePapers.filter(
          (p) =>
            p.department === dept.slug &&
            p.examType === exam.examType &&
            p.year === year.year,
        );
      }
    } else {
      matchingPapers = [];
      baseCleanPath = input.path ? normalizeCanonicalPath(input.path) : null;
    }
  }

  let canonicalPath: string | null = null;
  if (routeValid && baseCleanPath !== null) {
    if (COLLECTION_CANONICAL_ROUTE_TYPES.has(input.routeType)) {
      canonicalPath = resolveCollectionCanonicalPath(
        baseCleanPath,
        pathFilters,
        query,
        papers,
      );
    } else {
      canonicalPath = baseCleanPath;
    }
  }

  const counts =
    input.routeType === "papers" ||
    input.routeType === "search" ||
    input.routeType === "saved" ||
    input.routeType === "info"
      ? getPaperStatusCounts(papers)
      : getPaperStatusCounts(matchingPapers);

  return finalize({
    isRouteValid: routeValid,
    isNonCanonicalAlias,
    canonicalPath,
    matchingRealCount: counts.real,
    matchingSampleCount: counts.sample,
    matchingVisibleCount: counts.visible,
  });
}

/**
 * Evaluates indexing eligibility, follow directive, canonical URL, and internal reason
 * code for a given route against the publication gate and catalog.
 */
export function getIndexingDecision(
  input: SeoRouteInput,
  config?: SeoPolicyConfig,
): IndexingDecision {
  const papers = getPapersFromConfig(config);
  const enabled = isPublicationEnabled(config);
  const publishedReal = getPublishedRealPapers(papers);
  const resolved = resolveCanonicalRoute(input, papers);

  const buildResult = (opts: {
    indexable: boolean;
    follow: boolean;
    reason: IndexingReason;
    realCount?: number;
    visibleCount?: number;
    canonicalPath?: string | null;
  }): IndexingDecision => {
    const cleanPath =
      opts.canonicalPath !== undefined
        ? opts.canonicalPath
        : resolved.canonicalPath;
    return {
      indexable: opts.indexable,
      follow: opts.follow,
      reason: opts.reason,
      realCount: opts.realCount ?? resolved.matchingRealCount,
      visibleCount: opts.visibleCount ?? resolved.matchingVisibleCount,
      canonicalPath: cleanPath,
      canonicalUrl: cleanPath !== null ? buildCanonicalUrl(cleanPath) : null,
    };
  };

  // Offline and not-found utility routes always preserve their strict directives.
  if (input.routeType === "offline") {
    return buildResult({
      indexable: false,
      follow: false,
      reason: enabled ? "utility-page" : "publication-disabled",
      realCount: 0,
      visibleCount: 0,
      canonicalPath: null,
    });
  }

  if (input.routeType === "not-found" || !resolved.isRouteValid) {
    return buildResult({
      indexable: false,
      follow: true,
      reason:
        input.routeType === "not-found"
          ? enabled
            ? "utility-page"
            : "publication-disabled"
          : enabled
            ? "empty-results"
            : "publication-disabled",
      realCount: 0,
      visibleCount: 0,
      canonicalPath: null,
    });
  }

  // Detail pages: withdrawn ALWAYS preserves noindex, nofollow (even while gate disabled).
  if (input.routeType === "detail") {
    const lookup = input.rawPaperParam
      ? resolvePaperDetail(input.rawPaperParam, papers)
      : { status: "not-found" as const };

    if (lookup.status === "withdrawn" || (lookup.status !== "not-found" && isWithdrawnPaper(lookup.paper))) {
      return buildResult({
        indexable: false,
        follow: false,
        reason: "withdrawn",
        realCount: 0,
        visibleCount: 0,
        canonicalPath: null,
      });
    }

    const isReal = resolved.matchingRealCount > 0;
    // Under Step 4A, detail pages stay noindex even when Real and gate enabled.
    return buildResult({
      indexable: false,
      follow: true,
      reason: !enabled
        ? "publication-disabled"
        : publishedReal.length === 0
          ? "no-real-papers"
          : isReal
            ? "utility-page"
            : "sample-only",
    });
  }

  // Fail-closed gate evaluation. Canonical URL is already resolved independently.
  if (!enabled) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "publication-disabled",
    });
  }

  if (publishedReal.length === 0) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "no-real-papers",
    });
  }

  // Non-canonical route segment aliases (dept, course, course code, exam, casing)
  // must never be indexed even when Real papers exist for the canonical destination.
  if (resolved.isNonCanonicalAlias) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "non-canonical-alias",
    });
  }

  if (!ELIGIBLE_ROUTE_TYPES.has(input.routeType)) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "utility-page",
    });
  }

  if (resolved.hasQueryParams) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "filtered-results",
    });
  }

  if (resolved.matchingRealCount < 1) {
    return buildResult({
      indexable: false,
      follow: true,
      reason:
        resolved.matchingVisibleCount > 0 ? "sample-only" : "empty-results",
      realCount: 0,
    });
  }

  return buildResult({
    indexable: true,
    follow: true,
    reason: "eligible",
  });
}

/** Converts an IndexingDecision into a Next.js Metadata robots object. */
export function getRobotsMetadata(
  decision: IndexingDecision,
): NonNullable<Metadata["robots"]> {
  return {
    index: decision.indexable,
    follow: decision.follow,
  };
}

/**
 * Returns true strictly when a clean, parameter-free route passes the same
 * publication gate and eligibility policy used for robots metadata.
 */
export function isSitemapEligible(
  input: SeoRouteInput,
  config?: SeoPolicyConfig,
): boolean {
  if (!ELIGIBLE_ROUTE_TYPES.has(input.routeType)) {
    return false;
  }
  if (input.path && (input.path.includes("?") || input.path.includes("#"))) {
    return false;
  }
  const decision = getIndexingDecision(input, config);
  return decision.indexable && decision.canonicalUrl !== null;
}

/**
 * Generates sitemap entries strictly from the published Real papers and the
 * shared SEO policy. Returns [] whenever disabled or zero eligible URLs exist.
 * Never includes sample-only, withdrawn, empty, utility, detail, semester,
 * dept-exam, or query-variant URLs. Never invents lastModified dates.
 */
export function getSitemapEntries(
  config?: SeoPolicyConfig,
): MetadataRoute.Sitemap {
  if (!isPublicationEnabled(config)) {
    return [];
  }

  const papers = getPapersFromConfig(config);
  const publishedReal = getPublishedRealPapers(papers);
  if (publishedReal.length === 0) {
    return [];
  }

  const candidates: SeoRouteInput[] = [{ routeType: "home" }];

  const deptSlugs = new Set<string>();
  const courseKeys = new Map<string, { dept: string; course: string }>();
  const courseExamKeys = new Map<
    string,
    { dept: string; course: string; exam: ExamType }
  >();

  for (const paper of publishedReal) {
    deptSlugs.add(paper.department);
    const courseKey = `${paper.department}::${paper.courseSlug}`;
    if (!courseKeys.has(courseKey)) {
      courseKeys.set(courseKey, {
        dept: paper.department,
        course: paper.courseSlug,
      });
    }
    const courseExamKey = `${courseKey}::${paper.examType}`;
    if (!courseExamKeys.has(courseExamKey)) {
      courseExamKeys.set(courseExamKey, {
        dept: paper.department,
        course: paper.courseSlug,
        exam: paper.examType,
      });
    }
  }

  for (const dept of Array.from(deptSlugs).sort()) {
    candidates.push({ routeType: "department", department: dept });
  }
  for (const { dept, course } of Array.from(courseKeys.values()).sort(
    (a, b) => a.dept.localeCompare(b.dept) || a.course.localeCompare(b.course),
  )) {
    candidates.push({ routeType: "course", department: dept, course });
  }
  for (const { dept, course, exam } of Array.from(courseExamKeys.values()).sort(
    (a, b) =>
      a.dept.localeCompare(b.dept) ||
      a.course.localeCompare(b.course) ||
      a.exam.localeCompare(b.exam),
  )) {
    candidates.push({
      routeType: "course-exam",
      department: dept,
      course,
      exam,
    });
  }

  const seenUrls = new Set<string>();
  const entries: MetadataRoute.Sitemap = [];

  for (const candidate of candidates) {
    if (!isSitemapEligible(candidate, config)) {
      continue;
    }
    const decision = getIndexingDecision(candidate, config);
    const url = decision.canonicalUrl;
    if (!url || seenUrls.has(url) || url.includes("?") || url.includes("#")) {
      continue;
    }
    seenUrls.add(url);
    entries.push({ url });
  }

  return entries;
}

export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; path: string }>,
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: buildCanonicalUrl(item.path),
    })),
  };
}

export function buildItemListJsonLd(
  name: string,
  items: Array<{ name: string; path: string }>,
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: items.length,
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      url: buildCanonicalUrl(item.path),
    })),
  };
}

/**
 * Generates robots.txt configuration.
 * Always keeps HTML routes crawlable so search engines can observe noindex tags.
 * Advertises sitemap.xml only when the gate is enabled and eligible entries exist.
 */
export function getRobotsTxtConfig(
  config?: SeoPolicyConfig,
): MetadataRoute.Robots {
  const sitemapEntries = getSitemapEntries(config);
  const base: MetadataRoute.Robots = {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: "/api/",
    },
  };
  if (isPublicationEnabled(config) && sitemapEntries.length > 0) {
    base.sitemap = `${SITE_ORIGIN}/sitemap.xml`;
  }
  return base;
}
