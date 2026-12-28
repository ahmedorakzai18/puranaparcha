import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEPARTMENTS,
  SAMPLE_PAPERS,
  SITE_NAME,
  buildCourseSlug,
  computeArchiveCoverage,
  describeArchiveCoverage,
  formatMatchCountLabel,
  getAttachmentState,
  getDepartmentRowStatusNote,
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
  buildNormalizedPageUrl,
  buildPatchedResultsUrl,
  buildResultsUrl,
  getCourseExamStaticParams,
  getCrossDepartmentSubjectUrl,
  getValidDepartmentCourseExamUrl,
  getValidDepartmentCourseUrl,
  normalizePagination,
  parseResultsRoute,
  validateDeptCourseRelation,
} from "../src/lib/paper-routes";
import { parseSearchFilters, runSearch } from "../src/lib/search";
import {
  OG_IMAGE_URL,
  SITE_ORIGIN,
  buildBreadcrumbJsonLd,
  buildCourseExamPageTitle,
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

describe("P1: Validated navigation & discovery links", () => {
  it("never builds a dept-course or dept-course-exam URL for an invalid offering", () => {
    // Live bug reproduction: computer-science + data-structures has no offering
    assert.equal(
      validateDeptCourseRelation("computer-science", "data-structures", SAMPLE_PAPERS),
      undefined,
    );
    assert.equal(
      getValidDepartmentCourseUrl("computer-science", "data-structures", SAMPLE_PAPERS),
      null,
    );
    assert.equal(
      getValidDepartmentCourseExamUrl(
        "computer-science",
        "data-structures",
        "Midterm",
        SAMPLE_PAPERS,
      ),
      null,
    );
    // buildResultsUrl never builds a nonexistent /courses/ route; it falls back
    // to valid /departments/[dept]/[exam] preserving ?subject= filter
    const fallbackUrl = buildResultsUrl(
      {
        department: "computer-science",
        subject: "data-structures",
        exam: "Midterm",
      },
      SAMPLE_PAPERS,
    );
    assert.equal(
      fallbackUrl,
      "/departments/computer-science/midterm?subject=data-structures",
    );
    assert.equal(fallbackUrl.includes("/courses/"), false);
  });

  it("builds valid clean URLs for valid offerings and cross-department fallbacks", () => {
    assert.equal(
      getValidDepartmentCourseUrl(
        "software-engineering",
        "data-structures",
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering/courses/data-structures",
    );
    assert.equal(
      getValidDepartmentCourseExamUrl(
        "software-engineering",
        "data-structures",
        "Midterm",
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering/courses/data-structures/midterm",
    );
    assert.equal(
      getCrossDepartmentSubjectUrl("data-structures", SAMPLE_PAPERS),
      "/papers?subject=data-structures",
    );
    assert.equal(
      getCrossDepartmentSubjectUrl("nonexistent-subject", SAMPLE_PAPERS),
      "/papers",
    );
  });

  it("supports multi-offering subjects and validates every generated link", () => {
    const multiPool = [
      makePaper({
        id: "7001",
        department: "software-engineering",
        course: "Data Structures",
        examType: "Midterm",
        year: 2025,
      }),
      makePaper({
        id: "7002",
        department: "computer-science",
        course: "Data Structures",
        examType: "Final",
        year: 2024,
      }),
    ];
    assert.equal(
      getValidDepartmentCourseUrl("software-engineering", "data-structures", multiPool),
      "/departments/software-engineering/courses/data-structures",
    );
    assert.equal(
      getValidDepartmentCourseUrl("computer-science", "data-structures", multiPool),
      "/departments/computer-science/courses/data-structures",
    );
    // CS only has Final, so Midterm URL returns null while Final succeeds
    assert.equal(
      getValidDepartmentCourseExamUrl(
        "computer-science",
        "data-structures",
        "Midterm",
        multiPool,
      ),
      null,
    );
    assert.equal(
      getValidDepartmentCourseExamUrl(
        "computer-science",
        "data-structures",
        "Final",
        multiPool,
      ),
      "/departments/computer-science/courses/data-structures/final",
    );

    const examParams = getCourseExamStaticParams(multiPool);
    for (const p of examParams) {
      assert.ok(validateDeptCourseRelation(p.dept, p.course, multiPool));
      assert.ok(
        getValidDepartmentCourseExamUrl(
          p.dept,
          p.course,
          p.exam === "midterm" ? "Midterm" : "Final",
          multiPool,
        ),
      );
    }
  });

  it("excludes withdrawn-only offerings from discovery links", () => {
    const withdrawnOnly = [
      makePaper({
        id: "7010",
        department: "computer-science",
        course: "Data Structures",
        status: "Withdrawn",
      }),
    ];
    assert.equal(
      getValidDepartmentCourseUrl("computer-science", "data-structures", withdrawnOnly),
      null,
    );
    assert.equal(
      getCrossDepartmentSubjectUrl("data-structures", withdrawnOnly),
      "/papers",
    );
    assert.deepEqual(getCourseExamStaticParams(withdrawnOnly), []);
  });
});

describe("P2: Honest zero-results analysis and grammar", () => {
  it("reports Scenario B with alternative year when DS midterm exists in 2025 but not 2024", () => {
    const parsed = parseResultsRoute(
      {
        department: "software-engineering",
        subject: "data-structures",
        exam: "Midterm",
      },
      new URLSearchParams("year=2024"),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.equal(analysis.scenario, "filtered-empty");
    assert.match(analysis.heading, /match your selected filters/i);
    assert.match(analysis.message, /1 sample listing is available in 2025/i);
    assert.equal(analysis.message.includes("download"), false);
    assert.equal(analysis.yearAlternatives.length, 1);
    assert.equal(analysis.yearAlternatives[0].year, 2025);
    assert.equal(analysis.isSampleOnlyAlternative, true);

    // Removing year restores the 2025 listing
    const restoredUrl = buildPatchedResultsUrl(
      parsed,
      new URLSearchParams("year=2024"),
      { year: null },
      SAMPLE_PAPERS,
    );
    assert.equal(
      restoredUrl,
      "/departments/software-engineering/courses/data-structures/midterm",
    );
    const reparsed = parseResultsRoute(
      {
        department: "software-engineering",
        subject: "data-structures",
        exam: "Midterm",
      },
      new URLSearchParams(""),
      SAMPLE_PAPERS,
    );
    assert.equal(
      applyResultsFilterAndSort(reparsed.state, SAMPLE_PAPERS).sorted.length,
      1,
    );
  });

  it("reports Scenario A for genuinely empty collections", () => {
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
    assert.match(analysis.message, /No listings have been added/i);
    assert.equal(analysis.yearAlternatives.length, 0);
  });

  it("reports Scenario D for invalid dept-subject offering without silently substituting", () => {
    const parsed = parseResultsRoute(
      {},
      new URLSearchParams("dept=computer-science&subject=data-structures&exam=midterm"),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.equal(analysis.scenario, "invalid-dept-subject");
    assert.equal(analysis.otherDepartmentOfferings.length, 1);
    assert.equal(
      analysis.otherDepartmentOfferings[0].department.slug,
      "software-engineering",
    );
    assert.equal(
      analysis.otherDepartmentOfferings[0].href,
      "/departments/software-engineering/courses/data-structures",
    );
    assert.match(analysis.message, /never substitute/i);
  });

  it("reports Scenario C for invalid and contradictory query params", () => {
    const parsed = parseResultsRoute(
      {},
      new URLSearchParams("exam=midterm&exam=final"),
      SAMPLE_PAPERS,
    );
    const analysis = analyzeZeroResults(
      parsed.state,
      SAMPLE_PAPERS,
      parsed.invalidQueryFilters,
    );
    assert.equal(analysis.scenario, "invalid-query");
    assert.match(analysis.message, /invalid or contradictory/i);
  });

  it("formats singular and plural match count grammar accurately", () => {
    assert.equal(
      formatMatchCountLabel([makePaper({ id: "1", status: "Sample" })]),
      "1 sample listing matches",
    );
    assert.equal(
      formatMatchCountLabel([
        makePaper({ id: "1", status: "Sample" }),
        makePaper({ id: "2", status: "Sample" }),
      ]),
      "2 sample listings match",
    );
    assert.equal(
      formatMatchCountLabel([makePaper({ id: "1", status: "Real" })]),
      "1 past paper matches",
    );
    assert.equal(
      formatMatchCountLabel([
        makePaper({ id: "1", status: "Real" }),
        makePaper({ id: "2", status: "Real" }),
        makePaper({ id: "3", status: "Real" }),
      ]),
      "3 past papers match",
    );
    assert.equal(formatMatchCountLabel([]), "0 matching listings");
  });
});

describe("P3: Data-driven homepage and archive coverage", () => {
  it("handles empty and withdrawn-only archives without fabricated stats", () => {
    const emptyCopy = describeArchiveCoverage(
      computeArchiveCoverage([], DEPARTMENTS),
    );
    assert.equal(emptyCopy.ctaHref, "/request");
    assert.match(emptyCopy.headline, /No listings published yet/i);
    assert.equal(emptyCopy.body.includes("2024"), false);
    assert.equal(emptyCopy.body.includes("Software Engineering"), false);

    const withdrawnOnly = [makePaper({ id: "8001", status: "Withdrawn" })];
    const withdrawnCov = computeArchiveCoverage(withdrawnOnly, DEPARTMENTS);
    assert.equal(withdrawnCov.total, 0);
    assert.equal(withdrawnCov.withdrawn, 1);
    assert.equal(withdrawnCov.yearRange, null);
    assert.equal(
      describeArchiveCoverage(withdrawnCov).headline,
      "No listings published yet",
    );
  });

  it("handles sample-only, real-only, and mixed multi-dept/multi-semester coverage", () => {
    const sampleCov = computeArchiveCoverage(SAMPLE_PAPERS, DEPARTMENTS);
    assert.equal(sampleCov.total, 12);
    assert.equal(sampleCov.sample, 12);
    assert.equal(sampleCov.real, 0);
    assert.equal(sampleCov.populatedDepartmentCount, 1);
    assert.equal(sampleCov.subjectCount, 6);
    assert.equal(sampleCov.yearRange, "2024–2025");

    const mixedMulti = [
      makePaper({
        id: "8101",
        department: "software-engineering",
        course: "Data Structures",
        semester: "Semester III",
        examType: "Midterm",
        year: 2025,
        status: "Real",
      }),
      makePaper({
        id: "8102",
        department: "computer-science",
        course: "Algorithms",
        semester: "Semester IV",
        examType: "Midterm",
        year: 2024,
        status: "Real",
      }),
      makePaper({
        id: "8103",
        department: "data-science",
        course: "Statistics",
        semester: null,
        examType: "Midterm",
        year: 2023,
        status: "Sample",
      }),
    ];
    const cov = computeArchiveCoverage(mixedMulti, DEPARTMENTS);
    assert.equal(cov.populatedDepartmentCount, 3);
    assert.equal(cov.subjectCount, 3);
    assert.deepEqual(cov.exams, ["Midterm"]);
    assert.equal(cov.earliestYear, 2023);
    assert.equal(cov.latestYear, 2025);
    assert.equal(cov.yearRange, "2023–2025");
    assert.equal(cov.attachedFileCount, 0);

    const copy = describeArchiveCoverage(cov);
    assert.equal(copy.ctaHref, "/papers");
    assert.match(copy.body, /2 past paper listings and 1 sample listing/i);
    assert.match(copy.body, /3 departments and 3 subjects/i);
    assert.match(copy.body, /Midterm/);
    assert.equal(/Final/.test(copy.body), false);
    assert.match(copy.faqRealAnswer, /partially/i);
    assert.match(
      getDepartmentRowStatusNote([mixedMulti[2]]),
      /Sample preview/,
    );
  });

  it("handles final-only and unknown-semester single-department coverage", () => {
    const finalOnly = [
      makePaper({
        id: "8201",
        department: "english",
        course: "Linguistics",
        semester: null,
        examType: "Final",
        year: 2025,
        status: "Real",
      }),
    ];
    const cov = computeArchiveCoverage(finalOnly, DEPARTMENTS);
    const copy = describeArchiveCoverage(cov);
    assert.match(copy.headline, /English — Semester not recorded/);
    assert.match(copy.body, /Final/);
    assert.equal(/Midterm/.test(copy.body), false);
    assert.equal(copy.ctaHref, "/departments/english");
    assert.match(copy.body, /No downloadable files are attached yet/i);
  });
});

describe("P4: Explicit typed attachment availability model", () => {
  it("never infers attachment availability from free-text fileStatus", () => {
    const misleadingTexts = [
      "Not available",
      "Unknown",
      "Missing",
      "No scan yet",
      "PDF uploaded",
      "Download ready",
    ];
    for (const fileStatus of misleadingTexts) {
      const realNone = makePaper({
        id: "8301",
        status: "Real",
        attachment: { state: "none", reference: null },
        fileStatus,
      });
      assert.equal(hasAttachedFile(realNone), false, `Real/none failed for ${fileStatus}`);
      assert.equal(getAttachmentState(realNone), "none");

      const realMissing = makePaper({
        id: "8302",
        status: "Real",
        attachment: undefined,
        fileStatus,
      });
      assert.equal(hasAttachedFile(realMissing), false);
      assert.equal(getAttachmentState(realMissing), "unavailable");

      const sampleMisleading = makePaper({
        id: "8303",
        status: "Sample",
        attachment: { state: "available", reference: "https://example.com/file.pdf" },
        fileStatus,
      });
      assert.equal(hasAttachedFile(sampleMisleading), false);
      assert.equal(getAttachmentState(sampleMisleading), "none");

      const withdrawnMisleading = makePaper({
        id: "8304",
        status: "Withdrawn",
        attachment: { state: "available", reference: "https://example.com/file.pdf" },
        fileStatus,
      });
      assert.equal(hasAttachedFile(withdrawnMisleading), false);
      assert.equal(getAttachmentState(withdrawnMisleading), "unavailable");
    }
  });

  it("validates file references strictly and requires explicit reference for available state", () => {
    const badRefs: unknown[] = [
      null,
      undefined,
      "",
      "   ",
      "#",
      "none",
      "todo",
      "http://example.com/paper.pdf",
      "javascript:alert(1)",
      "data:application/pdf;base64,abc",
      "//evil.example/paper.pdf",
      "/papers/../secret.pdf",
      "relative/path.pdf",
    ];
    for (const ref of badRefs) {
      assert.equal(isValidFileReference(ref), false, `Should reject ref: ${String(ref)}`);
      const paper = makePaper({
        id: "8310",
        status: "Real",
        attachment: { state: "available", reference: ref as string | null },
      });
      assert.equal(hasAttachedFile(paper), false);
      assert.equal(getAttachmentState(paper), "unavailable");
    }

    const validInternal = makePaper({
      id: "8311",
      status: "Real",
      attachment: {
        state: "available",
        reference: "/files/demo-placeholder.pdf",
        storageKey: "imsciences/se/cs-201/2025-midterm-v1.pdf",
        storageKeyVerified: true,
      },
    });
    assert.equal(hasAttachedFile(validInternal), true);
    assert.equal(
      getPaperFileAvailabilityText(validInternal),
      "File reference recorded",
    );

    const validHttps = makePaper({
      id: "8312",
      status: "Real",
      attachment: {
        state: "available",
        reference: "https://archive.example.org/p.pdf",
        storageKey: "imsciences/se/cs-201/2025-final-v1.pdf",
        storageKeyVerified: true,
      },
    });
    assert.equal(hasAttachedFile(validHttps), true);

    const pending = makePaper({
      id: "8313",
      status: "Real",
      attachment: { state: "pending", reference: null },
    });
    assert.equal(hasAttachedFile(pending), false);
    assert.equal(getPaperFileAvailabilityText(pending), "File pending review");
  });

  it("keeps all 12 production sample records explicitly fileless", () => {
    assert.equal(SAMPLE_PAPERS.length, 12);
    for (const paper of SAMPLE_PAPERS) {
      assert.equal(paper.status, "Sample");
      assert.deepEqual(paper.attachment, { state: "none", reference: null });
      assert.equal(hasAttachedFile(paper), false);
    }
  });
});

describe("P5: Unique cross-department and colliding detail SEO titles", () => {
  it("generates distinct titles for same subject-exam across departments with single brand", () => {
    const seTitle = buildCourseExamPageTitle(
      "Data Structures",
      "Midterm",
      "Software Engineering",
    );
    const csTitle = buildCourseExamPageTitle(
      "Data Structures",
      "Midterm",
      "Computer Science",
    );
    assert.equal(
      seTitle,
      `Data Structures Midterm Past Papers - Software Engineering | ${SITE_NAME}`,
    );
    assert.equal(
      csTitle,
      `Data Structures Midterm Past Papers - Computer Science | ${SITE_NAME}`,
    );
    assert.notEqual(seTitle, csTitle);
    assert.equal(seTitle.split(SITE_NAME).length - 1, 1);
    assert.equal(csTitle.split(SITE_NAME).length - 1, 1);

    const social = buildSocialMetadata({
      title: seTitle,
      description: "Test description",
      canonicalUrl: `${SITE_ORIGIN}/departments/software-engineering/courses/data-structures/midterm`,
    });
    assert.equal(
      social.openGraph?.title,
      "Data Structures Midterm Past Papers - Software Engineering",
    );
    assert.deepEqual(social.twitter?.images, [OG_IMAGE_URL]);
  });

  it("disambiguates colliding same dept/subject/exam/year detail titles using recorded fields or ID", () => {
    const p1 = makePaper({
      id: "9001",
      status: "Real",
      department: "software-engineering",
      course: "Data Structures",
      examType: "Midterm",
      year: 2025,
      academicTerm: "Spring 2025",
    });
    const p2 = makePaper({
      id: "9002",
      status: "Real",
      department: "software-engineering",
      course: "Data Structures",
      examType: "Midterm",
      year: 2025,
      academicTerm: "Fall 2025",
    });
    const t1 = buildDetailMetadataCopy(p1, "Software Engineering", {
      allPapers: [p1, p2],
    }).title;
    const t2 = buildDetailMetadataCopy(p2, "Software Engineering", {
      allPapers: [p1, p2],
    }).title;
    assert.notEqual(t1, t2);
    assert.match(t1, /Spring 2025/);
    assert.match(t2, /Fall 2025/);
    assert.equal(t1.split(SITE_NAME).length - 1, 1);

    // Identical records without term/section fall back to archive ID
    const p3 = makePaper({ id: "9003", status: "Real", year: 2025 });
    const p4 = makePaper({ id: "9004", status: "Real", year: 2025 });
    const t3 = buildDetailMetadataCopy(p3, "Software Engineering", {
      allPapers: [p3, p4],
    }).title;
    const t4 = buildDetailMetadataCopy(p4, "Software Engineering", {
      allPapers: [p3, p4],
    }).title;
    assert.notEqual(t3, t4);
    assert.match(t3, /ID #9003/);
    assert.match(t4, /ID #9004/);
  });

  it("keeps breadcrumb JSON-LD valid and HTML-escaped", () => {
    const ld = buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Departments", path: "/papers" },
      { name: "Software Engineering", path: "/departments/software-engineering" },
      {
        name: "Data Structures",
        path: "/departments/software-engineering/courses/data-structures",
      },
      {
        name: "Midterm",
        path: "/departments/software-engineering/courses/data-structures/midterm",
      },
    ]);
    const serialized = serializeJsonLd(ld);
    assert.equal(serialized.includes("<"), false);
    assert.equal(
      serialized.includes(
        `${SITE_ORIGIN}/departments/software-engineering/courses/data-structures/midterm`,
      ),
      true,
    );
  });
});

describe("Query consistency audit: status filter & normalization", () => {
  it("applies status filter identically on /papers and /search", () => {
    const papersReal = parseResultsRoute(
      {},
      new URLSearchParams("status=Real"),
      SAMPLE_PAPERS,
    );
    const searchReal = parseSearchFilters(new URLSearchParams("status=Real"));
    assert.equal(
      applyResultsFilterAndSort(
        papersReal.state,
        SAMPLE_PAPERS,
        papersReal.invalidQueryFilters,
      ).sorted.length,
      0,
    );
    assert.equal(runSearch(searchReal, SAMPLE_PAPERS).total, 0);

    const papersSample = parseResultsRoute(
      {},
      new URLSearchParams("status=Sample"),
      SAMPLE_PAPERS,
    );
    const searchSample = parseSearchFilters(new URLSearchParams("status=Sample"));
    assert.equal(
      applyResultsFilterAndSort(
        papersSample.state,
        SAMPLE_PAPERS,
        papersSample.invalidQueryFilters,
      ).sorted.length,
      12,
    );
    assert.equal(runSearch(searchSample, SAMPLE_PAPERS).total, 12);

    // Search blocking suggestions include status when status=Real blocks matches
    const blocked = runSearch(searchReal, SAMPLE_PAPERS);
    assert.ok(blocked.blockingSuggestions.some((s) => s.facet === "status"));
  });

  it("handles uppercase, mixed-case duplicates, conflicts, and withdrawn status", () => {
    const eq = parseResultsRoute(
      {},
      new URLSearchParams("STATUS=sample&status=Sample"),
      SAMPLE_PAPERS,
    );
    assert.equal(eq.invalidQueryFilters.length, 0);
    assert.equal(eq.state.status, "Sample");

    const conflict = parseResultsRoute(
      {},
      new URLSearchParams("status=Real&STATUS=Sample"),
      SAMPLE_PAPERS,
    );
    assert.equal(conflict.invalidQueryFilters[0]?.key, "status");
    assert.equal(conflict.invalidQueryFilters[0]?.reason, "conflict");
    assert.equal(
      applyResultsFilterAndSort(
        conflict.state,
        SAMPLE_PAPERS,
        conflict.invalidQueryFilters,
      ).sorted.length,
      0,
    );

    const withdrawn = parseResultsRoute(
      {},
      new URLSearchParams("status=Withdrawn"),
      SAMPLE_PAPERS,
    );
    assert.equal(withdrawn.invalidQueryFilters[0]?.key, "status");
    assert.equal(withdrawn.invalidQueryFilters[0]?.reason, "invalid");

    // Out-of-range pagination after filtering stays normalized
    assert.equal(normalizePagination(0, 999, 20).safePage, 1);
    assert.equal(
      buildNormalizedPageUrl("/papers", new URLSearchParams("status=Real&page=999"), 1),
      "/papers?status=Real",
    );
  });
});

describe("Publication gate non-negotiable matrix", () => {
  const realSe = makePaper({
    id: "9501",
    department: "software-engineering",
    course: "Data Structures",
    examType: "Midterm",
    year: 2025,
    status: "Real",
  });
  const sampleCs = makePaper({
    id: "9502",
    department: "computer-science",
    course: "Data Structures",
    examType: "Midterm",
    year: 2025,
    status: "Sample",
  });
  const withdrawnSe = makePaper({
    id: "9503",
    department: "software-engineering",
    course: "Algorithms",
    examType: "Final",
    year: 2025,
    status: "Withdrawn",
  });

  it("enforces fail-closed gate across disabled+Real, enabled+sample, enabled+mixed, and withdrawn", () => {
    const disabledReal: SeoPolicyConfig = {
      publicIndexingEnabled: "false",
      papers: [realSe],
    };
    assert.equal(
      getIndexingDecision({ routeType: "home" }, disabledReal).indexable,
      false,
    );
    assert.deepEqual(getSitemapEntries(disabledReal), []);
    assert.equal(getRobotsTxtConfig(disabledReal).sitemap, undefined);

    const enabledSample: SeoPolicyConfig = {
      publicIndexingEnabled: "true",
      papers: [sampleCs],
    };
    assert.equal(
      getIndexingDecision({ routeType: "home" }, enabledSample).indexable,
      false,
    );
    assert.deepEqual(getSitemapEntries(enabledSample), []);

    const enabledMixed: SeoPolicyConfig = {
      publicIndexingEnabled: "true",
      papers: [realSe, sampleCs, withdrawnSe],
    };
    assert.equal(
      getIndexingDecision(
        { routeType: "department", department: "software-engineering" },
        enabledMixed,
      ).indexable,
      true,
    );
    assert.equal(
      getIndexingDecision(
        { routeType: "department", department: "computer-science" },
        enabledMixed,
      ).indexable,
      false,
    );
    assert.equal(
      getIndexingDecision(
        {
          routeType: "department",
          department: "software-engineering",
          queryParams: new URLSearchParams("year=2025"),
        },
        enabledMixed,
      ).indexable,
      false,
    );

    const sitemapUrls = getSitemapEntries(enabledMixed).map((e) => e.url);
    assert.ok(sitemapUrls.includes(`${SITE_ORIGIN}/departments/software-engineering`));
    assert.equal(
      sitemapUrls.some((u) => u.includes("computer-science")),
      false,
    );
    assert.equal(
      sitemapUrls.some((u) => u.includes("algorithms")),
      false,
    );
  });
});
