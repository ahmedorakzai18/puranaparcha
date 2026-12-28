import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEPARTMENTS,
  LIVE_URL,
  SAMPLE_PAPERS,
  buildCourseSlug,
  getAttachmentState,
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
  matchesInvalidSearchKey,
  parseSearchFilters,
  removeInvalidSearchFilterHref,
  runSearch,
} from "../src/lib/search";
import {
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

describe("Step 5A.1 Item 1: Invalid subject/course removal strips both params", () => {
  it("strips course= and subject= symmetrically on /search and preserves other filters", () => {
    assert.equal(matchesInvalidSearchKey("course", "subject"), true);
    assert.equal(matchesInvalidSearchKey("subject", "course"), true);
    assert.equal(matchesInvalidSearchKey("COURSE", "subject"), true);
    assert.equal(matchesInvalidSearchKey("SUBJECT", "course"), true);
    assert.equal(matchesInvalidSearchKey("year", "subject"), false);

    // Single invalid course param
    const singleCourse = new URLSearchParams("course=not-a-course");
    assert.equal(removeInvalidSearchFilterHref(singleCourse, "subject"), "/search");
    assert.equal(removeInvalidSearchFilterHref(singleCourse, "course"), "/search");

    // Single invalid subject param
    const singleSubject = new URLSearchParams("subject=not-a-course");
    assert.equal(removeInvalidSearchFilterHref(singleSubject, "subject"), "/search");

    // Both course and subject present (including uppercase + valid alias + page)
    const bothParams = new URLSearchParams(
      "course=not-a-course&subject=also-bad&year=2025&exam=Midterm&page=2",
    );
    const cleaned = removeInvalidSearchFilterHref(bothParams, "subject");
    assert.equal(cleaned, "/search?year=2025&exam=Midterm");

    const cleanedUrl = new URL(cleaned, LIVE_URL);
    assert.equal(cleanedUrl.searchParams.has("subject"), false);
    assert.equal(cleanedUrl.searchParams.has("course"), false);
    assert.equal(cleanedUrl.searchParams.has("page"), false);
    const reparsed = parseSearchFilters(cleanedUrl.searchParams, SAMPLE_PAPERS);
    assert.equal(reparsed.invalidFilters, undefined);
    assert.deepEqual(reparsed.year, [2025]);
    assert.deepEqual(reparsed.exam, ["Midterm"]);
    assert.ok(runSearch(reparsed, SAMPLE_PAPERS).total > 0);

    // Mixed valid subject + invalid course (uppercase keys)
    const mixed = new URLSearchParams(
      "COURSE=not-a-course&SUBJECT=data-structures&year=2025",
    );
    const mixedCleaned = removeInvalidSearchFilterHref(mixed, "subject");
    assert.equal(mixedCleaned, "/search?year=2025");
    assert.equal(
      parseSearchFilters(
        new URL(mixedCleaned, LIVE_URL).searchParams,
        SAMPLE_PAPERS,
      ).invalidFilters,
      undefined,
    );
  });

  it("strips both course= and subject= on /papers surface while preserving valid and other invalid filters", () => {
    const bothValidOther = new URLSearchParams(
      "course=not-a-course&subject=also-bad&year=2025&exam=midterm&page=2",
    );
    const parsedBoth = parseResultsRoute({}, bothValidOther, SAMPLE_PAPERS);
    const removedBoth = buildPatchedResultsUrl(
      parsedBoth,
      bothValidOther,
      { subject: null, page: 1 },
      SAMPLE_PAPERS,
    );
    assert.equal(removedBoth, "/papers?exam=midterm&year=2025");
    const reparsedBoth = parseResultsRoute(
      {},
      new URL(removedBoth, LIVE_URL).searchParams,
      SAMPLE_PAPERS,
    );
    assert.equal(reparsedBoth.invalidQueryFilters.length, 0);
    assert.ok(
      applyResultsFilterAndSort(
        reparsedBoth.state,
        SAMPLE_PAPERS,
        reparsedBoth.invalidQueryFilters,
      ).sorted.length > 0,
    );

    const withOtherInvalid = new URLSearchParams(
      "course=not-a-course&subject=also-bad&year=badyear&exam=midterm",
    );
    const parsedOther = parseResultsRoute({}, withOtherInvalid, SAMPLE_PAPERS);
    const removedSubjectOnly = buildPatchedResultsUrl(
      parsedOther,
      withOtherInvalid,
      { subject: null, page: 1 },
      SAMPLE_PAPERS,
    );
    const otherUrl = new URL(removedSubjectOnly, LIVE_URL);
    assert.equal(otherUrl.searchParams.has("subject"), false);
    assert.equal(otherUrl.searchParams.has("course"), false);
    assert.equal(otherUrl.searchParams.get("exam"), "midterm");
    assert.equal(otherUrl.searchParams.get("year"), "badyear");
  });
});

describe("Step 5A.1 Item 2: File reference strips/rejects query and hash before nav check", () => {
  it("rejects relative and encoded query/hash navigation paths identically to same-origin absolute URLs", () => {
    const rejectedRefs = [
      "/help?x=1",
      "/help#top",
      "/help?x=1#top",
      "/help%3Fx=1",
      "/help%23top",
      "/?x=1",
      "/#top",
      `${LIVE_URL}/help?x=1`,
      `${LIVE_URL}/help#top`,
      `${LIVE_URL}/?x=1`,
      `${LIVE_URL}/#top`,
    ];
    for (const ref of rejectedRefs) {
      assert.equal(isValidFileReference(ref), false, `Must reject: ${ref}`);
    }

    // Consistent acceptance for syntactically valid document path with/without query/hash
    assert.equal(isValidFileReference("/files/demo.pdf"), true);
    assert.equal(isValidFileReference("/files/demo.pdf?v=1"), true);
    assert.equal(isValidFileReference("/files/demo.pdf#page=1"), true);
    assert.equal(
      isValidFileReference(`${LIVE_URL}/files/demo.pdf?v=1`),
      true,
    );
  });

  it("fails closed for Real pointing to /help?x=1 or /help#top, and for Sample/Withdrawn papers", () => {
    for (const badRef of ["/help?x=1", "/help#top"]) {
      const badReal = makePaper({
        id: "5101",
        status: "Real",
        attachment: { state: "available", reference: badRef },
        fileStatus: "PDF attached",
      });
      assert.equal(hasAttachedFile(badReal), false);
      assert.equal(getAttachmentState(badReal), "unavailable");
    }

    const validRef = "/files/demo.pdf?v=1";
    const sample = makePaper({
      id: "5102",
      status: "Sample",
      attachment: { state: "available", reference: validRef },
    });
    const withdrawn = makePaper({
      id: "5103",
      status: "Withdrawn",
      attachment: { state: "available", reference: validRef },
    });
    assert.equal(hasAttachedFile(sample), false);
    assert.equal(getAttachmentState(sample), "none");
    assert.equal(hasAttachedFile(withdrawn), false);
    assert.equal(getAttachmentState(withdrawn), "unavailable");
  });
});

describe("Step 5A.1 Item 3: Distinct empty-state headings and paragraphs", () => {
  it("does not repeat the semester zero-results sentence across heading and paragraph", () => {
    const cases: Array<{
      label: string;
      path: { department?: string; semester?: string; subject?: string; exam?: "Midterm" | "Final" };
      query: string;
      papers?: readonly SamplePaper[];
    }> = [
      {
        label: "semester-1?year=2024",
        path: { department: "software-engineering", semester: "semester-1" },
        query: "year=2024",
      },
      {
        label: "semester-1 (no year)",
        path: { department: "software-engineering", semester: "semester-1" },
        query: "",
      },
      {
        label: "semester-1 + subject",
        path: {
          department: "software-engineering",
          semester: "semester-1",
          subject: "data-structures",
        },
        query: "",
      },
      {
        label: "semester-1 + exam",
        path: {
          department: "software-engineering",
          semester: "semester-1",
          exam: "Midterm",
        },
        query: "",
      },
      {
        label: "semester-1 only",
        path: { semester: "semester-1" },
        query: "",
      },
      {
        label: "empty archive",
        path: {},
        query: "",
        papers: [],
      },
      {
        label: "status=Real unavailable",
        path: {},
        query: "status=Real",
      },
      {
        label: "filtered-empty with year",
        path: {
          department: "software-engineering",
          subject: "data-structures",
          exam: "Midterm",
        },
        query: "year=2024",
      },
      {
        label: "filtered-empty sample year",
        path: {},
        query: "status=Sample&year=2023",
      },
    ];

    for (const item of cases) {
      const sourcePapers = item.papers ?? SAMPLE_PAPERS;
      const parsed = parseResultsRoute(
        item.path,
        new URLSearchParams(item.query),
        sourcePapers,
      );
      const analysis = analyzeZeroResults(
        parsed.state,
        sourcePapers,
        parsed.invalidQueryFilters,
      );
      assert.ok(analysis.heading.length > 0, `${item.label}: heading non-empty`);
      assert.ok(analysis.message.length > 0, `${item.label}: message non-empty`);
      assert.equal(
        analysis.message.toLowerCase().includes(analysis.heading.toLowerCase()),
        false,
        `${item.label}: message must not repeat heading ("${analysis.heading}" in "${analysis.message}")`,
      );
    }

    // Specific regression check for semester-1?year=2024
    const semParsed = parseResultsRoute(
      { department: "software-engineering", semester: "semester-1" },
      new URLSearchParams("year=2024"),
      SAMPLE_PAPERS,
    );
    const semAnalysis = analyzeZeroResults(
      semParsed.state,
      SAMPLE_PAPERS,
      semParsed.invalidQueryFilters,
    );
    assert.equal(semAnalysis.heading, "Nothing in this semester yet");
    assert.match(
      semAnalysis.message,
      /No listings have been added for Semester I in Software Engineering yet\./,
    );
    assert.match(
      semAnalysis.message,
      /Semester III has 2 sample listings matching your selected filters\./,
    );
    assert.equal(
      /No listings for Semester I in Software Engineering yet/i.test(
        semAnalysis.heading,
      ),
      false,
    );
  });
});

describe("Step 5A.1 Gate spot-check", () => {
  it("keeps archive sample-only, indexing closed, sitemap empty, and robots clean", () => {
    const counts = getPaperStatusCounts(SAMPLE_PAPERS);
    assert.equal(counts.real, 0);
    assert.equal(counts.sample, 12);
    assert.equal(DEPARTMENTS.length, 13);

    const disabled: SeoPolicyConfig = {
      publicIndexingEnabled: "false",
      papers: SAMPLE_PAPERS,
    };
    assert.equal(getIndexingDecision({ routeType: "home" }, disabled).indexable, false);
    assert.equal(getSitemapEntries(disabled).length, 0);
    assert.equal(getRobotsTxtConfig(disabled).sitemap, undefined);

    const enabled: SeoPolicyConfig = {
      publicIndexingEnabled: "true",
      papers: SAMPLE_PAPERS,
    };
    assert.equal(getIndexingDecision({ routeType: "home" }, enabled).indexable, false);
    assert.equal(getSitemapEntries(enabled).length, 0);
    assert.equal(getRobotsTxtConfig(enabled).sitemap, undefined);
  });
});
