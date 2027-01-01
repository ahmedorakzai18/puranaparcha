import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  SAMPLE_PAPERS,
  UNIDENTIFIED_TEACHER,
  buildCourseSlug,
  deriveSubjects,
  getCourseNames,
  getDidYouMeanSuggestions,
  getPaperByRouteParam,
  getPaperRouteSegment,
  getVisiblePapers,
  getYearRangeLabel,
  isWithdrawnPaper,
  normalizeCourseCode,
  resolvePaperDetail,
  slugify,
  splitDepartmentsByAvailability,
  type SamplePaper,
} from "../src/lib/catalog";
import {
  filterPapers,
  getCascadingFilterOptions,
  getMatchSummary,
  getSubjectAutoFill,
  lookupSubjects,
} from "../src/lib/filters";
import {
  EMPTY_HOME_FILTER_SELECTION,
  buildHomeFilterSearchHref,
  createHomeFilterStore,
  parseHomeFilterSelection,
  resolveHomeFilterAction,
  type StorageLike,
} from "../src/lib/home-filter-store";
import {
  buildNormalizedPageUrl,
  buildPatchedResultsUrl,
  buildResultsUrl,
  getCourseExamStaticParams,
  getDepartmentExamYearStaticParams,
  parseResultsRoute,
  toFilterSelection,
  validateDeptCourseRelation,
  validateSemesterForOffering,
} from "../src/lib/paper-routes";
import {
  getAutocompleteSuggestions,
  parseSearchFilters,
  runSearch,
  suggestCorrectedQuery,
} from "../src/lib/search";

function makeFixture(overrides: Partial<SamplePaper> & { id: string }): SamplePaper {
  const course = overrides.course ?? "Sample Course";
  const courseCode = overrides.courseCode ?? null;
  const examType = overrides.examType ?? "Midterm";
  const year = overrides.year ?? 2025;
  return {
    id: overrides.id,
    legacyId: overrides.legacyId ?? `legacy-${overrides.id}`,
    slug: overrides.slug ?? slugify(`${course}-${examType}-${year}`),
    institute: overrides.institute ?? "IMSciences Peshawar",
    title: overrides.title ?? `${course} ${examType} Sample`,
    department: overrides.department ?? "software-engineering",
    courseCode,
    normalizedCourseCode: normalizeCourseCode(courseCode),
    course,
    courseSlug: overrides.courseSlug ?? buildCourseSlug(course, courseCode),
    courseAliases: overrides.courseAliases ?? [],
    semester: overrides.semester === undefined ? "Semester III" : overrides.semester,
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

function makeMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

describe("Invalid query filters", () => {
  it("flags invalid exam and year values instead of silently broadening", () => {
    const parsedExam = parseResultsRoute(
      {},
      new URLSearchParams("exam=quiz"),
      SAMPLE_PAPERS,
    );
    assert.equal(parsedExam.state.exam, null);
    assert.equal(parsedExam.invalidQueryFilters.length, 1);
    assert.deepEqual(parsedExam.invalidQueryFilters[0], {
      key: "exam",
      value: "quiz",
      reason: "invalid",
      values: ["quiz"],
    });

    const parsedYear = parseResultsRoute(
      {},
      new URLSearchParams("year=abcd"),
      SAMPLE_PAPERS,
    );
    assert.equal(parsedYear.state.year, null);
    assert.equal(parsedYear.invalidQueryFilters.length, 1);
    assert.deepEqual(parsedYear.invalidQueryFilters[0], {
      key: "year",
      value: "abcd",
      reason: "invalid",
      values: ["abcd"],
    });

    const parsedOutOfRangeYear = parseResultsRoute(
      {},
      new URLSearchParams("year=1800"),
      SAMPLE_PAPERS,
    );
    assert.equal(parsedOutOfRangeYear.invalidQueryFilters[0]?.key, "year");
    assert.equal(parsedOutOfRangeYear.invalidQueryFilters[0]?.reason, "invalid");

    const parsedBoth = parseResultsRoute(
      {},
      new URLSearchParams("exam=practical&year=202"),
      SAMPLE_PAPERS,
    );
    assert.equal(parsedBoth.invalidQueryFilters.length, 2);
    assert.deepEqual(
      parsedBoth.invalidQueryFilters.map((i) => i.key),
      ["exam", "year"],
    );
  });

  it("flags invalid dept, semester, and subject values", () => {
    const parsed = parseResultsRoute(
      {},
      new URLSearchParams("dept=astrology&semester=semester-99&subject=alchemy"),
      SAMPLE_PAPERS,
    );
    assert.deepEqual(
      parsed.invalidQueryFilters.map((i) => `${i.key}:${i.reason}`),
      ["dept:invalid", "semester:invalid", "subject:invalid"],
    );
    assert.equal(filterPapers(toFilterSelection(parsed.state), SAMPLE_PAPERS).length, 0);
  });
});

describe("Conflicting vs equivalent repeated query params", () => {
  it("accepts equivalent duplicates after normalization", () => {
    const parsed = parseResultsRoute(
      {},
      new URLSearchParams(
        "dept=software-engineering&dept=se&exam=midterm&exam=mid&exam=Midterm&semester=semester-3&semester=sem%203&subject=dsa&course=data-structures&year=2025&year=2025&teacher=none&teacher=unidentified&q=trees&q=%20trees%20",
      ),
      SAMPLE_PAPERS,
    );
    assert.equal(parsed.invalidQueryFilters.length, 0);
    assert.equal(parsed.state.department, "software-engineering");
    assert.equal(parsed.state.exam, "Midterm");
    assert.equal(parsed.state.semester, "Semester III");
    assert.equal(parsed.state.subject, "data-structures");
    assert.equal(parsed.state.year, 2025);
    assert.equal(parsed.state.teacher, UNIDENTIFIED_TEACHER);
    assert.equal(parsed.state.q, "trees");
  });

  it("rejects contradictory repeated values and mixed valid+invalid repeats", () => {
    const parsed = parseResultsRoute(
      {},
      new URLSearchParams(
        "dept=se&dept=cs&semester=semester-1&semester=semester-3&subject=ds&course=os&exam=midterm&exam=final&year=2024&year=2025&teacher=Dr.%20Ali&teacher=Dr.%20Sara&section=A&section=B&q=trees&q=graphs",
      ),
      SAMPLE_PAPERS,
    );
    assert.equal(parsed.invalidQueryFilters.length, 8);
    for (const issue of parsed.invalidQueryFilters) {
      assert.equal(issue.reason, "conflict");
    }

    const mixedExam = parseResultsRoute(
      {},
      new URLSearchParams("exam=midterm&exam=quiz"),
      SAMPLE_PAPERS,
    );
    assert.equal(mixedExam.state.exam, null);
    assert.equal(mixedExam.invalidQueryFilters.length, 1);
    assert.equal(mixedExam.invalidQueryFilters[0].reason, "conflict");

    const mixedYear = parseResultsRoute(
      {},
      new URLSearchParams("year=2025&year=invalid"),
      SAMPLE_PAPERS,
    );
    assert.equal(mixedYear.state.year, null);
    assert.equal(mixedYear.invalidQueryFilters.length, 1);
    assert.equal(mixedYear.invalidQueryFilters[0].reason, "conflict");
  });

  it("preserves path precedence over contradictory query params", () => {
    const parsed = parseResultsRoute(
      {
        department: "software-engineering",
        semester: "Semester III",
        subject: "data-structures",
        exam: "Midterm",
        year: 2025,
      },
      new URLSearchParams(
        "dept=computer-science&semester=semester-1&subject=operating-systems&exam=final&year=2024",
      ),
      SAMPLE_PAPERS,
    );
    assert.equal(parsed.invalidQueryFilters.length, 0);
    assert.equal(parsed.state.department, "software-engineering");
    assert.equal(parsed.state.semester, "Semester III");
    assert.equal(parsed.state.subject, "data-structures");
    assert.equal(parsed.state.exam, "Midterm");
    assert.equal(parsed.state.year, 2025);
  });
});

describe("Pagination normalization", () => {
  it("normalizes invalid, non-canonical, and conflicting page params", () => {
    for (const bad of ["0", "-2", "abc", "1.5", "999999999999999999999"]) {
      const parsed = parseResultsRoute({}, new URLSearchParams(`page=${bad}`));
      assert.equal(parsed.state.page, 1);
      assert.equal(parsed.pageNeedsNormalization, true);
    }

    const leadingZero = parseResultsRoute({}, new URLSearchParams("page=02"));
    assert.equal(leadingZero.state.page, 2);
    assert.equal(leadingZero.pageNeedsNormalization, true);

    const dupValid = parseResultsRoute({}, new URLSearchParams("page=2&page=2"));
    assert.equal(dupValid.state.page, 2);
    assert.equal(dupValid.pageNeedsNormalization, true);
    assert.equal(dupValid.hasPageConflict, false);

    const conflicting = parseResultsRoute(
      {},
      new URLSearchParams("page=2&page=3"),
    );
    assert.equal(conflicting.state.page, 1);
    assert.equal(conflicting.pageNeedsNormalization, true);
    assert.equal(conflicting.hasPageConflict, true);
  });

  it("builds loop-free normalized URLs while preserving filters, sort, and invalid params", () => {
    const outOfRange = buildNormalizedPageUrl(
      "/papers",
      new URLSearchParams("dept=software-engineering&sort=course&page=99"),
      1,
    );
    assert.equal(outOfRange, "/papers?dept=software-engineering&sort=course");
    assert.equal(
      buildNormalizedPageUrl("/papers", new URLSearchParams("dept=software-engineering&sort=course"), 1),
      null,
    );

    const keepsInvalid = buildNormalizedPageUrl(
      "/papers",
      new URLSearchParams("exam=quiz&page=3"),
      1,
    );
    assert.equal(keepsInvalid, "/papers?exam=quiz");

    const clampsToLastPage = buildNormalizedPageUrl(
      "/papers",
      new URLSearchParams("sort=year&page=5"),
      2,
    );
    assert.equal(clampsToLastPage, "/papers?sort=year&page=2");
    assert.equal(
      buildNormalizedPageUrl("/papers", new URLSearchParams("sort=year&page=2"), 2),
      null,
    );

    const stripsLeadingZero = buildNormalizedPageUrl(
      "/papers",
      new URLSearchParams("page=02"),
      2,
    );
    assert.equal(stripsLeadingZero, "/papers?page=2");

    const dropsExplicitOne = buildNormalizedPageUrl(
      "/papers",
      new URLSearchParams("page=1&sort=course"),
      1,
    );
    assert.equal(dropsExplicitOne, "/papers?sort=course");
  });
});

describe("Withdrawn exclusions and empty visible archive", () => {
  const activePaper = makeFixture({
    id: "9001",
    course: "Software Testing",
    courseCode: "SE-301",
    courseAliases: ["st"],
    department: "software-engineering",
    semester: "Semester III",
    year: 2025,
    examType: "Midterm",
    topics: ["unit testing", "mocking"],
    status: "Sample",
  });

  const withdrawnOnlyPaper = makeFixture({
    id: "9002",
    course: "Secret Withdrawn Course",
    courseCode: "WX-999",
    courseAliases: ["secretcourse"],
    department: "computer-science",
    semester: "Semester V",
    year: 2019,
    examType: "Final",
    topics: ["quantumphlogiston", "zephyrology"],
    status: "Withdrawn",
  });

  const mixedFixture = [activePaper, withdrawnOnlyPaper];

  it("excludes withdrawn-only courses, years, and topics from catalog and suggestions", () => {
    assert.deepEqual(getCourseNames(mixedFixture), ["Software Testing"]);
    assert.equal(getYearRangeLabel(mixedFixture), "2025");

    const subjects = deriveSubjects(mixedFixture);
    assert.equal(subjects.length, 1);
    assert.equal(subjects[0].name, "Software Testing");

    const opts = getCascadingFilterOptions({}, mixedFixture);
    assert.deepEqual(
      opts.subjects.map((s) => s.label),
      ["SE-301 — Software Testing"],
    );
    assert.deepEqual(
      opts.years.map((y) => y.value),
      [2025],
    );

    assert.equal(lookupSubjects("secret", mixedFixture).length, 0);
    assert.equal(lookupSubjects("WX999", mixedFixture).length, 0);

    const didYouMean = getDidYouMeanSuggestions("zephyrolog", 5, mixedFixture);
    assert.equal(didYouMean.includes("zephyrology"), false);
    assert.equal(
      getDidYouMeanSuggestions("Secret Withdrawn", 5, mixedFixture).includes(
        "Secret Withdrawn Course",
      ),
      false,
    );

    assert.equal(suggestCorrectedQuery("quantumphlogisto", mixedFixture), null);
    assert.equal(suggestCorrectedQuery("WX-999", mixedFixture), null);

    const ac = getAutocompleteSuggestions("secret", { papers: mixedFixture });
    assert.equal(ac.totalMatches, 0);
    assert.equal(ac.flatItems.length, 0);

    const searchResult = runSearch(
      parseSearchFilters(new URLSearchParams("q=quantumphlogiston")),
      mixedFixture,
    );
    assert.equal(searchResult.total, 0);
  });

  it("handles an empty visible archive gracefully", () => {
    const withdrawnOnlyArchive = [withdrawnOnlyPaper];
    assert.deepEqual(getVisiblePapers(withdrawnOnlyArchive), []);
    assert.deepEqual(getCourseNames(withdrawnOnlyArchive), []);
    assert.equal(getYearRangeLabel(withdrawnOnlyArchive), "No listings yet");
    assert.equal(getYearRangeLabel([]), "No listings yet");

    const opts = getCascadingFilterOptions({}, withdrawnOnlyArchive);
    assert.equal(opts.subjects.length, 0);
    assert.equal(opts.years.length, 0);
    assert.equal(opts.teachers.length, 0);
    assert.equal(opts.departments.every((d) => d.count === 0 && d.disabled), true);
    assert.equal(opts.exams.every((e) => e.count === 0 && e.disabled), true);

    const summary = getMatchSummary({}, withdrawnOnlyArchive);
    assert.equal(summary.count, 0);
    assert.equal(summary.singleMatchId, null);
    assert.equal(summary.singleMatchPath, null);

    assert.deepEqual(lookupSubjects("", withdrawnOnlyArchive), []);
    assert.deepEqual(getDidYouMeanSuggestions("zephyrolog", 5, withdrawnOnlyArchive), []);
    assert.equal(suggestCorrectedQuery("zephyrolog", withdrawnOnlyArchive), null);

    const searchRes = runSearch(parseSearchFilters(new URLSearchParams("")), withdrawnOnlyArchive);
    assert.equal(searchRes.total, 0);
    assert.equal(searchRes.totalPages, 1);
    assert.equal(searchRes.page, 1);
    assert.deepEqual(searchRes.items, []);

    const ac = getAutocompleteSuggestions("data", { papers: withdrawnOnlyArchive });
    assert.equal(
      ac.groups.some((g) => g.key === "papers" || g.key === "courses"),
      false,
    );
  });

  it("returns unavailable withdrawn detail state across route lookup forms and excludes from static params", () => {
    const withdrawnSegment = getPaperRouteSegment(withdrawnOnlyPaper);
    const activeSegment = getPaperRouteSegment(activePaper);

    // Lookup finds withdrawn record across bare ID, canonical slug, and legacy ID
    for (const param of [
      withdrawnOnlyPaper.id,
      withdrawnSegment,
      withdrawnOnlyPaper.legacyId,
    ]) {
      const found = getPaperByRouteParam(param, mixedFixture);
      assert.ok(found, `Expected lookup to locate withdrawn fixture for "${param}"`);
      assert.equal(found.id, withdrawnOnlyPaper.id);
      assert.equal(isWithdrawnPaper(found), true);

      // Detail resolution must return unavailable ("withdrawn") without redirecting to a withdrawn slug
      const detail = resolvePaperDetail(param, mixedFixture);
      assert.equal(detail.status, "withdrawn");
      if (detail.status === "withdrawn") {
        assert.equal(detail.paper.id, withdrawnOnlyPaper.id);
      }
    }

    // Active paper still resolves normally (canonical available, bare/legacy redirect)
    const activeCanonical = resolvePaperDetail(activeSegment, mixedFixture);
    assert.equal(activeCanonical.status, "available");
    const activeRedirect = resolvePaperDetail(activePaper.id, mixedFixture);
    assert.equal(activeRedirect.status, "redirect");
    if (activeRedirect.status === "redirect") {
      assert.equal(activeRedirect.canonicalPath, `/papers/${activeSegment}`);
    }
    const activeLegacyRedirect = resolvePaperDetail(activePaper.legacyId, mixedFixture);
    assert.equal(activeLegacyRedirect.status, "redirect");

    // Missing ID returns not-found
    assert.equal(resolvePaperDetail("99999", mixedFixture).status, "not-found");

    // Static params and filtered listings exclude withdrawn-only entries
    assert.deepEqual(getCourseExamStaticParams(mixedFixture), [
      { dept: "software-engineering", course: activePaper.courseSlug, exam: "midterm" },
    ]);
    assert.deepEqual(getDepartmentExamYearStaticParams(mixedFixture), [
      { dept: "software-engineering", exam: "midterm", year: "2025" },
    ]);
    assert.deepEqual(
      filterPapers({}, mixedFixture).map((p) => p.id),
      [activePaper.id],
    );

    // Production catalog default lookup continues to work
    const prodDetail = resolvePaperDetail("1001");
    assert.equal(prodDetail.status, "redirect");
    const prodPaper = getPaperByRouteParam("1001");
    assert.ok(prodPaper);
    assert.equal(
      resolvePaperDetail(getPaperRouteSegment(prodPaper)).status,
      "available",
    );
  });
});

describe("Path-based filter removal during invalid-query recovery", () => {
  it("rebuilds preferred pathname and preserves remaining invalid query params", () => {
    const courseExamParams = new URLSearchParams("year=bad");
    const courseExamParsed = parseResultsRoute(
      {
        department: "software-engineering",
        subject: "data-structures",
        exam: "Midterm",
      },
      courseExamParams,
      SAMPLE_PAPERS,
    );

    assert.equal(
      buildPatchedResultsUrl(
        courseExamParsed,
        courseExamParams,
        { exam: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering/courses/data-structures?year=bad",
    );
    assert.equal(
      buildPatchedResultsUrl(
        courseExamParsed,
        courseExamParams,
        { subject: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering/midterm?year=bad",
    );
    assert.equal(
      buildPatchedResultsUrl(
        courseExamParsed,
        courseExamParams,
        { department: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/papers?subject=data-structures&exam=midterm&year=bad",
    );
    assert.equal(
      buildPatchedResultsUrl(
        courseExamParsed,
        courseExamParams,
        { department: "computer-science", page: 1 },
        SAMPLE_PAPERS,
      ),
      "/departments/computer-science/midterm?subject=data-structures&year=bad",
    );
    // Clearing the invalid query param resumes clean canonical URL rebuilding
    assert.equal(
      buildPatchedResultsUrl(
        courseExamParsed,
        courseExamParams,
        { year: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering/courses/data-structures/midterm",
    );

    const examYearParams = new URLSearchParams("subject=nonexistent");
    const examYearParsed = parseResultsRoute(
      { department: "software-engineering", exam: "Midterm", year: 2025 },
      examYearParams,
      SAMPLE_PAPERS,
    );
    assert.equal(
      buildPatchedResultsUrl(
        examYearParsed,
        examYearParams,
        { year: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering/midterm?subject=nonexistent",
    );

    const semesterParams = new URLSearchParams("exam=quiz");
    const semesterParsed = parseResultsRoute(
      { department: "software-engineering", semester: "Semester III" },
      semesterParams,
      SAMPLE_PAPERS,
    );
    assert.equal(
      buildPatchedResultsUrl(
        semesterParsed,
        semesterParams,
        { semester: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering?exam=quiz",
    );
  });

  it("preserves conflicting repeated params and alias conflicts without resurrecting ignored query filters", () => {
    const conflictParams = new URLSearchParams("exam=midterm&exam=quiz");
    const conflictParsed = parseResultsRoute(
      { department: "software-engineering", subject: "data-structures" },
      conflictParams,
      SAMPLE_PAPERS,
    );
    assert.equal(
      buildPatchedResultsUrl(
        conflictParsed,
        conflictParams,
        { subject: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering?exam=midterm&exam=quiz",
    );

    const aliasConflictParams = new URLSearchParams("subject=ds&course=os");
    const aliasConflictParsed = parseResultsRoute(
      { department: "software-engineering", exam: "Midterm", year: 2025 },
      aliasConflictParams,
      SAMPLE_PAPERS,
    );
    assert.equal(
      buildPatchedResultsUrl(
        aliasConflictParsed,
        aliasConflictParams,
        { year: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering/midterm?subject=ds&course=os",
    );

    const overriddenDeptParams = new URLSearchParams("dept=cs&year=bad");
    const overriddenDeptParsed = parseResultsRoute(
      {
        department: "software-engineering",
        subject: "data-structures",
        exam: "Midterm",
      },
      overriddenDeptParams,
      SAMPLE_PAPERS,
    );
    assert.equal(
      buildPatchedResultsUrl(
        overriddenDeptParsed,
        overriddenDeptParams,
        { department: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/papers?subject=data-structures&exam=midterm&year=bad",
    );

    const queryOnlyParams = new URLSearchParams("dept=se&exam=midterm&year=bad");
    const queryOnlyParsed = parseResultsRoute({}, queryOnlyParams, SAMPLE_PAPERS);
    assert.equal(
      buildPatchedResultsUrl(
        queryOnlyParsed,
        queryOnlyParams,
        { exam: null, page: 1 },
        SAMPLE_PAPERS,
      ),
      "/departments/software-engineering?year=bad",
    );
  });
});

describe("Multi department-semester offerings", () => {
  const sharedA = makeFixture({
    id: "9101",
    course: "Probability and Statistics",
    courseCode: "STAT-201",
    department: "software-engineering",
    semester: "Semester II",
    examType: "Midterm",
  });
  const sharedB = makeFixture({
    id: "9102",
    course: "Probability and Statistics",
    courseCode: "STAT 201",
    department: "computer-science",
    semester: "Semester IV",
    examType: "Final",
  });
  const fixture = [sharedA, sharedB];

  it("merges shared course offerings and disables ambiguous auto-fill", () => {
    const subjects = deriveSubjects(fixture);
    assert.equal(subjects.length, 1);
    assert.equal(subjects[0].offerings.length, 2);
    assert.equal(getSubjectAutoFill("STAT201", fixture), null);

    const lookup = lookupSubjects("stat-201", fixture);
    assert.equal(lookup.length, 1);
    assert.equal(lookup[0].exactCodeMatch, true);
    assert.equal(lookup[0].autoFill, null);

    assert.ok(validateDeptCourseRelation("software-engineering", "stat201", fixture));
    assert.ok(validateDeptCourseRelation("computer-science", "stat-201", fixture));
    assert.equal(validateDeptCourseRelation("economics", "stat201", fixture), undefined);

    assert.equal(
      validateSemesterForOffering("software-engineering", "stat201", "Semester II", fixture),
      true,
    );
    assert.equal(
      validateSemesterForOffering("software-engineering", "stat201", "Semester IV", fixture),
      false,
    );

    const crossDeptUrl = buildResultsUrl({ subject: "STAT-201" }, fixture);
    assert.equal(crossDeptUrl, `/papers?subject=${subjects[0].slug}`);
  });
});

describe("URL builder/parser round trips & legacy URL compatibility", () => {
  it("round-trips representative valid filter states", () => {
    const cases = [
      { department: "software-engineering" },
      { department: "software-engineering", semester: "Semester III" },
      { department: "software-engineering", subject: "data-structures" },
      { department: "software-engineering", subject: "data-structures", exam: "Midterm" as const },
      { department: "software-engineering", exam: "Final" as const, year: 2025 },
      { subject: "operating-systems", exam: "Midterm" as const, sort: "course" as const, page: 2 },
      { q: "graphs", exam: "Final" as const, sort: "year" as const },
    ];

    for (const input of cases) {
      const built = buildResultsUrl(input, SAMPLE_PAPERS);
      const [pathname, qs = ""] = built.split("?");
      const params = new URLSearchParams(qs);
      const segments = pathname.split("/").filter(Boolean);

      const pathFilters: Parameters<typeof parseResultsRoute>[0] = {};
      if (segments[0] === "departments" && segments[1]) {
        pathFilters.department = segments[1];
        if (segments[2] === "semesters" && segments[3]) {
          pathFilters.semester = segments[3];
        } else if (segments[2] === "courses" && segments[3]) {
          pathFilters.subject = segments[3];
          if (segments[4]) pathFilters.exam = segments[4] === "midterm" ? "Midterm" : "Final";
        } else if (segments[2] === "midterm" || segments[2] === "final") {
          pathFilters.exam = segments[2] === "midterm" ? "Midterm" : "Final";
          if (segments[3]) pathFilters.year = Number(segments[3]);
        }
      }

      const parsed = parseResultsRoute(pathFilters, params, SAMPLE_PAPERS);
      assert.equal(parsed.invalidQueryFilters.length, 0, `Unexpected invalid filters for ${built}`);
      if (input.department) assert.equal(parsed.state.department, input.department);
      if (input.semester) assert.equal(parsed.state.semester, input.semester);
      if (input.subject) assert.equal(parsed.state.subject, input.subject);
      if (input.exam) assert.equal(parsed.state.exam, input.exam);
      if (input.year) assert.equal(parsed.state.year, input.year);
      if (input.q) assert.equal(parsed.state.q, input.q);
      if (input.sort) assert.equal(parsed.state.sort, input.sort);
      if (input.page) assert.equal(parsed.state.page, input.page);
    }
  });

  it("supports legacy query aliases without flagging errors", () => {
    const parsed = parseResultsRoute(
      {},
      new URLSearchParams("dept=se&course=dsa&exam=mid&semester=sem%203&teacher=none"),
      SAMPLE_PAPERS,
    );
    assert.equal(parsed.invalidQueryFilters.length, 0);
    assert.equal(parsed.state.department, "software-engineering");
    assert.equal(parsed.state.subject, "data-structures");
    assert.equal(parsed.state.exam, "Midterm");
    assert.equal(parsed.state.semester, "Semester III");
    assert.equal(parsed.state.teacher, UNIDENTIFIED_TEACHER);
  });
});

describe("Single-match and zero-match summaries", () => {
  it("reports single-match direct navigation path and zero-match cleanly", () => {
    const single = getMatchSummary(
      {
        department: "software-engineering",
        subject: "data-structures",
        exam: "Midterm",
        year: 2025,
      },
      SAMPLE_PAPERS,
    );
    assert.equal(single.count, 1);
    assert.equal(single.singleMatchId, "1003");
    assert.ok(single.singleMatchPath?.startsWith("/papers/1003-"));

    const zero = getMatchSummary(
      {
        department: "software-engineering",
        subject: "data-structures",
        exam: "Midterm",
        year: 2024,
      },
      SAMPLE_PAPERS,
    );
    assert.equal(zero.count, 0);
    assert.equal(zero.singleMatchId, null);
    assert.equal(zero.singleMatchPath, null);
  });
});

describe("Storage-independent homepage filter store", () => {
  it("works when sessionStorage is unavailable or throws on access", () => {
    const unavailableStore = createHomeFilterStore(() => null);
    assert.equal(unavailableStore.getServerSnapshot(), "");
    assert.equal(unavailableStore.getSnapshot(), "");
    unavailableStore.write({ department: "software-engineering", exam: "Midterm" });
    assert.equal(
      parseHomeFilterSelection(unavailableStore.getSnapshot()).department,
      "software-engineering",
    );
    unavailableStore.clear();
    assert.deepEqual(
      parseHomeFilterSelection(unavailableStore.getSnapshot()),
      EMPTY_HOME_FILTER_SELECTION,
    );

    const throwingAccessor = createHomeFilterStore(() => {
      throw new Error("SecurityError: blocked");
    });
    throwingAccessor.write({ subject: "data-structures" });
    assert.equal(
      parseHomeFilterSelection(throwingAccessor.getSnapshot()).subject,
      "data-structures",
    );
    throwingAccessor.clear();
    assert.equal(throwingAccessor.getSnapshot(), "");
  });

  it("works when getItem, setItem, and removeItem all throw", () => {
    const brokenStorage: StorageLike = {
      getItem() {
        throw new Error("read denied");
      },
      setItem() {
        throw new Error("QuotaExceededError");
      },
      removeItem() {
        throw new Error("remove denied");
      },
    };
    const store = createHomeFilterStore(() => brokenStorage);
    assert.equal(store.getSnapshot(), "");

    let notifications = 0;
    const unsubscribe = store.subscribe(() => {
      notifications += 1;
    });
    store.write({ department: "software-engineering", year: 2025 });
    assert.equal(notifications, 1);
    const parsed = parseHomeFilterSelection(store.getSnapshot());
    assert.equal(parsed.department, "software-engineering");
    assert.equal(parsed.year, 2025);

    store.clear();
    assert.equal(notifications, 2);
    assert.equal(store.getSnapshot(), "");
    unsubscribe();
  });

  it("handles corrupted and invalid stored JSON safely", () => {
    for (const bad of ["{not-json", "null", "[1,2,3]", "42"]) {
      const storage = makeMemoryStorage({ "purana-parcha-home-filters": bad });
      const store = createHomeFilterStore(() => storage);
      assert.equal(store.getSnapshot(), "");
      assert.equal(storage.getItem("purana-parcha-home-filters"), null);
    }

    const sanitized = parseHomeFilterSelection(
      JSON.stringify({
        department: " software-engineering ",
        exam: "Quiz",
        year: "2025",
      }),
    );
    assert.equal(sanitized.department, "software-engineering");
    assert.equal(sanitized.exam, null);
    assert.equal(sanitized.year, null);
  });

  it("persists and restores valid state when sessionStorage works", () => {
    const storage = makeMemoryStorage();
    const storeA = createHomeFilterStore(() => storage);
    storeA.write({
      department: "software-engineering",
      semester: "Semester III",
      exam: "Final",
      year: 2025,
    });

    const storeB = createHomeFilterStore(() => storage);
    const restored = parseHomeFilterSelection(storeB.getSnapshot());
    assert.equal(restored.department, "software-engineering");
    assert.equal(restored.semester, "Semester III");
    assert.equal(restored.exam, "Final");
    assert.equal(restored.year, 2025);

    storeB.clear();
    assert.equal(storage.getItem("purana-parcha-home-filters"), null);
  });
});

function findRepoRootForRegression(): string {
  const candidates = [process.cwd(), __dirname];
  for (const start of candidates) {
    let dir = start;
    while (true) {
      if (
        fs.existsSync(path.join(dir, "package.json")) &&
        fs.existsSync(path.join(dir, "src", "components", "home-filter-card.tsx"))
      ) {
        return dir;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Error("Could not locate repository root");
}

describe("Revision 1 & 1.1 regression tests (R1)", () => {
  it("preserves typed subject query in HomeFilterCard action resolution and only shows Browse all when empty", () => {
    // Truly empty -> Browse all
    assert.deepEqual(
      resolveHomeFilterAction({
        selection: EMPTY_HOME_FILTER_SELECTION,
        typedSubject: "   ",
        matchCount: 16,
        singleMatchPath: null,
        resultsHref: "/papers",
      }),
      {
        kind: "browse-all",
        href: "/papers",
        label: "Browse all",
        disabled: false,
      },
    );

    // Typed subject alone (with matches) -> never Browse all, routes to /search preserving query
    const typedWithMatches = resolveHomeFilterAction({
      selection: EMPTY_HOME_FILTER_SELECTION,
      typedSubject: "  Compiler ",
      matchCount: 1,
      singleMatchPath: null,
      resultsHref: "/papers",
    });
    assert.equal(typedWithMatches.kind, "search");
    assert.equal(typedWithMatches.href, "/search?q=Compiler");
    assert.equal(typedWithMatches.label, "Search 1 paper");
    assert.equal(typedWithMatches.disabled, false);

    // Typed subject with 0 matches -> still enabled for search recovery
    const typedZeroMatches = resolveHomeFilterAction({
      selection: EMPTY_HOME_FILTER_SELECTION,
      typedSubject: "quantum-xyz",
      matchCount: 0,
      singleMatchPath: null,
      resultsHref: "/papers",
    });
    assert.equal(typedZeroMatches.kind, "search");
    assert.equal(typedZeroMatches.href, "/search?q=quantum-xyz");
    assert.equal(typedZeroMatches.label, 'Search "quantum-xyz"');
    assert.equal(typedZeroMatches.disabled, false);

    // Typed subject preserves all other active filters in /search URL
    const hrefWithFilters = buildHomeFilterSearchHref(
      {
        department: "software-engineering",
        semester: "Semester III",
        exam: "Midterm",
        year: 2025,
        teacher: "Dr. Ali",
      },
      "Operating Systems",
    );
    assert.equal(
      hrefWithFilters,
      "/search?q=Operating+Systems&dept=software-engineering&exam=Midterm&year=2025&semester=Semester+III&teacher=Dr.+Ali",
    );

    // Active filter without typed subject still follows standard states
    assert.deepEqual(
      resolveHomeFilterAction({
        selection: { ...EMPTY_HOME_FILTER_SELECTION, department: "computer-science" },
        typedSubject: "",
        matchCount: 0,
        singleMatchPath: null,
        resultsHref: "/departments/computer-science",
      }),
      {
        kind: "empty-filters",
        href: null,
        label: "Show 0 papers",
        disabled: true,
      },
    );
    assert.deepEqual(
      resolveHomeFilterAction({
        selection: { ...EMPTY_HOME_FILTER_SELECTION, department: "psychology" },
        typedSubject: "",
        matchCount: 1,
        singleMatchPath: "/papers/10005-sample",
        resultsHref: "/departments/psychology",
      }),
      {
        kind: "results",
        href: "/departments/psychology",
        label: "Show 1 paper",
        disabled: false,
      },
    );
  });

  it("never discards typed subject input on blur, Escape, or filter changes and keeps CTA in-flow", () => {
    const repoRoot = findRepoRootForRegression();
    const cardSource = fs.readFileSync(
      path.join(repoRoot, "src", "components", "home-filter-card.tsx"),
      "utf8",
    );

    // Only handleReset should call setSubjectInput(null); handleSelectSubject sets null on explicit selection.
    const setNullMatches = cardSource.match(/setSubjectInput\(null\)/g) ?? [];
    assert.equal(
      setNullMatches.length,
      2,
      "setSubjectInput(null) should only appear in handleSelectSubject and handleReset",
    );
    // Focus must not clear selected subject label into ""
    assert.equal(
      /onFocus=\{\(\) => \{[^}]*setSubjectInput/.test(cardSource),
      false,
    );
    // R1: no sticky bottom CTA overlay on mobile
    assert.equal(cardSource.includes("sticky bottom-0"), false);
    // Offers search recovery link when user types a subject query
    assert.equal(cardSource.includes("Search all papers for"), true);
    assert.equal(cardSource.includes("searchRecoveryHref"), true);
  });

  it("handles offline Saved open clicks and offline errors without generic error text", () => {
    const repoRoot = findRepoRootForRegression();
    const savedSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "saved", "saved-list.tsx"),
      "utf8",
    );
    assert.equal(savedSource.includes("handleOpenSaved"), true);
    assert.equal(savedSource.includes("offlineOpenTitle"), true);
    assert.equal(savedSource.includes("event.preventDefault()"), true);
    assert.equal(savedSource.includes("not cached offline"), true);
    assert.equal(
      (savedSource.match(/handleOpenSaved\(event, paper\.title\)/g) ?? []).length,
      2,
      "Both title link and Open button on Saved listings must intercept offline clicks",
    );

    const offlineSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "offline", "offline-client.tsx"),
      "utf8",
    );
    assert.equal(offlineSource.includes('<a\n          href="/saved"') || offlineSource.includes('<a href="/saved"'), true);
    assert.equal(offlineSource.includes("not cached offline"), true);

    const errorSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "error.tsx"),
      "utf8",
    );
    assert.equal(errorSource.includes("isOffline"), true);
    assert.equal(errorSource.includes("currently offline"), true);
    assert.equal(errorSource.includes("not cached offline"), true);
  });

  it("shows query-specific empty message on /search", () => {
    const repoRoot = findRepoRootForRegression();
    const searchSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "search", "search-client.tsx"),
      "utf8",
    );
    assert.equal(
      searchSource.includes('`No papers found for "${filters.q}"`'),
      true,
    );
    assert.equal(
      searchSource.includes('`No papers found for "${highlightTerm}"`'),
      true,
    );
    assert.equal(
      searchSource.includes('"No listings match your selected filters"'),
      true,
    );
  });

  it("keeps empty department recovery before filters in real DOM order with no CSS order reversal", () => {
    const repoRoot = findRepoRootForRegression();
    const browserSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "papers-browser.tsx"),
      "utf8",
    );

    // No CSS order-* hacks reversing DOM vs visual focus sequence
    assert.equal(/\border-[12]\b/.test(browserSource), false);
    assert.equal(browserSource.includes("lg:order-1"), false);
    assert.equal(browserSource.includes("lg:order-2"), false);

    // Empty department layout renders resultsSection -> chipsSection -> filterRail in DOM order
    const emptyBranchMatch = browserSource.match(
      /isEmptyDepartment\s*\?\s*\(([\s\S]*?)\)\s*:\s*\(/,
    );
    assert.ok(emptyBranchMatch, "Expected isEmptyDepartment branch in PapersBrowser");
    const emptyBranch = emptyBranchMatch[1];
    const resultsIdx = emptyBranch.indexOf("{resultsSection}");
    const chipsIdx = emptyBranch.indexOf("{chipsSection}");
    const filterIdx = emptyBranch.indexOf("{filterRail}");
    assert.ok(resultsIdx >= 0 && chipsIdx >= 0 && filterIdx >= 0);
    assert.equal(
      resultsIdx < chipsIdx && chipsIdx < filterIdx,
      true,
      "Expected DOM order: resultsSection -> chipsSection -> filterRail",
    );
  });
});

describe("Revision 2 regression tests (R2)", () => {
  it("splits populated departments first (count desc) and empty departments separately", () => {
    const fixture = [
      makeFixture({ id: "9201", department: "english", status: "Real" }),
      makeFixture({ id: "9202", department: "software-engineering", status: "Real" }),
      makeFixture({ id: "9203", department: "software-engineering", status: "Real" }),
      makeFixture({ id: "9204", department: "computer-science", status: "Withdrawn" }),
    ];
    const { populated, empty } = splitDepartmentsByAvailability(fixture);

    assert.deepEqual(
      populated.map((entry) => [entry.department.slug, entry.counts.visible]),
      [
        ["software-engineering", 2],
        ["english", 1],
      ],
    );
    assert.equal(
      empty.some((entry) => entry.department.slug === "computer-science"),
      true,
      "Withdrawn-only department must be classified as empty",
    );
    assert.equal(
      empty.some((entry) => entry.department.slug === "software-engineering"),
      false,
    );
  });

  it("centers homepage subject search first and collapses empty departments with request link", () => {
    const repoRoot = findRepoRootForRegression();
    const homeSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "page.tsx"),
      "utf8",
    );
    const cardSource = fs.readFileSync(
      path.join(repoRoot, "src", "components", "home-filter-card.tsx"),
      "utf8",
    );

    assert.equal(homeSource.includes("lg:grid-cols-[280px_minmax(0,1fr)]"), false);
    assert.equal(homeSource.includes("splitDepartmentsByAvailability"), true);
    assert.equal(homeSource.includes("<details"), true);
    assert.equal(homeSource.includes('href="/request"'), true);

    // Subject control appears before Department, Semester, and Exam on homepage
    const subjectIdx = cardSource.indexOf("htmlFor={subjectId}");
    const deptIdx = cardSource.indexOf("htmlFor={deptId}");
    const semIdx = cardSource.indexOf("htmlFor={semesterId}");
    const examIdx = cardSource.indexOf("htmlFor={examId}");
    assert.ok(subjectIdx > 0 && deptIdx > 0 && semIdx > 0 && examIdx > 0);
    assert.equal(
      subjectIdx < deptIdx && deptIdx < semIdx && semIdx < examIdx,
      true,
    );
  });

  it("places /papers results above department directory, keeps desktop rail, and collapses mobile filters", () => {
    const repoRoot = findRepoRootForRegression();
    const browserSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "papers-browser.tsx"),
      "utf8",
    );

    assert.equal(browserSource.includes("lg:grid-cols-[280px_minmax(0,1fr)]"), true);
    assert.equal(browserSource.includes("Filters (${activeFilterCount} active)"), true);
    assert.equal(browserSource.includes("splitDepartmentsByAvailability"), true);
    assert.equal(browserSource.includes("<details"), true);
    assert.equal(browserSource.includes('href="/request"'), true);

    const normalBranch = browserSource.slice(browserSource.indexOf("lg:grid-cols-[280px_minmax(0,1fr)]"));
    const resultsIdx = normalBranch.indexOf("{resultsSection}");
    const deptDirIdx = normalBranch.indexOf("showDeptDirectoryNow &&");
    assert.ok(resultsIdx >= 0 && deptDirIdx >= 0);
    assert.equal(resultsIdx < deptDirIdx, true);
  });

  it("collapses /search mobile filters, hides Status facet, preserves chips, and ships CLS skeleton shell", () => {
    const repoRoot = findRepoRootForRegression();
    const searchClientSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "search", "search-client.tsx"),
      "utf8",
    );
    const searchPageSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "search", "page.tsx"),
      "utf8",
    );

    assert.equal(searchClientSource.includes("lg:grid-cols-[280px_minmax(0,1fr)]"), true);
    assert.equal(searchClientSource.includes("Filters (${activeFilterCount} active)"), true);
    assert.equal(searchClientSource.includes("<legend className=\"text-xs font-semibold text-ink\">Status</legend>"), false);
    // Chips stay outside the collapsible filter panel
    const chipsIdx = searchClientSource.indexOf('aria-label="Active search filters"');
    const panelIdx = searchClientSource.indexOf('id="search-filters-panel"');
    assert.ok(chipsIdx >= 0 && panelIdx >= 0);
    assert.equal(chipsIdx < panelIdx, true);

    // Search fallback is a layout-matched skeleton shell, not a plain text box
    assert.equal(searchPageSource.includes("animate-pulse"), true);
    assert.equal(searchPageSource.includes("lg:grid-cols-[280px_minmax(0,1fr)]"), true);
    assert.equal(searchPageSource.includes("or status"), false);
  });
});
