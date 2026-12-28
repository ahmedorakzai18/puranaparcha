import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEPARTMENTS,
  SAMPLE_PAPERS,
  SITE_NAME,
  buildCourseSlug,
  getAttachmentState,
  getPaperFileAvailabilityText,
  hasAttachedFile,
  isValidFileReference,
  normalizeCourseCode,
  slugify,
  type SamplePaper,
} from "../src/lib/catalog";
import {
  analyzeZeroResults,
  applyResultsFilterAndSort,
  parseResultsRoute,
} from "../src/lib/paper-routes";
import {
  parseSearchFilters,
  runSearch,
  setSearchInputDraft,
  syncSearchInputWithUrl,
} from "../src/lib/search";
import {
  SITE_ORIGIN,
  buildBreadcrumbJsonLd,
  buildDetailMetadataCopy,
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

describe("Step 4B.2 P1: Search input sync, reset, and Back/Forward state", () => {
  it("preserves unsubmitted drafts across rerenders and never resurrects old drafts after clear/submit/navigation", () => {
    // Initial empty /search
    let state = syncSearchInputWithUrl({ urlKey: "", value: "" }, "", "");
    assert.equal(state.value, "");

    // Typing unsubmitted draft "Data Structures"
    state = setSearchInputDraft("", "Data Structures");
    assert.equal(state.value, "Data Structures");

    // Component rerender with same urlKey preserves draft
    state = syncSearchInputWithUrl(state, "", "");
    assert.equal(state.value, "Data Structures");

    // Submit "Data Structures" -> URL updates to q=Data+Structures
    state = setSearchInputDraft("", "Data Structures");
    state = syncSearchInputWithUrl(state, "q=Data+Structures", "Data Structures");
    assert.equal(state.value, "Data Structures");

    // Submit replacement "Operating Systems"
    state = setSearchInputDraft("q=Data+Structures", "Operating Systems");
    state = syncSearchInputWithUrl(state, "q=Operating+Systems", "Operating Systems");
    assert.equal(state.value, "Operating Systems");

    // Clear all -> URL returns to "" and old draft MUST NOT reappear
    state = setSearchInputDraft("q=Operating+Systems", "");
    state = syncSearchInputWithUrl(state, "", "");
    assert.equal(state.value, "");

    // Exact Back/Forward sequence: Back -> OS, Back -> DS, Forward -> OS, Forward -> ""
    state = syncSearchInputWithUrl(state, "q=Operating+Systems", "Operating Systems");
    assert.equal(state.value, "Operating Systems");
    state = syncSearchInputWithUrl(state, "q=Data+Structures", "Data Structures");
    assert.equal(state.value, "Data Structures");
    state = syncSearchInputWithUrl(state, "q=Operating+Systems", "Operating Systems");
    assert.equal(state.value, "Operating Systems");
    state = syncSearchInputWithUrl(state, "", "");
    assert.equal(state.value, "");

    // Query chip removal clears input while keeping other filters
    state = syncSearchInputWithUrl(
      state,
      "q=Data+Structures&dept=software-engineering",
      "Data Structures",
    );
    assert.equal(state.value, "Data Structures");
    state = setSearchInputDraft("q=Data+Structures&dept=software-engineering", "");
    state = syncSearchInputWithUrl(state, "dept=software-engineering", "");
    assert.equal(state.value, "");

    // External navigation while holding unsubmitted draft clears stale draft on Back
    state = setSearchInputDraft("dept=software-engineering", "stale draft");
    state = syncSearchInputWithUrl(state, "q=OS", "OS");
    assert.equal(state.value, "OS");
    state = syncSearchInputWithUrl(state, "dept=software-engineering", "");
    assert.equal(state.value, "");
  });
});

describe("Step 4B.2 P2: Semester-aware zero results and recovery", () => {
  it("reports empty department only when department truly has zero visible listings", () => {
    const parsed = parseResultsRoute(
      { department: "economics" },
      new URLSearchParams(""),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.equal(analysis.scenario, "empty-collection");
    assert.match(analysis.heading, /No listings in Economics yet/i);
    assert.match(
      analysis.message,
      /No listings have been added for Economics yet/i,
    );
  });

  it("reports empty semester in a populated department with data-supported recovery", () => {
    const parsed = parseResultsRoute(
      { department: "software-engineering", semester: "Semester I" },
      new URLSearchParams(""),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.equal(analysis.scenario, "empty-collection");
    assert.match(
      analysis.message,
      /No listings have been added for Semester I in Software Engineering yet/i,
    );
    assert.match(analysis.message, /Semester III has 12 sample listings/i);
    assert.equal(
      /No listings have been added for Software Engineering yet/i.test(
        analysis.message,
      ),
      false,
    );
  });

  it("reports subject unavailable in selected semester and points to actual semester", () => {
    const parsed = parseResultsRoute(
      {
        department: "software-engineering",
        semester: "Semester I",
        subject: "data-structures",
      },
      new URLSearchParams(""),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.equal(analysis.scenario, "empty-collection");
    assert.match(analysis.message, /Semester I/i);
    assert.match(analysis.message, /Data Structures/i);
    assert.match(analysis.message, /Semester III/i);
    assert.match(analysis.message, /2.*sample listing/i);
  });

  it("distinguishes exam unavailable in semester vs department-wide", () => {
    const semParsed = parseResultsRoute(
      {
        department: "software-engineering",
        semester: "Semester I",
        exam: "Midterm",
      },
      new URLSearchParams(""),
      SAMPLE_PAPERS,
    );
    const semAnalysis = analyzeZeroResults(
      semParsed.state,
      SAMPLE_PAPERS,
      semParsed.invalidQueryFilters,
    );
    assert.match(semAnalysis.message, /midterm/i);
    assert.match(semAnalysis.message, /Semester I/i);
    assert.match(semAnalysis.message, /Semester III/i);
    assert.match(semAnalysis.message, /6.*sample listing/i);

    const finalOnly = [
      makePaper({
        id: "9601",
        department: "english",
        course: "Linguistics",
        semester: "Semester II",
        examType: "Final",
        year: 2025,
      }),
    ];
    const deptExamParsed = parseResultsRoute(
      { department: "english", exam: "Midterm" },
      new URLSearchParams(""),
      finalOnly,
    );
    const deptExamAnalysis = analyzeZeroResults(
      deptExamParsed.state,
      finalOnly,
      deptExamParsed.invalidQueryFilters,
    );
    assert.match(deptExamAnalysis.message, /No midterm listings/i);
    assert.equal(/Semester/i.test(deptExamAnalysis.message), false);
  });

  it("handles subject + semester + exam accurately with natural copy", () => {
    const parsed = parseResultsRoute(
      {
        department: "software-engineering",
        semester: "Semester I",
        subject: "data-structures",
        exam: "Midterm",
      },
      new URLSearchParams(""),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.match(analysis.message, /Data Structures/i);
    assert.match(analysis.message, /Semester I/i);
    assert.match(analysis.message, /midterm/i);
    assert.match(analysis.message, /Semester III/i);
    assert.match(analysis.message, /1.*sample listing/i);
  });

  it("excludes withdrawn-only records from zero-results recovery and alternatives", () => {
    const withdrawnOnly = [
      makePaper({
        id: "9602",
        department: "software-engineering",
        course: "Data Structures",
        semester: "Semester III",
        examType: "Midterm",
        status: "Withdrawn",
      }),
    ];
    const parsed = parseResultsRoute(
      { department: "software-engineering", semester: "Semester I" },
      new URLSearchParams(""),
      withdrawnOnly,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      withdrawnOnly,
      parsed.invalidQueryFilters,
    );
    assert.equal(/Semester III/i.test(analysis.message), false);
    assert.equal(analysis.baseCounts.visible, 0);
  });
});

describe("Step 4B.2 P3: Invalid status and filter consistency across /papers and /search", () => {
  it("rejects unsupported status values on /search instead of returning all 12", () => {
    const unsupported = ["Reel", "Published", "Unknown", "Draft", "123", "Withdrawn"];
    for (const raw of unsupported) {
      const searchFilters = parseSearchFilters(
        new URLSearchParams(`status=${encodeURIComponent(raw)}`),
      );
      const searchRes = runSearch(searchFilters, SAMPLE_PAPERS);
      assert.equal(
        searchRes.total,
        0,
        `/search?status=${raw} must not silently broaden to ${searchRes.total} results`,
      );

      const papersParsed = parseResultsRoute(
        {},
        new URLSearchParams(`status=${encodeURIComponent(raw)}`),
        SAMPLE_PAPERS,
      );
      assert.equal(papersParsed.invalidQueryFilters.length, 1);
      assert.equal(papersParsed.invalidQueryFilters[0].key, "status");
      assert.equal(
        applyResultsFilterAndSort(
          papersParsed.state,
          SAMPLE_PAPERS,
          papersParsed.invalidQueryFilters,
        ).sorted.length,
        0,
      );
    }
  });

  it("never discards unsupported values in mixed valid+invalid status queries", () => {
    const mixed = ["Real,Unknown", "Sample,Unknown", "Real,Withdrawn"];
    for (const raw of mixed) {
      const searchFilters = parseSearchFilters(
        new URLSearchParams(`status=${encodeURIComponent(raw)}`),
      );
      assert.equal(
        runSearch(searchFilters, SAMPLE_PAPERS).total,
        0,
        `/search?status=${raw} must reject mixed invalid status`,
      );

      const papersParsed = parseResultsRoute(
        {},
        new URLSearchParams(`status=${encodeURIComponent(raw)}`),
        SAMPLE_PAPERS,
      );
      assert.equal(papersParsed.invalidQueryFilters.length, 1);
      assert.equal(
        applyResultsFilterAndSort(
          papersParsed.state,
          SAMPLE_PAPERS,
          papersParsed.invalidQueryFilters,
        ).sorted.length,
        0,
      );
    }
  });

  it("accepts case-insensitive keys/values, equivalent duplicates, and search multi-select", () => {
    const realLower = parseSearchFilters(new URLSearchParams("status=real"));
    assert.deepEqual(realLower.status, ["Real"]);
    assert.equal(runSearch(realLower, SAMPLE_PAPERS).total, 0);

    const upperKey = parseSearchFilters(new URLSearchParams("STATUS=Sample"));
    assert.deepEqual(upperKey.status, ["Sample"]);
    assert.equal(runSearch(upperKey, SAMPLE_PAPERS).total, 12);

    const eqDup = parseSearchFilters(
      new URLSearchParams("STATUS=sample&status=SAMPLE"),
    );
    assert.deepEqual(eqDup.status, ["Sample"]);
    assert.equal(runSearch(eqDup, SAMPLE_PAPERS).total, 12);

    // /search preserves multi-select Real+Sample; /papers remains single-status.
    const multiSearch = parseSearchFilters(
      new URLSearchParams("status=Real,Sample"),
    );
    assert.deepEqual(multiSearch.status, ["Real", "Sample"]);
    assert.equal(runSearch(multiSearch, SAMPLE_PAPERS).total, 12);

    const multiPapers = parseResultsRoute(
      {},
      new URLSearchParams("status=Real&status=Sample"),
      SAMPLE_PAPERS,
    );
    assert.equal(multiPapers.invalidQueryFilters[0]?.key, "status");
    assert.equal(multiPapers.invalidQueryFilters[0]?.reason, "conflict");
  });

  it("flags invalid dept, exam, year, and semester on /search instead of silently broadening", () => {
    const cases = [
      "dept=nonexistent-dept",
      "dept=software-engineering,fake-dept",
      "exam=Quiz",
      "exam=Midterm,Quiz",
      "year=abc",
      "year=1800",
      "year=2025,abc",
      "semester=semester-99",
    ];
    for (const qs of cases) {
      const filters = parseSearchFilters(new URLSearchParams(qs));
      const res = runSearch(filters, SAMPLE_PAPERS);
      assert.equal(
        res.total,
        0,
        `/search?${qs} must not silently broaden to ${res.total} results`,
      );
    }
  });
});

describe("Step 4B.2 P4: Zero-results copy and grammar polish", () => {
  it("never outputs malformed 'No this selection listings' copy on /papers?status=Real", () => {
    const parsed = parseResultsRoute(
      {},
      new URLSearchParams("status=Real"),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.equal(/this selection listings/i.test(analysis.heading), false);
    assert.equal(/this selection listings/i.test(analysis.message), false);
    assert.match(analysis.heading, /No real papers have been published yet/i);
    assert.match(analysis.message, /Only 12 sample listings are available/i);
  });

  it("uses singular grammar for 1 sample listing and clean fallback for filtered sample queries", () => {
    const oneSample = [makePaper({ id: "9701", status: "Sample", year: 2025 })];
    const parsedReal = parseResultsRoute(
      {},
      new URLSearchParams("status=Real"),
      oneSample,
    );
    const realAnalysis = analyzeZeroResults(
      parsedReal.state,
      oneSample,
      parsedReal.invalidQueryFilters,
    );
    assert.match(realAnalysis.message, /Only 1 sample listing is available/i);

    const parsedSampleYear = parseResultsRoute(
      {},
      new URLSearchParams("status=Sample&year=2023"),
      SAMPLE_PAPERS,
    );
    const sampleAnalysis = analyzeZeroResults(
      parsedSampleYear.state,
      SAMPLE_PAPERS,
      parsedSampleYear.invalidQueryFilters,
    );
    assert.equal(/this selection listings/i.test(sampleAnalysis.heading), false);
    assert.match(
      sampleAnalysis.heading,
      /No sample listings match your selected filters/i,
    );
  });
});

describe("Step 4B.2 P5: Sample detail title uniqueness", () => {
  it("distinguishes identical Sample subject/exam/year across departments with single brand", () => {
    const seSample = makePaper({
      id: "9801",
      department: "software-engineering",
      course: "Data Structures",
      examType: "Midterm",
      year: 2025,
      status: "Sample",
    });
    const csSample = makePaper({
      id: "9802",
      department: "computer-science",
      course: "Data Structures",
      examType: "Midterm",
      year: 2025,
      status: "Sample",
    });
    const seTitle = buildDetailMetadataCopy(seSample, "Software Engineering", {
      allPapers: [seSample, csSample],
    }).title;
    const csTitle = buildDetailMetadataCopy(csSample, "Computer Science", {
      allPapers: [seSample, csSample],
    }).title;

    assert.equal(
      seTitle,
      `Data Structures Midterm 2025 - Software Engineering - Sample Listing | ${SITE_NAME}`,
    );
    assert.equal(
      csTitle,
      `Data Structures Midterm 2025 - Computer Science - Sample Listing | ${SITE_NAME}`,
    );
    assert.notEqual(seTitle, csTitle);
    assert.equal(seTitle.split(SITE_NAME).length - 1, 1);
    assert.equal(csTitle.split(SITE_NAME).length - 1, 1);

    const social = buildSocialMetadata({
      title: seTitle,
      description: "Sample listing preview",
      canonicalUrl: `${SITE_ORIGIN}/papers/9801-data-structures-midterm-2025`,
    });
    assert.equal(
      social.openGraph?.title,
      "Data Structures Midterm 2025 - Software Engineering - Sample Listing",
    );
    assert.equal(social.twitter?.title, social.openGraph?.title);
  });

  it("disambiguates colliding Sample records in the same dept via term/code/section/ID", () => {
    const s1 = makePaper({
      id: "9803",
      department: "software-engineering",
      course: "Data Structures",
      examType: "Midterm",
      year: 2025,
      status: "Sample",
    });
    const s2 = makePaper({
      id: "9804",
      department: "software-engineering",
      course: "Data Structures",
      examType: "Midterm",
      year: 2025,
      status: "Sample",
    });
    const t1 = buildDetailMetadataCopy(s1, "Software Engineering", {
      allPapers: [s1, s2],
    }).title;
    const t2 = buildDetailMetadataCopy(s2, "Software Engineering", {
      allPapers: [s1, s2],
    }).title;
    assert.notEqual(t1, t2);
    assert.match(t1, /ID #9803/);
    assert.match(t2, /ID #9804/);
  });
});

describe("Step 4B.2 Attachment limited correction", () => {
  it("rejects known app navigation routes and root-only https URLs as file references", () => {
    const invalidRefs = [
      "/",
      "/about",
      "/about/",
      "/about?ref=1",
      "/help",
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
      "https://example.com/",
      "https://example.com",
      "https://example.com/?a=1",
      "https://example.com/#section",
    ];
    for (const ref of invalidRefs) {
      assert.equal(
        isValidFileReference(ref),
        false,
        `Navigation/root ref must be rejected: ${ref}`,
      );
      const p = makePaper({
        id: "9901",
        status: "Real",
        attachment: { state: "available", reference: ref },
      });
      assert.equal(hasAttachedFile(p), false);
      assert.equal(getAttachmentState(p), "unavailable");
    }
  });

  it("uses honest 'File reference recorded' wording for syntactically valid references", () => {
    const realWithRef = makePaper({
      id: "9902",
      status: "Real",
      attachment: {
        state: "available",
        reference: "/files/demo-placeholder.pdf",
        storageKey: "imsciences/se/cs-201/2025-midterm-v1.pdf",
        storageKeyVerified: true,
      },
      fileStatus: "PDF uploaded and ready",
    });
    assert.equal(hasAttachedFile(realWithRef), true);
    assert.equal(
      getPaperFileAvailabilityText(realWithRef),
      "File reference recorded",
    );

    // Sample and withdrawn never expose availability despite legacy fileStatus
    const sample = makePaper({
      id: "9903",
      status: "Sample",
      attachment: { state: "available", reference: "/files/demo.pdf" },
      fileStatus: "Download ready",
    });
    assert.equal(hasAttachedFile(sample), false);
    assert.equal(
      getPaperFileAvailabilityText(sample),
      "No file attached yet (sample listing)",
    );

    const withdrawn = makePaper({
      id: "9904",
      status: "Withdrawn",
      attachment: { state: "available", reference: "/files/demo.pdf" },
      fileStatus: "Download ready",
    });
    assert.equal(hasAttachedFile(withdrawn), false);
    assert.equal(getPaperFileAvailabilityText(withdrawn), "Unavailable (withdrawn)");
  });
});

describe("Step 4B.2 Breadcrumbs and Publication Gate", () => {
  it("emits sequential SITE_ORIGIN-pinned breadcrumb JSON-LD safely", () => {
    const ld = buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Departments", path: "/papers" },
      { name: "Software Engineering", path: "/departments/software-engineering" },
      { name: "Data Structures", path: "/departments/software-engineering/courses/data-structures" },
      { name: "Midterm", path: "/departments/software-engineering/courses/data-structures/midterm" },
      { name: "2025", path: "/papers/1003-data-structures-midterm-2025" },
    ]);
    const elements = ld.itemListElement as Array<{ position: number; item: string }>;
    assert.deepEqual(
      elements.map((e) => e.position),
      [1, 2, 3, 4, 5, 6],
    );
    for (const el of elements) {
      assert.equal(el.item.startsWith(`${SITE_ORIGIN}/`), true);
    }
    assert.equal(serializeJsonLd(ld).includes("<"), false);
  });

  it("keeps production catalog noindex, sitemap empty, and robots without sitemap line", () => {
    const prodDisabled: SeoPolicyConfig = {
      publicIndexingEnabled: "false",
      papers: SAMPLE_PAPERS,
    };
    const home = getIndexingDecision({ routeType: "home" }, prodDisabled);
    assert.equal(home.indexable, false);
    assert.equal(getSitemapEntries(prodDisabled).length, 0);
    assert.equal(getRobotsTxtConfig(prodDisabled).sitemap, undefined);

    const invalidUrl = getIndexingDecision(
      { routeType: "papers", queryParams: new URLSearchParams("status=Reel") },
      { publicIndexingEnabled: "true", papers: SAMPLE_PAPERS },
    );
    assert.equal(invalidUrl.indexable, false);

    // Simulated enabled + Real-only unlocks eligible routes only
    const realPaper = makePaper({
      id: "9950",
      department: "software-engineering",
      course: "Data Structures",
      examType: "Midterm",
      year: 2025,
      status: "Real",
    });
    const enabledReal: SeoPolicyConfig = {
      publicIndexingEnabled: "true",
      papers: [realPaper],
    };
    assert.equal(getIndexingDecision({ routeType: "home" }, enabledReal).indexable, true);
    assert.equal(
      getIndexingDecision({ routeType: "search", queryParams: new URLSearchParams("status=Reel") }, enabledReal).indexable,
      false,
    );
    assert.ok(getSitemapEntries(enabledReal).length > 0);
    assert.equal(DEPARTMENTS.length, 13);
  });
});
