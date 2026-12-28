import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SAMPLE_PAPERS,
  SITE_NAME,
  buildCourseSlug,
  formatAvailabilitySummary,
  formatShortCountLabel,
  getPaperFileAvailabilityText,
  getPaperStatusCounts,
  getRelatedPapers,
  normalizeCourseCode,
  slugify,
  type SamplePaper,
} from "../src/lib/catalog";
import {
  applyResultsFilterAndSort,
  buildNormalizedPageUrl,
  buildResultsUrl,
  normalizePagination,
  normalizeQueryParams,
  parseResultsRoute,
} from "../src/lib/paper-routes";
import {
  OG_IMAGE_URL,
  SITE_ORIGIN,
  buildBreadcrumbJsonLd,
  buildCourseExamPageTitle,
  buildCoursePageTitle,
  buildDepartmentPageTitle,
  buildDetailMetadataCopy,
  buildHomePageTitle,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsTxtConfig,
  getSitemapEntries,
  serializeJsonLd,
  type SeoPolicyConfig,
} from "../src/lib/seo-policy";

function makePaper(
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
    title: overrides.title ?? `${course} ${examType} ${year}`,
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
    attachment: overrides.attachment,
    fileStatus: overrides.fileStatus ?? "No file attached yet",
    sourceStatus: overrides.sourceStatus ?? "Fixture source",
    solutionsStatus: overrides.solutionsStatus ?? "No solutions",
    updatedStatus: overrides.updatedStatus ?? "2026-12-28",
  };
}

function makeBatch(count: number, yearFn: (i: number) => number): SamplePaper[] {
  return Array.from({ length: count }, (_, i) =>
    makePaper({
      id: String(4000 + i),
      year: yearFn(i),
      status: "Sample",
      addedOrder: i + 1,
    }),
  );
}

describe("Phase 1A: Pagination canonical & browser consistency", () => {
  const twelve = SAMPLE_PAPERS;
  const twentyFive = makeBatch(25, (i) => (i < 5 ? 2024 : 2025));

  it("clamps out-of-range page=999 identically for 12 and 25 records", () => {
    // 12 records -> page=999 clamps to page 1 (omitted)
    const d12 = getIndexingDecision(
      { routeType: "papers", queryParams: new URLSearchParams("page=999") },
      { publicIndexingEnabled: "false", papers: twelve },
    );
    assert.equal(d12.canonicalPath, "/papers");

    const parsed12 = parseResultsRoute({}, new URLSearchParams("page=999"), twelve);
    const count12 = applyResultsFilterAndSort(parsed12.state, twelve).sorted.length;
    assert.equal(normalizePagination(count12, parsed12.state.page, 20).safePage, 1);
    assert.equal(
      buildNormalizedPageUrl("/papers", new URLSearchParams("page=999"), 1),
      "/papers",
    );

    // 25 records -> page=999 clamps to page 2
    const d25 = getIndexingDecision(
      { routeType: "papers", queryParams: new URLSearchParams("page=999") },
      { publicIndexingEnabled: "false", papers: twentyFive },
    );
    assert.equal(d25.canonicalPath, "/papers?page=2");

    const parsed25 = parseResultsRoute({}, new URLSearchParams("page=999"), twentyFive);
    const count25 = applyResultsFilterAndSort(parsed25.state, twentyFive).sorted.length;
    const pag25 = normalizePagination(count25, parsed25.state.page, 20);
    assert.equal(pag25.totalPages, 2);
    assert.equal(pag25.safePage, 2);
    assert.equal(
      buildNormalizedPageUrl("/papers", new URLSearchParams("page=999"), pag25.safePage),
      "/papers?page=2",
    );
    // Already canonical -> null (no redirect loop)
    assert.equal(
      buildNormalizedPageUrl("/papers", new URLSearchParams("page=2"), 2),
      null,
    );
  });

  it("normalizes to page 1 when a filter reduces 25 records to 5", () => {
    const decision = getIndexingDecision(
      {
        routeType: "papers",
        queryParams: new URLSearchParams("year=2024&page=999&utm_source=wa"),
      },
      { publicIndexingEnabled: "false", papers: twentyFive },
    );
    assert.equal(decision.canonicalPath, "/papers?year=2024");

    const parsed = parseResultsRoute(
      {},
      new URLSearchParams("year=2024&page=999"),
      twentyFive,
    );
    const filteredCount = applyResultsFilterAndSort(parsed.state, twentyFive).sorted.length;
    assert.equal(filteredCount, 5);
    assert.equal(normalizePagination(filteredCount, parsed.state.page, 20).safePage, 1);
  });

  it("preserves meaningful sort on genuine page 2 and handles empty/invalid safely", () => {
    const sortedPage2 = getIndexingDecision(
      {
        routeType: "papers",
        queryParams: new URLSearchParams("sort=course&page=2&utm_source=ig"),
      },
      { publicIndexingEnabled: "false", papers: twentyFive },
    );
    assert.equal(sortedPage2.canonicalPath, "/papers?sort=course&page=2");

    const emptyDecision = getIndexingDecision(
      { routeType: "papers", queryParams: new URLSearchParams("page=5") },
      { publicIndexingEnabled: "false", papers: [] },
    );
    assert.equal(emptyDecision.canonicalPath, "/papers");

    const invalidPage = normalizePagination(25, -1, 20);
    assert.equal(invalidPage.safePage, 1);
    const zeroItems = normalizePagination(0, 5, 20);
    assert.equal(zeroItems.totalPages, 1);
    assert.equal(zeroItems.safePage, 1);
  });

  it("keeps browser filter/pagination consistent with canonicals across listing routes", () => {
    const deptDecision = getIndexingDecision(
      {
        routeType: "department",
        department: "software-engineering",
        queryParams: new URLSearchParams("page=999"),
      },
      { publicIndexingEnabled: "false", papers: twentyFive },
    );
    assert.equal(deptDecision.canonicalPath, "/departments/software-engineering?page=2");

    const searchPage = getIndexingDecision(
      {
        routeType: "papers",
        queryParams: new URLSearchParams("q=Data&page=999"),
      },
      { publicIndexingEnabled: "false", papers: twentyFive },
    );
    assert.equal(searchPage.canonicalPath, "/papers?q=Data&page=2");
  });
});

describe("Phase 1B: Query key normalization", () => {
  it("normalizes recognized keys while preserving exact values", () => {
    const normalized = normalizeQueryParams(
      new URLSearchParams("YEAR=2024&Q=Data%20Structures&TEACHER=Dr.%20Ali&CustomKey=KeepMe"),
    );
    assert.equal(normalized.get("year"), "2024");
    assert.equal(normalized.get("q"), "Data Structures");
    assert.equal(normalized.get("teacher"), "Dr. Ali");
    assert.equal(normalized.get("CustomKey"), "KeepMe");
  });

  it("matches browser parsing and canonical URL for uppercase keys", () => {
    const parsed = parseResultsRoute(
      {},
      new URLSearchParams("YEAR=2024"),
      SAMPLE_PAPERS,
    );
    assert.equal(parsed.invalidQueryFilters.length, 0);
    assert.equal(parsed.state.year, 2024);
    assert.equal(
      applyResultsFilterAndSort(parsed.state, SAMPLE_PAPERS).sorted.length,
      2,
    );

    const decision = getIndexingDecision(
      { routeType: "papers", queryParams: new URLSearchParams("YEAR=2024") },
      { publicIndexingEnabled: "false", papers: SAMPLE_PAPERS },
    );
    assert.equal(decision.canonicalPath, "/papers?year=2024");
  });

  it("accepts equivalent mixed-case duplicates and rejects conflicts", () => {
    // Equivalent duplicates
    const eqYear = parseResultsRoute(
      {},
      new URLSearchParams("year=2024&YEAR=2024"),
      SAMPLE_PAPERS,
    );
    assert.equal(eqYear.invalidQueryFilters.length, 0);
    assert.equal(eqYear.state.year, 2024);

    const eqExam = parseResultsRoute(
      {},
      new URLSearchParams("exam=mid&EXAM=midterm"),
      SAMPLE_PAPERS,
    );
    assert.equal(eqExam.invalidQueryFilters.length, 0);
    assert.equal(eqExam.state.exam, "Midterm");

    // Contradictory duplicates
    const badYear = parseResultsRoute(
      {},
      new URLSearchParams("year=2024&YEAR=2025"),
      SAMPLE_PAPERS,
    );
    assert.equal(badYear.state.year, null);
    assert.equal(badYear.invalidQueryFilters[0]?.reason, "conflict");
    assert.equal(
      applyResultsFilterAndSort(badYear.state, SAMPLE_PAPERS, badYear.invalidQueryFilters).sorted.length,
      0,
    );

    const badExam = parseResultsRoute(
      {},
      new URLSearchParams("exam=midterm&EXAM=final"),
      SAMPLE_PAPERS,
    );
    assert.equal(badExam.state.exam, null);
    assert.equal(badExam.invalidQueryFilters[0]?.reason, "conflict");

    // Legacy alias conflict across casing
    const aliasConflict = parseResultsRoute(
      {},
      new URLSearchParams("subject=ds&COURSE=os"),
      SAMPLE_PAPERS,
    );
    assert.equal(aliasConflict.invalidQueryFilters[0]?.key, "subject");
    assert.equal(aliasConflict.invalidQueryFilters[0]?.reason, "conflict");
  });

  it("keeps path precedence over uppercase conflicting query keys", () => {
    const parsed = parseResultsRoute(
      { department: "software-engineering", exam: "Midterm" },
      new URLSearchParams("DEPT=computer-science&EXAM=final"),
      SAMPLE_PAPERS,
    );
    assert.equal(parsed.invalidQueryFilters.length, 0);
    assert.equal(parsed.state.department, "software-engineering");
    assert.equal(parsed.state.exam, "Midterm");
  });

  it("round-trips normalized keys via buildResultsUrl", () => {
    const built = buildResultsUrl(
      { year: 2024, exam: "Midterm", q: "Graphs" },
      SAMPLE_PAPERS,
    );
    const [, qs = ""] = built.split("?");
    const reparsed = parseResultsRoute({}, new URLSearchParams(qs), SAMPLE_PAPERS);
    assert.equal(reparsed.state.year, 2024);
    assert.equal(reparsed.state.exam, "Midterm");
    assert.equal(reparsed.state.q, "Graphs");
  });
});

describe("Phase 1C: Status-aware visible content helpers", () => {
  it("formats singular, plural, sample-only, real-only, mixed, and empty accurately", () => {
    const twelveSamples = makeBatch(12, () => 2025);
    const twelveReal = twelveSamples.map((p) => ({ ...p, status: "Real" as const }));
    const mixed = [
      ...twelveSamples.slice(0, 8).map((p) => ({ ...p, status: "Real" as const })),
      ...twelveSamples.slice(8, 12),
      makePaper({ id: "9999", status: "Withdrawn" }),
    ];

    assert.equal(formatAvailabilitySummary(twelveSamples), "12 sample listings");
    assert.equal(formatAvailabilitySummary([twelveSamples[0]]), "1 sample listing");
    assert.equal(formatAvailabilitySummary(twelveReal), "12 past papers");
    assert.equal(formatAvailabilitySummary([twelveReal[0]]), "1 past paper");
    assert.equal(
      formatAvailabilitySummary(mixed),
      "8 past papers and 4 sample listings",
    );
    assert.equal(
      formatAvailabilitySummary([makePaper({ id: "1", status: "Real" }), makePaper({ id: "2", status: "Sample" })]),
      "1 past paper and 1 sample listing",
    );
    assert.equal(formatAvailabilitySummary([]), "No papers available yet");
    assert.equal(
      formatAvailabilitySummary([makePaper({ id: "w", status: "Withdrawn" })]),
      "No papers available yet",
    );

    assert.deepEqual(getPaperStatusCounts(mixed), {
      real: 8,
      sample: 4,
      visible: 12,
      withdrawn: 1,
    });
    assert.equal(formatShortCountLabel(mixed), "8 papers, 4 sample");
    assert.equal(formatShortCountLabel(twelveSamples), "12 sample");
    assert.equal(formatShortCountLabel(twelveReal), "12 papers");
    assert.equal(formatShortCountLabel([]), "0 papers");
  });

  it("never implies downloadable from Real status alone", () => {
    const realNoFile = makePaper({
      id: "9101",
      status: "Real",
      attachment: { state: "none", reference: null },
      fileStatus: "No file attached yet",
    });
    const availability = getPaperFileAvailabilityText(realNoFile);
    assert.equal(/download|pdf/i.test(availability), false);
    assert.equal(/sample/i.test(availability), false);
    assert.equal(availability, "No file attached yet");

    const realMissingAttachment = makePaper({
      id: "9103",
      status: "Real",
      fileStatus: "No file attached yet",
    });
    assert.equal(getPaperFileAvailabilityText(realMissingAttachment), "File unavailable");

    const withdrawn = makePaper({ id: "9102", status: "Withdrawn" });
    assert.match(getPaperFileAvailabilityText(withdrawn), /withdrawn/i);
  });
});

describe("Phase 2 & 6: Titles, descriptions, and OG/Twitter metadata", () => {
  it("builds consistent titles without duplicate branding", () => {
    const titles = [
      buildHomePageTitle(),
      buildDepartmentPageTitle("Software Engineering"),
      buildCoursePageTitle("Data Structures", "Software Engineering"),
      buildCourseExamPageTitle("Data Structures", "Midterm"),
    ];
    assert.equal(titles[0], `${SITE_NAME} | IMSciences Past Papers`);
    assert.equal(titles[1], `Software Engineering Past Papers | ${SITE_NAME}`);
    assert.equal(
      titles[2],
      `Data Structures Past Papers - Software Engineering | ${SITE_NAME}`,
    );
    assert.equal(titles[3], `Data Structures Midterm Past Papers | ${SITE_NAME}`);

    for (const t of titles) {
      const occurrences = t.split(SITE_NAME).length - 1;
      assert.equal(occurrences, 1, `Duplicate brand in title: ${t}`);
    }
  });

  it("distinguishes Real vs Sample detail titles and social metadata", () => {
    const real = makePaper({
      id: "9201",
      course: "Data Structures",
      examType: "Midterm",
      year: 2025,
      status: "Real",
    });
    const sample = makePaper({
      id: "9202",
      course: "Data Structures",
      examType: "Midterm",
      year: 2025,
      status: "Sample",
    });

    const realCopy = buildDetailMetadataCopy(real, "Software Engineering");
    assert.equal(
      realCopy.title,
      `Data Structures Midterm 2025 - Software Engineering | ${SITE_NAME}`,
    );
    assert.equal(/sample/i.test(realCopy.title), false);
    assert.equal(/sample/i.test(realCopy.description), false);

    const sampleCopy = buildDetailMetadataCopy(sample, "Software Engineering");
    assert.equal(
      sampleCopy.title,
      `Data Structures Midterm 2025 - Software Engineering - Sample Listing | ${SITE_NAME}`,
    );
    assert.match(sampleCopy.description, /preview sample/i);
    assert.match(sampleCopy.description, /not published/i);

    const social = buildSocialMetadata({
      title: sampleCopy.title,
      description: sampleCopy.description,
      canonicalUrl: `${SITE_ORIGIN}/papers/9202-data-structures-midterm-2025`,
    });
    assert.equal(
      social.openGraph?.title,
      "Data Structures Midterm 2025 - Software Engineering - Sample Listing",
    );
    assert.equal(social.openGraph?.siteName, SITE_NAME);
    assert.equal(
      social.openGraph?.url,
      `${SITE_ORIGIN}/papers/9202-data-structures-midterm-2025`,
    );
    assert.deepEqual(social.twitter?.images, [OG_IMAGE_URL]);
    assert.equal(OG_IMAGE_URL.startsWith(`${SITE_ORIGIN}/`), true);
  });
});

describe("Phase 4: BreadcrumbList JSON-LD & escaping", () => {
  it("emits sequential schema.org positions pinned to SITE_ORIGIN and escapes HTML chars", () => {
    const ld = buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Departments", path: "/papers" },
      { name: "Accounting & Finance", path: "/departments/accounting-finance" },
      { name: "<script>Test</script>", path: "/departments/accounting-finance/midterm" },
    ]);
    assert.equal(ld["@context"], "https://schema.org");
    assert.equal(ld["@type"], "BreadcrumbList");

    const elements = ld.itemListElement as Array<{
      position: number;
      name: string;
      item: string;
    }>;
    assert.deepEqual(
      elements.map((e) => e.position),
      [1, 2, 3, 4],
    );
    assert.equal(elements[0].item, `${SITE_ORIGIN}/`);
    assert.equal(
      elements[2].item,
      `${SITE_ORIGIN}/departments/accounting-finance`,
    );

    const serialized = serializeJsonLd(ld);
    assert.equal(serialized.includes("<script>"), false);
    assert.equal(serialized.includes("\\u003cscript\\u003e"), true);
    assert.equal(serialized.includes("\\u0026"), true);
  });
});

describe("Phase 5: Deterministic related papers ranking", () => {
  const current = makePaper({
    id: "100",
    department: "software-engineering",
    course: "Data Structures",
    courseCode: "SE-201",
    semester: "Semester III",
    examType: "Midterm",
    year: 2025,
    status: "Sample",
  });

  const pool: SamplePaper[] = [
    current,
    // Withdrawn must be excluded
    makePaper({
      id: "101",
      department: "software-engineering",
      course: "Data Structures",
      courseCode: "SE-201",
      semester: "Semester III",
      examType: "Midterm",
      year: 2024,
      status: "Withdrawn",
    }),
    // Tier 4: same dept + semester, different subject
    makePaper({
      id: "104",
      department: "software-engineering",
      course: "Operating Systems",
      semester: "Semester III",
      examType: "Midterm",
      year: 2025,
      status: "Sample",
    }),
    // Tier 3: same subject, other dept (Real preferred)
    makePaper({
      id: "103",
      department: "computer-science",
      course: "Data Structures",
      courseCode: "SE-201",
      semester: "Semester III",
      examType: "Midterm",
      year: 2025,
      status: "Real",
    }),
    // Tier 2: same dept + subject, diff exam
    makePaper({
      id: "102",
      department: "software-engineering",
      course: "Data Structures",
      courseCode: "SE-201",
      semester: "Semester III",
      examType: "Final",
      year: 2025,
      status: "Sample",
    }),
    // Tier 1: same dept + subject + exam, diff year (Real preferred)
    makePaper({
      id: "105",
      department: "software-engineering",
      course: "Data Structures",
      courseCode: "SE-201",
      semester: "Semester III",
      examType: "Midterm",
      year: 2023,
      status: "Real",
    }),
    // Unrelated paper (diff dept + subject)
    makePaper({
      id: "199",
      department: "economics",
      course: "Microeconomics",
      semester: "Semester I",
      examType: "Final",
      year: 2025,
      status: "Real",
    }),
  ];

  it("ranks tiers 1 -> 2 -> 3 -> 4, excludes current/withdrawn, marks broader, caps at 4", () => {
    const related = getRelatedPapers(current, pool, 4);
    assert.deepEqual(
      related.map((r) => r.paper.id),
      ["105", "102", "103", "104"],
    );
    assert.equal(related[0].reason, "same-subject-exam");
    assert.equal(related[1].reason, "same-subject");
    assert.equal(related[2].reason, "other-department");
    assert.equal(related[3].reason, "same-semester");
    assert.equal(related[3].isBroader, true);
    assert.equal(related[0].isBroader, false);
  });

  it("returns empty when only current or unrelated papers exist", () => {
    const unrelatedOnly = [
      current,
      makePaper({
        id: "999",
        department: "economics",
        course: "Microeconomics",
        semester: "Semester I",
      }),
    ];
    assert.deepEqual(getRelatedPapers(current, unrelatedOnly, 4), []);
  });
});

describe("Phase 8: Publication gate preservation", () => {
  it("keeps production catalog completely fail-closed", () => {
    const prodCfg: SeoPolicyConfig = {
      publicIndexingEnabled: "false",
      papers: SAMPLE_PAPERS,
    };
    assert.equal(getIndexingDecision({ routeType: "home" }, prodCfg).indexable, false);
    assert.deepEqual(getSitemapEntries(prodCfg), []);
    assert.equal(getRobotsTxtConfig(prodCfg).sitemap, undefined);
  });
});
