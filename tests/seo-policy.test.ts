import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SAMPLE_PAPERS,
  buildCourseSlug,
  normalizeCourseCode,
  slugify,
  type SamplePaper,
} from "../src/lib/catalog";
import {
  SITE_ORIGIN,
  buildCanonicalUrl,
  getIndexingDecision,
  getPublishedRealPapers,
  getRobotsMetadata,
  getRobotsTxtConfig,
  getSitemapEntries,
  isPublicationEnabled,
  isSitemapEligible,
  normalizeCanonicalPath,
  parsePublicationFlag,
  type SeoPolicyConfig,
} from "../src/lib/seo-policy";

function makeFixture(
  overrides: Partial<SamplePaper> & { id: string },
): SamplePaper {
  const course = overrides.course ?? "Data Structures";
  const courseCode = overrides.courseCode ?? null;
  const examType = overrides.examType ?? "Midterm";
  const year = overrides.year ?? 2025;
  return {
    id: overrides.id,
    legacyId: overrides.legacyId ?? `legacy-${overrides.id}`,
    slug: overrides.slug ?? slugify(`${course}-${examType}-${year}`),
    institute: overrides.institute ?? "IMSciences Peshawar",
    title: overrides.title ?? `${course} ${examType}`,
    department: overrides.department ?? "software-engineering",
    courseCode,
    normalizedCourseCode: normalizeCourseCode(courseCode),
    course,
    courseSlug: overrides.courseSlug ?? buildCourseSlug(course, courseCode),
    courseAliases: overrides.courseAliases ?? [],
    semester:
      overrides.semester === undefined ? "Semester III" : overrides.semester,
    year,
    academicTerm: overrides.academicTerm ?? null,
    examType,
    teacher: overrides.teacher ?? null,
    section: overrides.section ?? null,
    status: overrides.status ?? "Sample",
    provenance: overrides.provenance ?? {
      source: "Isolated test fixture",
      recordedDate: "2026-12-28",
      verification: "Fixture only",
    },
    addedOrder: overrides.addedOrder ?? Number(overrides.id),
    topics: overrides.topics ?? [],
    fileStatus: "No file attached yet",
    sourceStatus: "Fixture source",
    solutionsStatus: "No solutions",
    updatedStatus: "2026-12-28",
  };
}

const realSeDsMidterm = makeFixture({
  id: "5001",
  department: "software-engineering",
  course: "Data Structures",
  examType: "Midterm",
  year: 2025,
  status: "Real",
});

const sampleSeDsFinal = makeFixture({
  id: "5002",
  department: "software-engineering",
  course: "Data Structures",
  examType: "Final",
  year: 2025,
  status: "Sample",
});

const sampleCsDsMidterm = makeFixture({
  id: "5003",
  department: "computer-science",
  course: "Data Structures",
  examType: "Midterm",
  year: 2025,
  status: "Sample",
});

const sampleSeOsMidterm = makeFixture({
  id: "5004",
  department: "software-engineering",
  course: "Operating Systems",
  examType: "Midterm",
  year: 2025,
  status: "Sample",
});

const withdrawnSeOsFinal = makeFixture({
  id: "5005",
  department: "software-engineering",
  course: "Operating Systems",
  examType: "Final",
  year: 2025,
  status: "Withdrawn",
});

const mixedCatalog: SamplePaper[] = [
  realSeDsMidterm,
  sampleSeDsFinal,
  sampleCsDsMidterm,
  sampleSeOsMidterm,
  withdrawnSeOsFinal,
];

const fiveSamplesOnly: SamplePaper[] = [
  makeFixture({ id: "6001", course: "Data Structures", status: "Sample" }),
  makeFixture({ id: "6002", course: "Operating Systems", status: "Sample" }),
  makeFixture({ id: "6003", course: "Discrete Structures", status: "Sample" }),
  makeFixture({ id: "6004", course: "Digital Logic Design", status: "Sample" }),
  makeFixture({ id: "6005", course: "Multivariable Calculus", status: "Sample" }),
];

const launchConfig: SeoPolicyConfig = {
  publicIndexingEnabled: "true",
  papers: mixedCatalog,
};

describe("SEO publication gate", () => {
  it("accepts only the exact string 'true' for owner permission", () => {
    const disabledValues: unknown[] = [
      undefined,
      null,
      "",
      "false",
      "FALSE",
      "TRUE",
      "True",
      " true",
      "true ",
      " true ",
      "1",
      "yes",
      "on",
      "enabled",
    ];
    for (const raw of disabledValues) {
      assert.equal(parsePublicationFlag(raw), false, `Expected ${String(raw)} to disable`);
      assert.equal(
        isPublicationEnabled({ publicIndexingEnabled: raw as string | null | undefined }),
        false,
      );
    }
    assert.equal(parsePublicationFlag("true"), true);
    assert.equal(isPublicationEnabled({ publicIndexingEnabled: "true" }), true);
  });

  it("requires both owner permission and at least one Real paper", () => {
    // true + zero Real = disabled
    const noReal = getIndexingDecision(
      { routeType: "home" },
      { publicIndexingEnabled: "true", papers: [] },
    );
    assert.equal(noReal.indexable, false);
    assert.equal(noReal.reason, "no-real-papers");

    // 5 Samples + 0 Real = disabled (Sample cannot enable)
    const samplesOnly = getIndexingDecision(
      { routeType: "home" },
      { publicIndexingEnabled: "true", papers: fiveSamplesOnly },
    );
    assert.equal(samplesOnly.indexable, false);
    assert.equal(samplesOnly.reason, "no-real-papers");
    assert.equal(getPublishedRealPapers(fiveSamplesOnly).length, 0);

    // All withdrawn = disabled
    const allWithdrawn = getIndexingDecision(
      { routeType: "home" },
      { publicIndexingEnabled: "true", papers: [withdrawnSeOsFinal] },
    );
    assert.equal(allWithdrawn.indexable, false);
    assert.equal(allWithdrawn.reason, "no-real-papers");

    // false + Real = disabled
    const gateOffWithReal = getIndexingDecision(
      { routeType: "department", department: "software-engineering" },
      { publicIndexingEnabled: "false", papers: mixedCatalog },
    );
    assert.equal(gateOffWithReal.indexable, false);
    assert.equal(gateOffWithReal.reason, "publication-disabled");

    // true + Real = selective eligibility
    const homeEligible = getIndexingDecision({ routeType: "home" }, launchConfig);
    assert.equal(homeEligible.indexable, true);
    assert.equal(homeEligible.reason, "eligible");
  });

  it("keeps the production catalog disabled with zero Real papers", () => {
    assert.equal(SAMPLE_PAPERS.length, 12);
    assert.equal(getPublishedRealPapers(SAMPLE_PAPERS).length, 0);
    assert.equal(
      getSitemapEntries({ publicIndexingEnabled: "false", papers: SAMPLE_PAPERS }).length,
      0,
    );
    assert.equal(
      getSitemapEntries({ publicIndexingEnabled: "true", papers: SAMPLE_PAPERS }).length,
      0,
    );
  });
});

describe("SEO indexing matrix", () => {
  it("evaluates eligible vs ineligible route types independently in launch mode", () => {
    const cases: Array<{
      label: string;
      input: Parameters<typeof getIndexingDecision>[0];
      expectedIndex: boolean;
      expectedFollow: boolean;
      expectedReason: string;
    }> = [
      {
        label: "home with Real",
        input: { routeType: "home" },
        expectedIndex: true,
        expectedFollow: true,
        expectedReason: "eligible",
      },
      {
        label: "dept with Real",
        input: { routeType: "department", department: "software-engineering" },
        expectedIndex: true,
        expectedFollow: true,
        expectedReason: "eligible",
      },
      {
        label: "sample-only dept",
        input: { routeType: "department", department: "computer-science" },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "sample-only",
      },
      {
        label: "empty dept",
        input: { routeType: "department", department: "economics" },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "empty-results",
      },
      {
        label: "course with Real",
        input: {
          routeType: "course",
          department: "software-engineering",
          course: "data-structures",
        },
        expectedIndex: true,
        expectedFollow: true,
        expectedReason: "eligible",
      },
      {
        label: "sample-only course in Real dept",
        input: {
          routeType: "course",
          department: "software-engineering",
          course: "operating-systems",
        },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "sample-only",
      },
      {
        label: "same subject in other dept stays noindex",
        input: {
          routeType: "course",
          department: "computer-science",
          course: "data-structures",
        },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "sample-only",
      },
      {
        label: "exact course-exam with Real",
        input: {
          routeType: "course-exam",
          department: "software-engineering",
          course: "data-structures",
          exam: "Midterm",
        },
        expectedIndex: true,
        expectedFollow: true,
        expectedReason: "eligible",
      },
      {
        label: "Real Midterm does not enable sample-only Final",
        input: {
          routeType: "course-exam",
          department: "software-engineering",
          course: "data-structures",
          exam: "Final",
        },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "sample-only",
      },
      {
        label: "Real detail stays noindex under 4A",
        input: { routeType: "detail", rawPaperParam: "5001" },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "utility-page",
      },
      {
        label: "sample detail stays noindex",
        input: { routeType: "detail", rawPaperParam: "5002" },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "sample-only",
      },
      {
        label: "withdrawn detail stays noindex nofollow",
        input: { routeType: "detail", rawPaperParam: "5005" },
        expectedIndex: false,
        expectedFollow: false,
        expectedReason: "withdrawn",
      },
      {
        label: "/papers stays noindex",
        input: { routeType: "papers" },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "utility-page",
      },
      {
        label: "/search stays noindex",
        input: { routeType: "search" },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "utility-page",
      },
      {
        label: "/saved stays noindex",
        input: { routeType: "saved" },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "utility-page",
      },
      {
        label: "/offline stays noindex nofollow",
        input: { routeType: "offline" },
        expectedIndex: false,
        expectedFollow: false,
        expectedReason: "utility-page",
      },
      {
        label: "info page stays noindex",
        input: { routeType: "info", path: "/about" },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "utility-page",
      },
      {
        label: "semester route stays noindex",
        input: {
          routeType: "semester",
          path: "/departments/software-engineering/semesters/semester-3",
        },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "utility-page",
      },
      {
        label: "dept-exam route stays noindex",
        input: {
          routeType: "dept-exam",
          path: "/departments/software-engineering/midterm",
        },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "utility-page",
      },
      {
        label: "dept-exam-year route stays noindex",
        input: {
          routeType: "dept-exam-year",
          path: "/departments/software-engineering/midterm/2025",
        },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "utility-page",
      },
      {
        label: "invalid route stays noindex",
        input: { routeType: "department", department: "unknown-dept" },
        expectedIndex: false,
        expectedFollow: true,
        expectedReason: "empty-results",
      },
    ];

    for (const tc of cases) {
      const decision = getIndexingDecision(tc.input, launchConfig);
      assert.equal(decision.indexable, tc.expectedIndex, `indexable mismatch for ${tc.label}`);
      assert.equal(decision.follow, tc.expectedFollow, `follow mismatch for ${tc.label}`);
      assert.equal(decision.reason, tc.expectedReason, `reason mismatch for ${tc.label}`);
      assert.deepEqual(getRobotsMetadata(decision), {
        index: tc.expectedIndex,
        follow: tc.expectedFollow,
      });
    }
  });

  it("preserves noindex, nofollow on withdrawn detail even when gate is disabled", () => {
    const decision = getIndexingDecision(
      { routeType: "detail", rawPaperParam: "5005" },
      { publicIndexingEnabled: "false", papers: mixedCatalog },
    );
    assert.equal(decision.indexable, false);
    assert.equal(decision.follow, false);
    assert.equal(decision.reason, "withdrawn");
    assert.equal(decision.canonicalUrl, null);
  });
});

describe("Query variants and canonical URLs", () => {
  it("marks filtered, sorted, paginated, tracking, and invalid query variants noindex", () => {
    const queries = [
      "year=2025",
      "teacher=Dr.%20Ali",
      "semester=semester-3",
      "sort=course",
      "page=2",
      "page=1",
      "utm_source=whatsapp",
      "exam=quiz",
      "year=2024&year=2025",
    ];
    for (const qs of queries) {
      const decision = getIndexingDecision(
        {
          routeType: "course-exam",
          department: "software-engineering",
          course: "data-structures",
          exam: "Midterm",
          queryParams: new URLSearchParams(qs),
        },
        launchConfig,
      );
      assert.equal(decision.indexable, false, `Expected noindex for ?${qs}`);
      assert.equal(decision.reason, "filtered-results", `Expected filtered-results for ?${qs}`);
    }
  });

  it("handles canonical rules for tracking, sorting, filters, and pagination", () => {
    const base = {
      routeType: "department" as const,
      department: "software-engineering",
    };

    // Tracking & default variants canonicalize to clean equivalent
    assert.equal(
      getIndexingDecision(
        { ...base, queryParams: new URLSearchParams("utm_source=wa&fbclid=abc") },
        launchConfig,
      ).canonicalUrl,
      `${SITE_ORIGIN}/departments/software-engineering`,
    );

    // Sorting-only variant canonicalizes to clean equivalent
    assert.equal(
      getIndexingDecision(
        { ...base, queryParams: new URLSearchParams("sort=course") },
        launchConfig,
      ).canonicalUrl,
      `${SITE_ORIGIN}/departments/software-engineering`,
    );

    // page=1 omitted
    assert.equal(
      getIndexingDecision(
        { ...base, queryParams: new URLSearchParams("page=1&utm_source=x") },
        launchConfig,
      ).canonicalUrl,
      `${SITE_ORIGIN}/departments/software-engineering`,
    );

    // page=2 retains own identity, excludes tracking
    assert.equal(
      getIndexingDecision(
        { ...base, queryParams: new URLSearchParams("page=2&utm_source=x") },
        launchConfig,
      ).canonicalUrl,
      `${SITE_ORIGIN}/departments/software-engineering?page=2`,
    );

    // Materially filtered collection MUST NOT declare unfiltered parent equivalent
    assert.equal(
      getIndexingDecision(
        {
          routeType: "course-exam",
          department: "software-engineering",
          course: "data-structures",
          exam: "Midterm",
          queryParams: new URLSearchParams("year=2025&utm_source=ig&page=1"),
        },
        launchConfig,
      ).canonicalUrl,
      `${SITE_ORIGIN}/departments/software-engineering/courses/data-structures/midterm?year=2025`,
    );

    // Clean vs filtered separation: clean request stays indexable after filtered request
    const filtered = getIndexingDecision(
      { ...base, queryParams: new URLSearchParams("year=2025") },
      launchConfig,
    );
    const clean = getIndexingDecision(base, launchConfig);
    assert.equal(filtered.indexable, false);
    assert.equal(clean.indexable, true);
  });

  it("pins canonicals strictly to SITE_ORIGIN and rejects origin/fragment injection", () => {
    assert.equal(SITE_ORIGIN, "https://puranaparcha.vercel.app");
    assert.equal(buildCanonicalUrl("/"), `${SITE_ORIGIN}/`);
    assert.equal(
      buildCanonicalUrl("/departments//software-engineering/#top"),
      `${SITE_ORIGIN}/departments/software-engineering`,
    );
    assert.equal(
      buildCanonicalUrl("https://evil.example/fake"),
      `${SITE_ORIGIN}/`,
    );
    assert.equal(
      buildCanonicalUrl("//evil.example/fake"),
      `${SITE_ORIGIN}/`,
    );
    assert.equal(normalizeCanonicalPath("javascript:alert(1)"), "/");

    const injected = getIndexingDecision(
      {
        routeType: "home",
        queryParams: new URLSearchParams("host=evil.com&canonical=https://evil.com/x&origin=http://localhost:3000"),
      },
      launchConfig,
    );
    assert.equal(injected.indexable, false);
    assert.equal(injected.canonicalUrl, `${SITE_ORIGIN}/`);
  });
});

describe("Sitemap and robots.txt policy", () => {
  it("returns empty sitemap and hides sitemap line when disabled or sample-only", () => {
    const disabledCfg: SeoPolicyConfig = {
      publicIndexingEnabled: "false",
      papers: mixedCatalog,
    };
    assert.deepEqual(getSitemapEntries(disabledCfg), []);
    const disabledRobots = getRobotsTxtConfig(disabledCfg);
    assert.equal(disabledRobots.sitemap, undefined);
    assert.deepEqual(disabledRobots.rules, { userAgent: "*", allow: "/" });

    const sampleOnlyCfg: SeoPolicyConfig = {
      publicIndexingEnabled: "true",
      papers: fiveSamplesOnly,
    };
    assert.deepEqual(getSitemapEntries(sampleOnlyCfg), []);
    assert.equal(getRobotsTxtConfig(sampleOnlyCfg).sitemap, undefined);
  });

  it("includes only clean, unique, policy-eligible Real URLs with no invented lastModified", () => {
    const entries = getSitemapEntries(launchConfig);
    const urls = entries.map((e) => e.url);

    assert.deepEqual(urls, [
      `${SITE_ORIGIN}/`,
      `${SITE_ORIGIN}/departments/software-engineering`,
      `${SITE_ORIGIN}/departments/software-engineering/courses/data-structures`,
      `${SITE_ORIGIN}/departments/software-engineering/courses/data-structures/midterm`,
    ]);

    // No duplicates, no query/fragment, no lastModified invented, trusted origin
    assert.equal(new Set(urls).size, urls.length);
    for (const entry of entries) {
      assert.equal(entry.url.startsWith(SITE_ORIGIN), true);
      assert.equal(entry.url.includes("?"), false);
      assert.equal(entry.url.includes("#"), false);
      assert.equal(entry.lastModified, undefined);
    }

    // Policy consistency check
    assert.equal(isSitemapEligible({ routeType: "home" }, launchConfig), true);
    assert.equal(
      isSitemapEligible(
        { routeType: "department", department: "software-engineering" },
        launchConfig,
      ),
      true,
    );
    assert.equal(
      isSitemapEligible(
        { routeType: "course", department: "computer-science", course: "data-structures" },
        launchConfig,
      ),
      false,
    );
    assert.equal(
      isSitemapEligible(
        {
          routeType: "course-exam",
          department: "software-engineering",
          course: "data-structures",
          exam: "Final",
        },
        launchConfig,
      ),
      false,
    );
    assert.equal(
      isSitemapEligible({ routeType: "detail", rawPaperParam: "5001" }, launchConfig),
      false,
    );
    assert.equal(isSitemapEligible({ routeType: "papers" }, launchConfig), false);
    assert.equal(isSitemapEligible({ routeType: "search" }, launchConfig), false);
    assert.equal(
      isSitemapEligible({ routeType: "info", path: "/about" }, launchConfig),
      false,
    );

    const robots = getRobotsTxtConfig(launchConfig);
    assert.equal(robots.sitemap, `${SITE_ORIGIN}/sitemap.xml`);
    assert.deepEqual(robots.rules, { userAgent: "*", allow: "/" });
  });

  it("removes eligibility and sitemap entries when last Real paper is withdrawn or gate turns off", () => {
    const withdrawnAll: SeoPolicyConfig = {
      publicIndexingEnabled: "true",
      papers: mixedCatalog.map((p) =>
        p.status === "Real" ? { ...p, status: "Withdrawn" as const } : p,
      ),
    };
    assert.deepEqual(getSitemapEntries(withdrawnAll), []);
    assert.equal(getRobotsTxtConfig(withdrawnAll).sitemap, undefined);
    assert.equal(
      getIndexingDecision({ routeType: "home" }, withdrawnAll).indexable,
      false,
    );

    const turnedOff: SeoPolicyConfig = {
      publicIndexingEnabled: "false",
      papers: mixedCatalog,
    };
    assert.deepEqual(getSitemapEntries(turnedOff), []);
    assert.equal(getRobotsTxtConfig(turnedOff).sitemap, undefined);
    assert.equal(
      getIndexingDecision(
        { routeType: "department", department: "software-engineering" },
        turnedOff,
      ).indexable,
      false,
    );
  });
});
