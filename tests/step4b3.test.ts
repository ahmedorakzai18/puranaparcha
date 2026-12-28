import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEPARTMENTS,
  LIVE_URL,
  SAMPLE_PAPERS,
  buildCourseSlug,
  getAttachmentState,
  getPaperFileAvailabilityText,
  getPaperStatusCounts,
  hasAttachedFile,
  isValidFileReference,
  normalizeCourseCode,
  slugify,
  type SamplePaper,
} from "../src/lib/catalog";
import {
  analyzeZeroResults,
  applyResultsFilterAndSort,
  buildPatchedResultsUrl,
  parseResultsRoute,
} from "../src/lib/paper-routes";
import {
  buildSearchHref,
  parseSearchFilters,
  runSearch,
} from "../src/lib/search";
import {
  SITE_ORIGIN,
  getIndexingDecision,
  getRobotsTxtConfig,
  getSitemapEntries,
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
    attachment:
      "attachment" in overrides
        ? overrides.attachment
        : { state: "none", reference: null },
    fileStatus: overrides.fileStatus ?? "No file attached yet",
    sourceStatus: overrides.sourceStatus ?? "Fixture source",
    solutionsStatus: overrides.solutionsStatus ?? "No solutions",
    updatedStatus: overrides.updatedStatus ?? "2026-12-28",
  };
}

function resolveHrefResultsCount(
  href: string,
  papers: readonly SamplePaper[],
): number {
  const parsedUrl = new URL(href, SITE_ORIGIN);
  const semMatch = parsedUrl.pathname.match(
    /^\/departments\/([^/]+)\/semesters\/([^/]+)$/,
  );
  const courseExamMatch = parsedUrl.pathname.match(
    /^\/departments\/([^/]+)\/courses\/([^/]+)\/([^/]+)$/,
  );
  const courseMatch = parsedUrl.pathname.match(
    /^\/departments\/([^/]+)\/courses\/([^/]+)$/,
  );
  const deptExamYearMatch = parsedUrl.pathname.match(
    /^\/departments\/([^/]+)\/([^/]+)\/(\d{4})$/,
  );
  const deptExamMatch = parsedUrl.pathname.match(
    /^\/departments\/([^/]+)\/([^/]+)$/,
  );
  const deptMatch = parsedUrl.pathname.match(/^\/departments\/([^/]+)$/);

  let pathFilters: {
    department?: string;
    semester?: string;
    subject?: string;
    exam?: "Midterm" | "Final";
    year?: number;
  } = {};

  if (semMatch) {
    pathFilters = { department: semMatch[1], semester: semMatch[2] };
  } else if (courseExamMatch) {
    pathFilters = {
      department: courseExamMatch[1],
      subject: courseExamMatch[2],
      exam: courseExamMatch[3] === "midterm" ? "Midterm" : "Final",
    };
  } else if (courseMatch) {
    pathFilters = { department: courseMatch[1], subject: courseMatch[2] };
  } else if (deptExamYearMatch) {
    pathFilters = {
      department: deptExamYearMatch[1],
      exam: deptExamYearMatch[2] === "midterm" ? "Midterm" : "Final",
      year: Number(deptExamYearMatch[3]),
    };
  } else if (deptExamMatch) {
    pathFilters = {
      department: deptExamMatch[1],
      exam: deptExamMatch[2] === "midterm" ? "Midterm" : "Final",
    };
  } else if (deptMatch) {
    pathFilters = { department: deptMatch[1] };
  }

  const destParsed = parseResultsRoute(
    pathFilters,
    parsedUrl.searchParams,
    papers,
  );
  return applyResultsFilterAndSort(
    destParsed.state,
    papers,
    destParsed.invalidQueryFilters,
  ).sorted.length;
}

describe("Step 4B.3 P1: Semester navigation preserves compatible filters", () => {
  it("preserves year=2024 on Semester I -> Semester III with matching count (2, not 12)", () => {
    const parsed = parseResultsRoute(
      { department: "software-engineering", semester: "semester-1" },
      new URLSearchParams("year=2024"),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );

    assert.equal(analysis.semesterAlternatives.length, 1);
    const alt = analysis.semesterAlternatives[0];
    assert.equal(alt.semester, "Semester III");
    assert.equal(alt.counts.visible, 2);
    assert.equal(alt.counts.sample, 2);
    assert.equal(alt.summary, "2 sample listings");
    assert.equal(
      alt.href,
      "/departments/software-engineering/semesters/semester-3?year=2024",
    );
    assert.match(alt.href, /year=2024/);
    assert.equal(
      resolveHrefResultsCount(alt.href, SAMPLE_PAPERS),
      alt.counts.visible,
    );
    assert.match(
      analysis.message,
      /Semester III has 2 sample listings matching your selected filters\./,
    );
    assert.equal(/12 sample listings/.test(analysis.message), false);
  });

  it("omits semester suggestions when zero papers match active year/status filters", () => {
    const year2023 = parseResultsRoute(
      { department: "software-engineering", semester: "semester-1" },
      new URLSearchParams("year=2023"),
      SAMPLE_PAPERS,
    );
    const year2023Analysis = analyzeZeroResults(
      year2023.state,
      SAMPLE_PAPERS,
      year2023.invalidQueryFilters,
    );
    assert.equal(year2023Analysis.semesterAlternatives.length, 0);
    assert.equal(/Semester III/.test(year2023Analysis.message), false);

    const statusReal = parseResultsRoute(
      { department: "software-engineering", semester: "semester-1" },
      new URLSearchParams("status=Real"),
      SAMPLE_PAPERS,
    );
    const statusRealAnalysis = analyzeZeroResults(
      statusReal.state,
      SAMPLE_PAPERS,
      statusReal.invalidQueryFilters,
    );
    assert.equal(statusRealAnalysis.semesterAlternatives.length, 0);
    assert.equal(/Semester III/.test(statusRealAnalysis.message), false);
  });

  it("preserves query q on semester alternative link with filtered count", () => {
    const parsed = parseResultsRoute(
      { department: "software-engineering", semester: "semester-1" },
      new URLSearchParams("q=operating"),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.equal(analysis.semesterAlternatives.length, 1);
    const alt = analysis.semesterAlternatives[0];
    assert.equal(alt.counts.visible, 2);
    assert.match(alt.href, /q=operating/);
    assert.equal(
      resolveHrefResultsCount(alt.href, SAMPLE_PAPERS),
      alt.counts.visible,
    );
  });

  it("preserves year, teacher, section, query, and status simultaneously in isolated fixture", () => {
    const fixture: SamplePaper[] = [
      makePaper({
        id: "9101",
        semester: "Semester III",
        year: 2024,
        teacher: "Dr. Ali",
        section: "A",
        status: "Real",
        topics: ["trees"],
      }),
      makePaper({
        id: "9102",
        semester: "Semester III",
        year: 2024,
        teacher: "Dr. Sara",
        section: "A",
        status: "Real",
        topics: ["trees"],
      }),
      makePaper({
        id: "9103",
        semester: "Semester III",
        year: 2025,
        teacher: "Dr. Ali",
        section: "A",
        status: "Real",
        topics: ["trees"],
      }),
      makePaper({
        id: "9104",
        semester: "Semester III",
        year: 2024,
        teacher: "Dr. Ali",
        section: "B",
        status: "Real",
        topics: ["trees"],
      }),
      makePaper({
        id: "9105",
        semester: "Semester III",
        year: 2024,
        teacher: "Dr. Ali",
        section: "A",
        status: "Sample",
        topics: ["trees"],
      }),
      makePaper({
        id: "9106",
        semester: "Semester III",
        year: 2024,
        teacher: "Dr. Ali",
        section: "A",
        status: "Withdrawn",
        topics: ["trees"],
      }),
      makePaper({
        id: "9107",
        semester: "Semester IV",
        year: 2025,
        teacher: "Dr. Ali",
        section: "A",
        status: "Real",
        topics: ["trees"],
      }),
    ];

    const parsed = parseResultsRoute(
      { department: "software-engineering", semester: "semester-1" },
      new URLSearchParams(
        "year=2024&teacher=Dr.+Ali&section=A&status=Real&q=trees",
      ),
      fixture,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      fixture,
      parsed.invalidQueryFilters,
    );

    assert.equal(analysis.semesterAlternatives.length, 1);
    const alt = analysis.semesterAlternatives[0];
    assert.equal(alt.semester, "Semester III");
    assert.equal(alt.counts.real, 1);
    assert.equal(alt.counts.visible, 1);

    const destUrl = new URL(alt.href, SITE_ORIGIN);
    assert.equal(
      destUrl.pathname,
      "/departments/software-engineering/semesters/semester-3",
    );
    assert.equal(destUrl.searchParams.get("year"), "2024");
    assert.equal(destUrl.searchParams.get("teacher"), "Dr. Ali");
    assert.equal(destUrl.searchParams.get("section"), "A");
    assert.equal(destUrl.searchParams.get("status"), "real");
    assert.equal(destUrl.searchParams.get("q"), "trees");
    assert.equal(resolveHrefResultsCount(alt.href, fixture), 1);
  });

  it("keeps otherDepartmentOfferings count consistent with its destination URL", () => {
    const parsed = parseResultsRoute(
      {},
      new URLSearchParams("dept=computer-science&subject=data-structures&year=2024"),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.equal(analysis.scenario, "invalid-dept-subject");
    assert.equal(analysis.otherDepartmentOfferings.length, 1);
    const alt = analysis.otherDepartmentOfferings[0];
    assert.equal(
      resolveHrefResultsCount(alt.href, SAMPLE_PAPERS),
      alt.counts.visible,
    );
  });
});

describe("Step 4B.3 P1: Shared subject/course aliases across Search and Papers", () => {
  it("returns identical count (2) for /search?subject=, /search?course=, /papers?subject=, and /papers?course=", () => {
    const searchBySubject = runSearch(
      parseSearchFilters(new URLSearchParams("subject=data-structures")),
      SAMPLE_PAPERS,
    );
    const searchByCourse = runSearch(
      parseSearchFilters(new URLSearchParams("course=data-structures")),
      SAMPLE_PAPERS,
    );
    const papersBySubject = parseResultsRoute(
      {},
      new URLSearchParams("subject=data-structures"),
      SAMPLE_PAPERS,
    );
    const papersByCourse = parseResultsRoute(
      {},
      new URLSearchParams("course=data-structures"),
      SAMPLE_PAPERS,
    );

    assert.equal(searchBySubject.total, 2);
    assert.equal(searchByCourse.total, 2);
    assert.equal(
      applyResultsFilterAndSort(
        papersBySubject.state,
        SAMPLE_PAPERS,
        papersBySubject.invalidQueryFilters,
      ).sorted.length,
      2,
    );
    assert.equal(
      applyResultsFilterAndSort(
        papersByCourse.state,
        SAMPLE_PAPERS,
        papersByCourse.invalidQueryFilters,
      ).sorted.length,
      2,
    );
    assert.deepEqual(
      searchBySubject.items.map((p) => p.id).sort(),
      searchByCourse.items.map((p) => p.id).sort(),
    );
  });

  it("supports subject aliases, casing, and equivalent duplicates across both surfaces", () => {
    const queries = [
      "subject=dsa",
      "course=dsa",
      "SUBJECT=Data+Structures",
      "COURSE=DATA-STRUCTURES",
      "subject=data-structures&course=dsa",
    ];
    for (const qs of queries) {
      const sf = parseSearchFilters(new URLSearchParams(qs), SAMPLE_PAPERS);
      assert.equal(sf.invalidFilters, undefined, `Search should accept ${qs}`);
      assert.deepEqual(sf.course, ["data-structures"]);
      assert.equal(runSearch(sf, SAMPLE_PAPERS).total, 2);

      const pf = parseResultsRoute({}, new URLSearchParams(qs), SAMPLE_PAPERS);
      assert.equal(
        pf.invalidQueryFilters.length,
        0,
        `Papers should accept ${qs}`,
      );
      assert.equal(pf.state.subject, "data-structures");
      assert.equal(
        applyResultsFilterAndSort(
          pf.state,
          SAMPLE_PAPERS,
          pf.invalidQueryFilters,
        ).sorted.length,
        2,
      );
    }
  });

  it("rejects invalid and mixed valid+invalid subject/course values on both surfaces without broadening", () => {
    const invalidQueries = [
      "subject=fake-subject",
      "course=fake-subject",
      "subject=data-structures,fake-subject",
      "course=data-structures,fake-subject",
      "subject=data-structures&course=fake-subject",
      "course=data-structures&subject=fake-subject",
    ];
    for (const qs of invalidQueries) {
      const sf = parseSearchFilters(new URLSearchParams(qs), SAMPLE_PAPERS);
      assert.ok(
        sf.invalidFilters?.some((f) => f.key === "subject"),
        `/search?${qs} must flag invalid subject`,
      );
      assert.equal(
        runSearch(sf, SAMPLE_PAPERS).total,
        0,
        `/search?${qs} must never broaden`,
      );

      const pf = parseResultsRoute({}, new URLSearchParams(qs), SAMPLE_PAPERS);
      assert.ok(
        pf.invalidQueryFilters.some((f) => f.key === "subject"),
        `/papers?${qs} must flag invalid subject`,
      );
      assert.equal(
        applyResultsFilterAndSort(
          pf.state,
          SAMPLE_PAPERS,
          pf.invalidQueryFilters,
        ).sorted.length,
        0,
        `/papers?${qs} must never broaden`,
      );
    }

    // Removing invalid subject/course on /papers preserves other filters
    const papersInvalidWithYear = parseResultsRoute(
      {},
      new URLSearchParams("course=fake-subject&year=2025"),
      SAMPLE_PAPERS,
    );
    const removed = buildPatchedResultsUrl(
      papersInvalidWithYear,
      new URLSearchParams("course=fake-subject&year=2025"),
      { subject: null },
      SAMPLE_PAPERS,
    );
    assert.equal(removed, "/papers?year=2025");
  });

  it("mixes valid subject aliases accurately with other filters and builds deterministic shareable URLs", () => {
    const midterm = parseSearchFilters(
      new URLSearchParams("subject=dsa&exam=Midterm"),
      SAMPLE_PAPERS,
    );
    assert.equal(runSearch(midterm, SAMPLE_PAPERS).total, 1);

    const year2024 = parseSearchFilters(
      new URLSearchParams("subject=data-structures&year=2024"),
      SAMPLE_PAPERS,
    );
    assert.equal(year2024.invalidFilters, undefined);
    assert.equal(runSearch(year2024, SAMPLE_PAPERS).total, 1);

    const year2023 = parseSearchFilters(
      new URLSearchParams("subject=data-structures&year=2023"),
      SAMPLE_PAPERS,
    );
    assert.equal(year2023.invalidFilters, undefined);
    assert.equal(runSearch(year2023, SAMPLE_PAPERS).total, 0);

    const hrefA = buildSearchHref(
      parseSearchFilters(
        new URLSearchParams("year=2025&course=dsa&exam=Midterm"),
        SAMPLE_PAPERS,
      ),
    );
    const hrefB = buildSearchHref(
      parseSearchFilters(
        new URLSearchParams("exam=midterm&subject=data-structures&year=2025"),
        SAMPLE_PAPERS,
      ),
    );
    assert.equal(hrefA, hrefB);
    assert.equal(
      hrefA,
      "/search?exam=Midterm&year=2025&subject=data-structures&sort=year",
    );

    const multiA = buildSearchHref(
      parseSearchFilters(
        new URLSearchParams("subject=operating-systems&course=dsa"),
        SAMPLE_PAPERS,
      ),
    );
    const multiB = buildSearchHref(
      parseSearchFilters(
        new URLSearchParams("subject=data-structures,operating-systems"),
        SAMPLE_PAPERS,
      ),
    );
    assert.equal(multiA, multiB);
    assert.equal(
      multiA,
      "/search?subject=data-structures%2Coperating-systems&sort=year",
    );
  });
});

describe("Step 4B.3 P2: Same-origin file reference validation", () => {
  it("applies identical navigation-route rejection to relative and same-origin absolute URLs", () => {
    const navPaths = [
      "/",
      "/help",
      "/help/",
      "/help?x=1",
      "/help#faq",
      "/HELP",
      "/about",
      "/papers",
      "/papers/1003-data-structures-midterm-2025",
      "/departments/software-engineering",
      "/search",
      "/saved",
      "/contact",
      "/contribute",
      "/request",
      "/report",
      "/privacy",
      "/terms",
      "/robots.txt",
      "/sitemap.xml",
      "/opengraph-image",
      "/files/../help",
      "/%68elp",
      "//help",
    ];
    for (const navPath of navPaths) {
      const sameOrigin = `${LIVE_URL}${navPath}`;
      assert.equal(
        isValidFileReference(navPath),
        false,
        `Relative path must be rejected: ${navPath}`,
      );
      assert.equal(
        isValidFileReference(sameOrigin),
        false,
        `Same-origin absolute URL must be rejected: ${sameOrigin}`,
      );
    }

    // Hostname casing and default HTTPS port still match same origin
    assert.equal(
      isValidFileReference("https://PURANAPARCHA.VERCEL.APP/help"),
      false,
    );
    assert.equal(
      isValidFileReference("https://puranaparcha.vercel.app:443/help"),
      false,
    );
    assert.equal(
      isValidFileReference("http://puranaparcha.vercel.app/files/demo.pdf"),
      false,
    );
  });

  it("accepts syntactically valid non-navigation document references without exposing Sample/Withdrawn", () => {
    const validRefs = [
      "/files/demo-placeholder.pdf",
      `${LIVE_URL}/files/demo-placeholder.pdf`,
      "https://cdn.example.com/files/demo-placeholder.pdf",
    ];
    for (const ref of validRefs) {
      assert.equal(isValidFileReference(ref), true, `Should accept: ${ref}`);

      const realPaper = makePaper({
        id: "9910",
        status: "Real",
        attachment: {
          state: "available",
          reference: ref,
          storageKey: "imsciences/se/cs-201/2025-midterm-v1.pdf",
          storageKeyVerified: true,
        },
      });
      assert.equal(hasAttachedFile(realPaper), true);
      assert.equal(getAttachmentState(realPaper), "available");
      assert.equal(
        getPaperFileAvailabilityText(realPaper),
        "File reference recorded",
      );

      const samplePaper = makePaper({
        id: "9911",
        status: "Sample",
        attachment: { state: "available", reference: ref },
        fileStatus: "Download ready",
      });
      assert.equal(hasAttachedFile(samplePaper), false);
      assert.equal(getAttachmentState(samplePaper), "none");

      const withdrawnPaper = makePaper({
        id: "9912",
        status: "Withdrawn",
        attachment: { state: "available", reference: ref },
        fileStatus: "Download ready",
      });
      assert.equal(hasAttachedFile(withdrawnPaper), false);
      assert.equal(getAttachmentState(withdrawnPaper), "unavailable");
    }

    // Real paper pointing to same-origin /help must fail closed to unavailable
    const badReal = makePaper({
      id: "9913",
      status: "Real",
      attachment: { state: "available", reference: `${LIVE_URL}/help` },
      fileStatus: "PDF attached",
    });
    assert.equal(hasAttachedFile(badReal), false);
    assert.equal(getAttachmentState(badReal), "unavailable");
    assert.equal(getPaperFileAvailabilityText(badReal), "File unavailable");
  });
});

describe("Step 4B.3 Gate regression spot-checks", () => {
  it("keeps production archive sample-only, noindex, sitemap empty, and robots clean", () => {
    const counts = getPaperStatusCounts(SAMPLE_PAPERS);
    assert.equal(counts.real, 0);
    assert.equal(counts.sample, 12);
    assert.equal(DEPARTMENTS.length, 13);

    const disabledProd: SeoPolicyConfig = {
      publicIndexingEnabled: "false",
      papers: SAMPLE_PAPERS,
    };
    assert.equal(getIndexingDecision({ routeType: "home" }, disabledProd).indexable, false);
    assert.equal(getSitemapEntries(disabledProd).length, 0);
    assert.equal(getRobotsTxtConfig(disabledProd).sitemap, undefined);

    const enabledProd: SeoPolicyConfig = {
      publicIndexingEnabled: "true",
      papers: SAMPLE_PAPERS,
    };
    assert.equal(getIndexingDecision({ routeType: "home" }, enabledProd).indexable, false);
    assert.equal(
      getIndexingDecision(
        {
          routeType: "papers",
          queryParams: new URLSearchParams("subject=fake-subject"),
        },
        enabledProd,
      ).indexable,
      false,
    );
    assert.equal(getSitemapEntries(enabledProd).length, 0);
  });
});
