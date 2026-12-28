import type { Metadata, MetadataRoute } from "next";
import {
  LIVE_URL,
  SAMPLE_PAPERS,
  getVisiblePapers,
  isWithdrawnPaper,
  resolvePaperDetail,
  type ExamType,
  type SamplePaper,
} from "./catalog";
import {
  buildResultsUrl,
  getDepartmentCourseExamUrl,
  getDepartmentCourseUrl,
  getDepartmentUrl,
  parseResultsRoute,
  validateDepartmentParam,
  validateDeptCourseRelation,
  validateExamParam,
  type RawQueryParams,
} from "./paper-routes";

/**
 * Single authoritative production origin for canonical URLs, sitemap, and robots.txt.
 * Never derived from request headers, window.location, or untrusted query params.
 */
export const SITE_ORIGIN = new URL(LIVE_URL).origin;

/** Server-only environment variable name controlling owner publication permission. */
export const PUBLIC_INDEXING_ENV_VAR = "PUBLIC_INDEXING_ENABLED";

export type IndexingReason =
  | "publication-disabled"
  | "no-real-papers"
  | "sample-only"
  | "withdrawn"
  | "empty-results"
  | "filtered-results"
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
  department?: string | null;
  course?: string | null;
  exam?: ExamType | string | null;
  semester?: string | null;
  year?: number | null;
  rawPaperParam?: string | null;
  queryParams?: RawQueryParams | null;
  /** Explicit route validity override when caller already validated route params. */
  isRouteValid?: boolean;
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

function toQueryEntries(queryParams?: RawQueryParams | null): Array<[string, string]> {
  if (!queryParams) {
    return [];
  }
  if (
    typeof (queryParams as URLSearchParams).entries === "function" &&
    !(queryParams instanceof Array)
  ) {
    return Array.from((queryParams as URLSearchParams).entries());
  }
  if (
    typeof (queryParams as { getAll(name: string): string[] }).getAll === "function" &&
    !(queryParams instanceof Array)
  ) {
    return [];
  }
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(
    queryParams as Record<string, string | string[] | undefined>,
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
  const entries = toQueryEntries(queryParams);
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
      normalized.append(key, rawValue);
      continue;
    }

    if (key === "sort") {
      hasSortParam = true;
      normalized.append(key, rawValue);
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
    subject?: string | null;
    exam?: ExamType | null;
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
  const page = parsed.state.page;

  // Tracking-only, page=1-only, unknown-only, or sorting-only without filters/pagination
  // may canonicalize to the clean collection equivalent.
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
      q: parsed.state.q,
      sort: hasFilters ? parsed.state.sort : undefined,
      page,
    },
    papers,
  );

  // If only pagination (>1) is present on a clean landing, keep it anchored on baseCleanPath.
  if (!hasFilters && page > 1) {
    return `${baseCleanPath}?page=${page}`;
  }

  return normalizeCanonicalPath(built);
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
  const visiblePapers = getVisiblePapers(papers);
  const query = analyzeQueryParams(input.queryParams);

  const buildResult = (opts: {
    indexable: boolean;
    follow: boolean;
    reason: IndexingReason;
    realCount: number;
    visibleCount: number;
    canonicalPath: string | null;
  }): IndexingDecision => {
    const cleanPath =
      opts.canonicalPath !== null
        ? normalizeCanonicalPath(opts.canonicalPath)
        : null;
    return {
      indexable: opts.indexable,
      follow: opts.follow,
      reason: opts.reason,
      realCount: opts.realCount,
      visibleCount: opts.visibleCount,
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

  if (input.routeType === "not-found" || input.isRouteValid === false) {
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

    if (lookup.status === "not-found") {
      return buildResult({
        indexable: false,
        follow: true,
        reason: "empty-results",
        realCount: 0,
        visibleCount: 0,
        canonicalPath: null,
      });
    }

    if (lookup.status === "withdrawn" || isWithdrawnPaper(lookup.paper)) {
      return buildResult({
        indexable: false,
        follow: false,
        reason: "withdrawn",
        realCount: 0,
        visibleCount: 0,
        canonicalPath: null,
      });
    }

    const isReal = lookup.paper.status === "Real";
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
      realCount: isReal ? 1 : 0,
      visibleCount: 1,
      canonicalPath: lookup.canonicalPath,
    });
  }

  // Resolve route identity and canonical path for non-detail routes.
  let baseCleanPath: string | null = input.path ?? null;
  let routeValid = true;
  let matchingRealCount = publishedReal.length;
  let matchingVisibleCount = visiblePapers.length;
  const pathFilters: {
    department?: string | null;
    subject?: string | null;
    exam?: ExamType | null;
  } = {};

  if (input.routeType === "home") {
    baseCleanPath = "/";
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
      matchingRealCount = 0;
      matchingVisibleCount = 0;
    } else {
      baseCleanPath = getDepartmentUrl(dept.slug);
      pathFilters.department = dept.slug;
      matchingRealCount = publishedReal.filter(
        (p) => p.department === dept.slug,
      ).length;
      matchingVisibleCount = visiblePapers.filter(
        (p) => p.department === dept.slug,
      ).length;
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
      matchingRealCount = 0;
      matchingVisibleCount = 0;
    } else {
      baseCleanPath = getDepartmentCourseUrl(
        relation.department.slug,
        relation.subject.slug,
      );
      pathFilters.department = relation.department.slug;
      pathFilters.subject = relation.subject.slug;
      matchingRealCount = publishedReal.filter(
        (p) =>
          p.department === relation.department.slug &&
          p.courseSlug === relation.subject.slug,
      ).length;
      matchingVisibleCount = visiblePapers.filter(
        (p) =>
          p.department === relation.department.slug &&
          p.courseSlug === relation.subject.slug,
      ).length;
    }
  } else if (input.routeType === "course-exam") {
    const relation = validateDeptCourseRelation(
      input.department,
      input.course,
      papers,
    );
    const examType = validateExamParam(input.exam ?? null);
    if (!relation || !examType) {
      routeValid = false;
      baseCleanPath = null;
      matchingRealCount = 0;
      matchingVisibleCount = 0;
    } else {
      baseCleanPath = getDepartmentCourseExamUrl(
        relation.department.slug,
        relation.subject.slug,
        examType,
      );
      pathFilters.department = relation.department.slug;
      pathFilters.subject = relation.subject.slug;
      pathFilters.exam = examType;
      matchingRealCount = publishedReal.filter(
        (p) =>
          p.department === relation.department.slug &&
          p.courseSlug === relation.subject.slug &&
          p.examType === examType,
      ).length;
      matchingVisibleCount = visiblePapers.filter(
        (p) =>
          p.department === relation.department.slug &&
          p.courseSlug === relation.subject.slug &&
          p.examType === examType,
      ).length;
    }
  } else {
    // Non-indexable archive views: semester, dept-exam, dept-exam-year
    matchingRealCount = 0;
    matchingVisibleCount = 0;
    baseCleanPath = input.path ? normalizeCanonicalPath(input.path) : null;
  }

  // Compute canonical path safely (never canonicalize to an invalid route).
  let canonicalPath: string | null = null;
  if (routeValid && baseCleanPath !== null) {
    if (ELIGIBLE_ROUTE_TYPES.has(input.routeType)) {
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

  // Fail-closed gate evaluation.
  if (!enabled) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "publication-disabled",
      realCount: matchingRealCount,
      visibleCount: matchingVisibleCount,
      canonicalPath,
    });
  }

  if (publishedReal.length === 0) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "no-real-papers",
      realCount: 0,
      visibleCount: matchingVisibleCount,
      canonicalPath,
    });
  }

  if (!routeValid) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "empty-results",
      realCount: 0,
      visibleCount: 0,
      canonicalPath: null,
    });
  }

  if (!ELIGIBLE_ROUTE_TYPES.has(input.routeType)) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "utility-page",
      realCount: matchingRealCount,
      visibleCount: matchingVisibleCount,
      canonicalPath,
    });
  }

  if (query.hasAnyParam) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: "filtered-results",
      realCount: matchingRealCount,
      visibleCount: matchingVisibleCount,
      canonicalPath,
    });
  }

  if (matchingRealCount < 1) {
    return buildResult({
      indexable: false,
      follow: true,
      reason: matchingVisibleCount > 0 ? "sample-only" : "empty-results",
      realCount: 0,
      visibleCount: matchingVisibleCount,
      canonicalPath,
    });
  }

  return buildResult({
    indexable: true,
    follow: true,
    reason: "eligible",
    realCount: matchingRealCount,
    visibleCount: matchingVisibleCount,
    canonicalPath,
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
    },
  };
  if (isPublicationEnabled(config) && sitemapEntries.length > 0) {
    base.sitemap = `${SITE_ORIGIN}/sitemap.xml`;
  }
  return base;
}
