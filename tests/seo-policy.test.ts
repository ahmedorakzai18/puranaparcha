import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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
  buildCourseExamMetadataDescription,
  buildCourseMetadataDescription,
  buildDepartmentMetadataDescription,
  buildDeptExamMetadataDescription,
  buildDeptExamYearMetadataDescription,
  buildDetailMetadataCopy,
  buildHomeMetadataDescription,
  buildPapersMetadataDescription,
  buildSearchMetadataDescription,
  buildSemesterMetadataDescription,
  getIndexingDecision,
  getPaperStatusCounts,
  getPublishedRealPapers,
  getRobotsMetadata,
  getRobotsTxtConfig,
  getSitemapEntries,
  isPublicationEnabled,
  isSitemapEligible,
  normalizeCanonicalPath,
  parsePublicationFlag,
  resolveCanonicalRoute,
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

function makePaginatedFixtures(count: number, overrides: Partial<SamplePaper> = {}): SamplePaper[] {
  return Array.from({ length: count }, (_, idx) =>
    makeFixture({
      id: String(3000 + idx),
      department: overrides.department ?? "software-engineering",
      course: overrides.course ?? "Data Structures",
      courseSlug: overrides.courseSlug ?? "data-structures",
      courseAliases: overrides.courseAliases ?? ["dsa", "ds"],
      semester: overrides.semester ?? "Semester III",
      examType: overrides.examType ?? "Midterm",
      year: overrides.year ?? 2025,
      status: overrides.status ?? "Real",
      addedOrder: idx + 1,
    }),
  );
}

const paginatedLaunchConfig: SeoPolicyConfig = {
  publicIndexingEnabled: "true",
  papers: makePaginatedFixtures(25),
};

const paginatedDisabledConfig: SeoPolicyConfig = {
  publicIndexingEnabled: "false",
  papers: makePaginatedFixtures(25),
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

    // page=2 on a 4-visible-paper fixture is out-of-range -> normalized to page 1 (omitted)
    assert.equal(
      getIndexingDecision(
        { ...base, queryParams: new URLSearchParams("page=2&utm_source=x") },
        launchConfig,
      ).canonicalUrl,
      `${SITE_ORIGIN}/departments/software-engineering`,
    );

    // Genuine page=2 on a 25-record fixture retains own identity, excludes tracking
    assert.equal(
      getIndexingDecision(
        { ...base, queryParams: new URLSearchParams("page=2&utm_source=x") },
        paginatedLaunchConfig,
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
    assert.deepEqual(disabledRobots.rules, {
      userAgent: "*",
      allow: "/",
      disallow: "/api/",
    });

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
    assert.deepEqual(robots.rules, {
      userAgent: "*",
      allow: "/",
      disallow: "/api/",
    });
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

describe("Canonical vs alias indexing (Step 4A.1)", () => {
  const realCodedCourse = makeFixture({
    id: "7001",
    department: "software-engineering",
    course: "Algorithms",
    courseCode: "CS-201",
    courseAliases: ["algo", "algos"],
    examType: "Midterm",
    year: 2025,
    status: "Real",
  });

  const realDsWithAlias = makeFixture({
    id: "7002",
    department: "software-engineering",
    course: "Data Structures",
    courseAliases: ["dsa", "ds"],
    examType: "Midterm",
    year: 2025,
    status: "Real",
  });

  const realAccounting = makeFixture({
    id: "7003",
    department: "accounting-finance",
    course: "Financial Accounting",
    courseAliases: ["fa"],
    examType: "Final",
    year: 2025,
    status: "Real",
  });

  const aliasCatalog: SamplePaper[] = [
    realCodedCourse,
    realDsWithAlias,
    realAccounting,
  ];
  const aliasLaunchConfig: SeoPolicyConfig = {
    publicIndexingEnabled: "true",
    papers: aliasCatalog,
  };

  it("blocks indexing on department aliases, legacy slugs, and casing variants", () => {
    const aliases = [
      { dept: "se", expected: "/departments/software-engineering" },
      { dept: "bsse", expected: "/departments/software-engineering" },
      { dept: "SE", expected: "/departments/software-engineering" },
      { dept: "Software-Engineering", expected: "/departments/software-engineering" },
      { dept: "SOFTWARE-ENGINEERING", expected: "/departments/software-engineering" },
      { dept: "accounting", expected: "/departments/accounting-finance" },
      { dept: "af", expected: "/departments/accounting-finance" },
      { dept: "Accounting-Finance", expected: "/departments/accounting-finance" },
    ];

    for (const tc of aliases) {
      const decision = getIndexingDecision(
        { routeType: "department", department: tc.dept },
        aliasLaunchConfig,
      );
      assert.equal(decision.indexable, false, `Alias dept ${tc.dept} must be noindex`);
      assert.equal(decision.follow, true);
      assert.equal(decision.reason, "non-canonical-alias");
      assert.equal(decision.canonicalPath, tc.expected);
      assert.equal(
        isSitemapEligible({ routeType: "department", department: tc.dept }, aliasLaunchConfig),
        false,
      );
    }

    const clean = getIndexingDecision(
      { routeType: "department", department: "software-engineering" },
      aliasLaunchConfig,
    );
    assert.equal(clean.indexable, true);
    assert.equal(clean.reason, "eligible");
  });

  it("blocks indexing on course aliases, course code aliases, and casing variants", () => {
    const cases = [
      {
        course: "dsa",
        expected: "/departments/software-engineering/courses/data-structures",
      },
      {
        course: "Data-Structures",
        expected: "/departments/software-engineering/courses/data-structures",
      },
      {
        course: "algo",
        expected: "/departments/software-engineering/courses/cs-201-algorithms",
      },
      {
        course: "CS201",
        expected: "/departments/software-engineering/courses/cs-201-algorithms",
      },
      {
        course: "cs-201",
        expected: "/departments/software-engineering/courses/cs-201-algorithms",
      },
      {
        course: "CS-201",
        expected: "/departments/software-engineering/courses/cs-201-algorithms",
      },
      {
        course: "CS-201-algorithms",
        expected: "/departments/software-engineering/courses/cs-201-algorithms",
      },
    ];

    for (const tc of cases) {
      const decision = getIndexingDecision(
        {
          routeType: "course",
          department: "software-engineering",
          course: tc.course,
        },
        aliasLaunchConfig,
      );
      assert.equal(decision.indexable, false, `Alias course ${tc.course} must be noindex`);
      assert.equal(decision.follow, true);
      assert.equal(decision.reason, "non-canonical-alias");
      assert.equal(decision.canonicalPath, tc.expected);
    }

    const cleanCoded = getIndexingDecision(
      {
        routeType: "course",
        department: "software-engineering",
        course: "cs-201-algorithms",
      },
      aliasLaunchConfig,
    );
    assert.equal(cleanCoded.indexable, true);
    assert.equal(cleanCoded.reason, "eligible");
  });

  it("blocks indexing on exam aliases, casing variants, and mixed combinations", () => {
    const cases = [
      {
        label: "mid alias",
        dept: "software-engineering",
        course: "data-structures",
        exam: "mid",
        rawExamSegment: "mid",
        expected: "/departments/software-engineering/courses/data-structures/midterm",
      },
      {
        label: "Midterm uppercase route segment",
        dept: "software-engineering",
        course: "data-structures",
        exam: "Midterm",
        rawExamSegment: "Midterm",
        expected: "/departments/software-engineering/courses/data-structures/midterm",
      },
      {
        label: "MIDTERM uppercase route segment",
        dept: "software-engineering",
        course: "data-structures",
        exam: "Midterm",
        rawExamSegment: "MIDTERM",
        expected: "/departments/software-engineering/courses/data-structures/midterm",
      },
      {
        label: "mixed dept + course + exam aliases",
        dept: "se",
        course: "dsa",
        exam: "Midterm",
        rawExamSegment: "mid",
        expected: "/departments/software-engineering/courses/data-structures/midterm",
      },
      {
        label: "mixed casing + course code alias + exam alias",
        dept: "SE",
        course: "CS201",
        exam: "Midterm",
        rawExamSegment: "Mid",
        expected: "/departments/software-engineering/courses/cs-201-algorithms/midterm",
      },
    ];

    for (const tc of cases) {
      const decision = getIndexingDecision(
        {
          routeType: "course-exam",
          department: tc.dept,
          course: tc.course,
          exam: tc.exam,
          rawExamSegment: tc.rawExamSegment,
        },
        aliasLaunchConfig,
      );
      assert.equal(decision.indexable, false, `${tc.label} must be noindex`);
      assert.equal(decision.reason, "non-canonical-alias");
      assert.equal(decision.canonicalPath, tc.expected);
    }

    // Alias with out-of-range page=2 on 3-record fixture normalizes to page 1 (omitted)
    const aliasWithOutOfRangePage = getIndexingDecision(
      {
        routeType: "course-exam",
        department: "se",
        course: "dsa",
        exam: "Midterm",
        rawExamSegment: "mid",
        queryParams: new URLSearchParams("year=2025&page=2&utm_source=wa"),
      },
      aliasLaunchConfig,
    );
    assert.equal(aliasWithOutOfRangePage.indexable, false);
    assert.equal(aliasWithOutOfRangePage.reason, "non-canonical-alias");
    assert.equal(
      aliasWithOutOfRangePage.canonicalPath,
      "/departments/software-engineering/courses/data-structures/midterm?year=2025",
    );

    // Alias with genuine page=2 on 25-record fixture preserves normalized filter + page=2
    const aliasWithQuery = getIndexingDecision(
      {
        routeType: "course-exam",
        department: "se",
        course: "dsa",
        exam: "Midterm",
        rawExamSegment: "mid",
        queryParams: new URLSearchParams("year=2025&page=2&utm_source=wa"),
      },
      paginatedLaunchConfig,
    );
    assert.equal(aliasWithQuery.indexable, false);
    assert.equal(aliasWithQuery.reason, "non-canonical-alias");
    assert.equal(
      aliasWithQuery.canonicalPath,
      "/departments/software-engineering/courses/data-structures/midterm?year=2025&page=2",
    );

    // Clean lowercase route segment stays eligible
    const clean = getIndexingDecision(
      {
        routeType: "course-exam",
        department: "software-engineering",
        course: "data-structures",
        exam: "Midterm",
        rawExamSegment: "midterm",
      },
      aliasLaunchConfig,
    );
    assert.equal(clean.indexable, true);
    assert.equal(clean.reason, "eligible");
  });
});

describe("Canonical consistency across routes (Step 4A.1)", () => {
  const disabledLaunchConfig: SeoPolicyConfig = {
    publicIndexingEnabled: "false",
    papers: mixedCatalog,
  };

  it("keeps homepage canonical at '/' for filter-like and tracking queries", () => {
    const queries = [
      "year=2025",
      "dept=software-engineering",
      "dept=se&subject=data-structures",
      "q=graphs",
      "page=2",
      "utm_source=whatsapp",
    ];
    for (const qs of queries) {
      const enabled = getIndexingDecision(
        { routeType: "home", queryParams: new URLSearchParams(qs) },
        launchConfig,
      );
      assert.equal(enabled.indexable, false, `/?${qs} must be noindex in launch mode`);
      assert.equal(enabled.canonicalPath, "/", `/?${qs} must keep '/' canonical`);
      assert.equal(enabled.canonicalUrl, `${SITE_ORIGIN}/`);

      const disabled = getIndexingDecision(
        { routeType: "home", queryParams: new URLSearchParams(qs) },
        disabledLaunchConfig,
      );
      assert.equal(disabled.indexable, false);
      assert.equal(disabled.canonicalPath, "/");
    }
  });

  it("handles /papers pagination, page=1, tracking, and filtered canonicals", () => {
    const cases = [
      { qs: "", expected: "/papers" },
      { qs: "page=1", expected: "/papers" },
      { qs: "page=1&utm_source=ig", expected: "/papers" },
      { qs: "page=2", expected: "/papers?page=2" },
      { qs: "page=02", expected: "/papers?page=2" },
      { qs: "page=2&utm_source=wa", expected: "/papers?page=2" },
      { qs: "page=999", expected: "/papers?page=2" },
      { qs: "sort=course", expected: "/papers" },
      { qs: "year=2025", expected: "/papers?year=2025" },
      { qs: "year=2025&page=1&utm_source=wa", expected: "/papers?year=2025" },
      { qs: "year=2025&page=2&utm_source=wa", expected: "/papers?year=2025&page=2" },
      { qs: "exam=quiz", expected: "/papers?exam=quiz" },
    ];
    for (const tc of cases) {
      const before = getIndexingDecision(
        { routeType: "papers", queryParams: new URLSearchParams(tc.qs) },
        paginatedDisabledConfig,
      );
      const after = getIndexingDecision(
        { routeType: "papers", queryParams: new URLSearchParams(tc.qs) },
        paginatedLaunchConfig,
      );
      assert.equal(before.indexable, false);
      assert.equal(after.indexable, false);
      assert.equal(before.canonicalPath, tc.expected, `disabled /papers?${tc.qs}`);
      assert.equal(after.canonicalPath, tc.expected, `enabled /papers?${tc.qs}`);
    }
  });

  it("preserves academic pagination identity both before and after launch", () => {
    const routes: Array<{
      label: string;
      input: Omit<Parameters<typeof getIndexingDecision>[0], "queryParams">;
      base: string;
    }> = [
      {
        label: "department",
        input: { routeType: "department", department: "software-engineering" },
        base: "/departments/software-engineering",
      },
      {
        label: "course",
        input: {
          routeType: "course",
          department: "software-engineering",
          course: "data-structures",
        },
        base: "/departments/software-engineering/courses/data-structures",
      },
      {
        label: "course-exam",
        input: {
          routeType: "course-exam",
          department: "software-engineering",
          course: "data-structures",
          exam: "Midterm",
          rawExamSegment: "midterm",
        },
        base: "/departments/software-engineering/courses/data-structures/midterm",
      },
      {
        label: "semester",
        input: {
          routeType: "semester",
          department: "software-engineering",
          semester: "semester-3",
        },
        base: "/departments/software-engineering/semesters/semester-3",
      },
      {
        label: "dept-exam",
        input: {
          routeType: "dept-exam",
          department: "software-engineering",
          exam: "Midterm",
          rawExamSegment: "midterm",
        },
        base: "/departments/software-engineering/midterm",
      },
      {
        label: "dept-exam-year",
        input: {
          routeType: "dept-exam-year",
          department: "software-engineering",
          exam: "Midterm",
          rawExamSegment: "midterm",
          year: "2025",
        },
        base: "/departments/software-engineering/midterm/2025",
      },
    ];

    for (const r of routes) {
      for (const cfg of [paginatedDisabledConfig, paginatedLaunchConfig]) {
        const page2 = getIndexingDecision(
          { ...r.input, queryParams: new URLSearchParams("page=2&utm_source=x") },
          cfg,
        );
        assert.equal(page2.indexable, false, `${r.label} page=2 must be noindex`);
        assert.equal(
          page2.canonicalPath,
          `${r.base}?page=2`,
          `${r.label} page=2 canonical`,
        );

        const page1 = getIndexingDecision(
          { ...r.input, queryParams: new URLSearchParams("page=1&utm_source=x") },
          cfg,
        );
        assert.equal(page1.indexable, false);
        assert.equal(page1.canonicalPath, r.base, `${r.label} page=1 canonical`);
      }
    }
  });

  it("emits no canonical URL for invalid routes", () => {
    const invalidInputs: Array<Parameters<typeof getIndexingDecision>[0]> = [
      { routeType: "department", department: "no-such-dept" },
      {
        routeType: "course",
        department: "economics",
        course: "data-structures",
      },
      {
        routeType: "course-exam",
        department: "software-engineering",
        course: "data-structures",
        exam: "quiz",
        rawExamSegment: "quiz",
      },
      {
        routeType: "semester",
        department: "software-engineering",
        semester: "semester-99",
      },
      {
        routeType: "dept-exam",
        department: "software-engineering",
        exam: "quiz",
        rawExamSegment: "quiz",
      },
      {
        routeType: "dept-exam-year",
        department: "software-engineering",
        exam: "Midterm",
        rawExamSegment: "midterm",
        year: "1800",
      },
      { routeType: "detail", rawPaperParam: "999999" },
      { routeType: "detail", rawPaperParam: "5005" },
      { routeType: "offline" },
      { routeType: "not-found" },
    ];

    for (const input of invalidInputs) {
      const resolved = resolveCanonicalRoute(input, mixedCatalog);
      assert.equal(resolved.canonicalPath, null, `Expected null canonical for ${input.routeType}`);
      assert.equal(resolved.canonicalUrl, null);
      const decision = getIndexingDecision(input, launchConfig);
      assert.equal(decision.indexable, false);
      assert.equal(decision.canonicalPath, null);
      assert.equal(decision.canonicalUrl, null);
    }
  });
});

describe("Status-aware metadata descriptions and counts (Step 4A.1)", () => {
  const realOnly = [
    makeFixture({ id: "8001", course: "Data Structures", examType: "Midterm", year: 2025, status: "Real" }),
    makeFixture({ id: "8002", course: "Operating Systems", examType: "Final", year: 2025, status: "Real" }),
  ];
  const sampleOnly = [
    makeFixture({ id: "8101", course: "Data Structures", examType: "Midterm", year: 2025, status: "Sample" }),
  ];
  const mixed = [
    makeFixture({ id: "8201", course: "Data Structures", examType: "Midterm", year: 2025, status: "Real" }),
    makeFixture({ id: "8202", course: "Data Structures", examType: "Final", year: 2025, status: "Real" }),
    makeFixture({ id: "8203", course: "Operating Systems", examType: "Midterm", year: 2025, status: "Sample" }),
    makeFixture({ id: "8204", course: "Discrete Structures", examType: "Final", year: 2025, status: "Withdrawn" }),
  ];
  const withdrawnOnly = [
    makeFixture({ id: "8301", course: "Data Structures", examType: "Midterm", year: 2025, status: "Withdrawn" }),
  ];

  it("handles sample-only, real-only, mixed, empty, and withdrawn accurately", () => {
    const mixedCounts = getPaperStatusCounts(mixed);
    assert.deepEqual(mixedCounts, { real: 2, sample: 1, visible: 3, withdrawn: 1 });

    // Real-only: never mentions sample, never advertises PDF/download
    for (const desc of [
      buildHomeMetadataDescription(realOnly),
      buildPapersMetadataDescription(realOnly),
      buildSearchMetadataDescription(realOnly),
      buildDepartmentMetadataDescription("Software Engineering", realOnly),
      buildCourseMetadataDescription("Data Structures", "Software Engineering", realOnly),
      buildCourseExamMetadataDescription("Data Structures", "Software Engineering", "Midterm", realOnly),
      buildSemesterMetadataDescription("Software Engineering", "Semester III", realOnly),
      buildDeptExamMetadataDescription("Software Engineering", "Midterm", realOnly),
      buildDeptExamYearMetadataDescription("Software Engineering", "Midterm", 2025, realOnly),
    ]) {
      assert.equal(/sample/i.test(desc), false, `Real-only must not say sample: ${desc}`);
      assert.equal(/\bpdf\b|download/i.test(desc), false, `Must not advertise PDF/download: ${desc}`);
    }

    // Sample-only: preserves sample label
    const sampleDept = buildDepartmentMetadataDescription("Software Engineering", sampleOnly);
    assert.match(sampleDept, /1 sample listing/);
    assert.match(sampleDept, /1 course/);

    // Mixed: excludes withdrawn, never counts Real as samples
    const mixedDept = buildDepartmentMetadataDescription("Software Engineering", mixed);
    assert.match(mixedDept, /2 past paper listings and 1 sample listing/);
    assert.match(mixedDept, /2 courses/); // Withdrawn course excluded!
    assert.equal(/3 sample/i.test(mixedDept), false);
    assert.equal(/4 /i.test(mixedDept), false);

    const mixedCourse = buildCourseMetadataDescription(
      "Data Structures",
      "Software Engineering",
      mixed,
    );
    assert.match(mixedCourse, /2 past paper listings and 1 sample listing/);
    assert.match(mixedCourse, /2 Midterm, 1 Final/); // Withdrawn Final excluded!

    // Empty and withdrawn-only
    for (const emptyList of [[], withdrawnOnly]) {
      assert.match(buildHomeMetadataDescription(emptyList), /No listings are published yet/i);
      assert.match(
        buildDepartmentMetadataDescription("Economics", emptyList),
        /No papers recorded yet/i,
      );
      assert.match(
        buildCourseExamMetadataDescription("Data Structures", "Economics", "Midterm", emptyList),
        /No midterm listings recorded yet/i,
      );
      assert.match(
        buildDeptExamYearMetadataDescription("Economics", "Final", 2024, emptyList),
        /No final 2024 listings recorded yet/i,
      );
    }
  });

  it("generates accurate detail metadata copy without labeling Real as Sample", () => {
    const realCopy = buildDetailMetadataCopy(realOnly[0], "Software Engineering");
    assert.equal(/sample|placeholder|\bpdf\b|download/i.test(realCopy.title), false);
    assert.equal(/sample|placeholder|\bpdf\b|download/i.test(realCopy.description), false);
    assert.match(realCopy.description, /Past paper listing #8001/);

    const sampleCopy = buildDetailMetadataCopy(sampleOnly[0], "Software Engineering");
    assert.match(sampleCopy.title, /- Sample Listing \| Purana Parcha$/);
    assert.match(sampleCopy.description, /Preview sample listing #8101/i);
    assert.match(sampleCopy.description, /not published yet/i);
    assert.equal(/\bpdf\b|download/i.test(sampleCopy.description), false);

    const withdrawnCopy = buildDetailMetadataCopy(withdrawnOnly[0], "Software Engineering");
    assert.match(withdrawnCopy.title, /Listing Withdrawn/i);
    assert.match(withdrawnCopy.description, /#8301/);

    // Detail pages (Real and Sample) remain noindex even in launch mode
    assert.equal(
      getIndexingDecision({ routeType: "detail", rawPaperParam: "8001" }, {
        publicIndexingEnabled: "true",
        papers: realOnly,
      }).indexable,
      false,
    );
    assert.equal(
      getIndexingDecision({ routeType: "detail", rawPaperParam: "8101" }, {
        publicIndexingEnabled: "true",
        papers: sampleOnly,
      }).indexable,
      false,
    );
  });

  it("wires route metadata generators to raw params and unconditional searchParams", () => {
    const repoRoot = process.cwd();
    const routeChecks: Array<{ file: string; mustContain: string[]; mustNotContain: string[] }> = [
      {
        file: "src/app/papers/page.tsx",
        mustContain: ["generateMetadata", "await searchParams", "buildPapersMetadataDescription"],
        mustNotContain: ["export const metadata"],
      },
      {
        file: "src/app/departments/[dept]/page.tsx",
        mustContain: ["department: dept", "await searchParams", "buildDepartmentMetadataDescription"],
        mustNotContain: ["isPublicationEnabled(config) ? await searchParams", "department: department.slug"],
      },
      {
        file: "src/app/departments/[dept]/courses/[course]/page.tsx",
        mustContain: ["department: dept", "course,", "await searchParams", "buildCourseMetadataDescription"],
        mustNotContain: ["isPublicationEnabled(config) ? await searchParams", "course: found.summary.courseSlug"],
      },
      {
        file: "src/app/departments/[dept]/courses/[course]/[exam]/page.tsx",
        mustContain: [
          "department: dept",
          "course,",
          "rawExamSegment: exam",
          "await searchParams",
          "buildCourseExamMetadataDescription",
        ],
        mustNotContain: ["isPublicationEnabled(config) ? await searchParams", "course: found.summary.courseSlug"],
      },
      {
        file: "src/app/departments/[dept]/semesters/[sem]/page.tsx",
        mustContain: ["department: dept", "semester: sem", "await searchParams", "buildSemesterMetadataDescription"],
        mustNotContain: [],
      },
      {
        file: "src/app/departments/[dept]/[exam]/page.tsx",
        mustContain: ["department: dept", "rawExamSegment: exam", "await searchParams", "buildDeptExamMetadataDescription"],
        mustNotContain: [],
      },
      {
        file: "src/app/departments/[dept]/[exam]/[year]/page.tsx",
        mustContain: [
          "department: dept",
          "rawExamSegment: exam",
          "year,",
          "await searchParams",
          "buildDeptExamYearMetadataDescription",
        ],
        mustNotContain: [],
      },
    ];

    for (const check of routeChecks) {
      const fullContent = fs.readFileSync(path.join(repoRoot, check.file), "utf8");
      const metaStart = fullContent.indexOf("export async function generateMetadata");
      const metaEnd = fullContent.indexOf("export default", metaStart === -1 ? 0 : metaStart);
      const content =
        metaStart !== -1 && metaEnd !== -1
          ? fullContent.slice(metaStart, metaEnd)
          : fullContent;
      for (const snippet of check.mustContain) {
        assert.equal(
          content.includes(snippet),
          true,
          `${check.file} generateMetadata must contain: ${snippet}`,
        );
      }
      for (const forbidden of check.mustNotContain) {
        assert.equal(
          content.includes(forbidden),
          false,
          `${check.file} generateMetadata must not contain: ${forbidden}`,
        );
      }
    }
  });
});
