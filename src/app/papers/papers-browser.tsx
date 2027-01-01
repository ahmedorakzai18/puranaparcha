"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import Breadcrumbs, { type BreadcrumbItem } from "@/components/breadcrumbs";
import {
  GUIDED_LIST_CLASS,
  GUIDED_ROW_LINK_CLASS,
} from "@/components/guided-step-shell";
import PaperRow from "@/components/paper-row";
import {
  DEPARTMENTS,
  SAMPLE_PAPERS,
  STANDARD_SEMESTERS,
  UNIDENTIFIED_TEACHER,
  formatAvailabilitySummary,
  formatCourseHeading,
  formatMatchCountLabel,
  formatSemester,
  formatShortCountLabel,
  getCoursesForDepartmentAndSemester,
  getDepartmentBySlug,
  getDepartmentExamPath,
  getDepartmentPath,
  getPaperStatusCounts,
  getSemesterByValue,
  getSemesterPath,
  getVisiblePapers,
  getYearRangeLabel,
  splitDepartmentsByAvailability,
  type ExamType,
  type PublicPaper,
  type SamplePaper,
} from "@/lib/catalog";
import {
  getCascadingFilterOptions,
  type FilterSelection,
} from "@/lib/filters";
import {
  analyzeZeroResults,
  applyResultsFilterAndSort,
  buildNormalizedPageUrl,
  buildPatchedResultsUrl,
  buildResultsUrl,
  getCrossDepartmentSubjectUrl,
  getDepartmentCourseExamUrl,
  getDepartmentCourseUrl,
  getValidDepartmentCourseExamUrl,
  getValidDepartmentCourseUrl,
  normalizePagination,
  parseResultsRoute,
  toFilterSelection,
  validateDeptCourseRelation,
  validateSubjectParam,
  type InvalidQueryFilter,
  type InvalidQueryFilterKey,
  type PaperRouteState,
  type PathFilterInput,
} from "@/lib/paper-routes";
import { PAGE_SIZE, scorePaperForQuery, type SearchSort } from "@/lib/search";
import { useStudyPreferences } from "@/lib/study-preferences";

type PapersBrowserProps = {
  papers?: readonly PublicPaper[];
  pathFilters?: PathFilterInput;
  pageSize?: number;
  showDepartmentDirectory?: boolean;
  showSemesterLinks?: boolean;
  showSubjectLinks?: boolean;
};

type ChipItem = {
  key: keyof PaperRouteState;
  label: string;
  removeLabel: string;
};

function countWithoutKey(
  state: PaperRouteState,
  key: keyof PaperRouteState,
  papers: readonly SamplePaper[],
): number {
  const next: PaperRouteState = {
    ...state,
    [key]: key === "q" ? "" : null,
  };
  return applyResultsFilterAndSort(next, papers).matched.length;
}

function queryKeyToStateKey(
  key: InvalidQueryFilterKey,
): keyof PaperRouteState {
  return key === "dept" ? "department" : key;
}

function formatInvalidFilterLabel(item: InvalidQueryFilter): string {
  if (item.reason === "conflict") {
    return `Conflicting ${item.key}: ${item.values.map((v) => `"${v}"`).join(" vs ")}`;
  }
  return `Invalid ${item.key}: "${item.value}"`;
}

export default function PapersBrowser({
  papers,
  pathFilters = {},
  pageSize = PAGE_SIZE,
  showDepartmentDirectory = false,
  showSemesterLinks = false,
  showSubjectLinks = false,
}: PapersBrowserProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const baseId = useId();
  const deptSelectId = `${baseId}-dept`;
  const semesterSelectId = `${baseId}-semester`;
  const subjectSelectId = `${baseId}-subject`;
  const examSelectId = `${baseId}-exam`;
  const yearSelectId = `${baseId}-year`;
  const yearPanelId = `${baseId}-year-panel`;
  const teacherSelectId = `${baseId}-teacher`;
  const teacherPanelId = `${baseId}-teacher-panel`;
  const filterPanelId = `${baseId}-filters-panel`;
  const sortSelectId = `${baseId}-sort`;
  const [yearOpenToggle, setYearOpenToggle] = useState<boolean | null>(null);
  const [teacherOpenToggle, setTeacherOpenToggle] = useState<boolean | null>(
    null,
  );
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const {
    preferences,
    isHydrated: prefsHydrated,
    hasPreferences,
    savePreferences,
    clearPreferences,
  } = useStudyPreferences();

  const visiblePapers = useMemo(
    () => getVisiblePapers(papers ?? SAMPLE_PAPERS),
    [papers],
  );

  const parsed = useMemo(
    () => parseResultsRoute(pathFilters, searchParams, visiblePapers),
    [pathFilters, searchParams, visiblePapers],
  );
  const { state, invalidQueryFilters } = parsed;
  const hasInvalidFilters = invalidQueryFilters.length > 0;
  const invalidKeySet = useMemo(
    () => new Set<InvalidQueryFilterKey>(invalidQueryFilters.map((i) => i.key)),
    [invalidQueryFilters],
  );

  const activeDepartment = state.department
    ? getDepartmentBySlug(state.department)
    : undefined;
  const activeSubject = useMemo(
    () =>
      state.subject
        ? validateSubjectParam(state.subject, visiblePapers)
        : undefined,
    [state.subject, visiblePapers],
  );
  const activeSemesterDef = state.semester
    ? getSemesterByValue(state.semester)
    : undefined;

  // Pool narrowed by q (if present) so cascading facet counts stay honest with q too.
  const queryPool = useMemo(() => {
    if (!state.q) return visiblePapers;
    return visiblePapers.filter(
      (paper) => scorePaperForQuery(paper, state.q).matched,
    );
  }, [state.q, visiblePapers]);

  const filterSelection: FilterSelection = useMemo(
    () => toFilterSelection(state),
    [state],
  );

  const options = useMemo(
    () => getCascadingFilterOptions(filterSelection, queryPool),
    [filterSelection, queryPool],
  );

  const { sorted: sortedItems } = useMemo(
    () => applyResultsFilterAndSort(state, visiblePapers, invalidQueryFilters),
    [state, visiblePapers, invalidQueryFilters],
  );

  const pagination = useMemo(
    () => normalizePagination(sortedItems.length, state.page, pageSize),
    [sortedItems.length, state.page, pageSize],
  );
  const { totalItems: total, totalPages, safePage, startIndex } = pagination;
  const pageItems = sortedItems.slice(startIndex, startIndex + pageSize);

  const normalizedPageUrl = useMemo(
    () => buildNormalizedPageUrl(pathname, searchParams, safePage),
    [pathname, searchParams, safePage],
  );

  useEffect(() => {
    if (normalizedPageUrl) {
      router.replace(normalizedPageUrl, { scroll: false });
    }
  }, [normalizedPageUrl, router]);

  const hasAnyFilter = Boolean(
    hasInvalidFilters ||
      state.q ||
      state.department ||
      state.semester ||
      state.subject ||
      state.exam ||
      state.year !== null ||
      state.teacher ||
      state.section ||
      state.status,
  );

  const availableNowDepts = useMemo(() => {
    return options.departments
      .filter((dept) => !dept.comingSoon)
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [options.departments]);

  const comingSoonDepts = useMemo(() => {
    return options.departments
      .filter((dept) => dept.comingSoon)
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [options.departments]);

  const visibleTeachers = useMemo(() => {
    return options.teachers.filter(
      (opt) => opt.count > 0 || state.teacher === opt.value,
    );
  }, [options.teachers, state.teacher]);

  const showTeacherControl =
    visibleTeachers.length > 0 &&
    (visibleTeachers.some((t) => t.value !== UNIDENTIFIED_TEACHER) ||
      Boolean(state.teacher));

  const departmentLabel = activeDepartment?.name ?? state.department ?? "";
  const subjectLabel = activeSubject?.name ?? state.subject ?? "";
  const semesterLabel = activeSemesterDef?.label ?? state.semester ?? "";

  const isMultiOfferingSubject = Boolean(
    activeSubject &&
      new Set(activeSubject.offerings.map((o) => o.department)).size > 1,
  );

  function replaceWithPatch(patch: Partial<PaperRouteState>) {
    const targetUrl = buildPatchedResultsUrl(
      parsed,
      searchParams,
      patch,
      visiblePapers,
    );
    router.replace(targetUrl, { scroll: false });
  }

  function handleRemoveInvalidFilter(key: InvalidQueryFilterKey) {
    const stateKey = queryKeyToStateKey(key);
    replaceWithPatch({
      [stateKey]: stateKey === "q" ? "" : null,
      page: 1,
    });
  }

  function handleClearAll() {
    setYearOpenToggle(null);
    setTeacherOpenToggle(null);
    router.replace("/papers", { scroll: false });
  }

  function buildPageHref(targetPage: number): string {
    return buildResultsUrl({ ...state, page: targetPage }, visiblePapers);
  }

  // Active filter chips (skip keys already surfaced as invalid/conflicting to avoid duplicates)
  const chips: ChipItem[] = [];
  if (state.department && !invalidKeySet.has("dept")) {
    chips.push({
      key: "department",
      label: `Department: ${departmentLabel}`,
      removeLabel: `Remove department filter ${departmentLabel}`,
    });
  }
  if (state.semester && !invalidKeySet.has("semester")) {
    chips.push({
      key: "semester",
      label: `Semester: ${semesterLabel}`,
      removeLabel: `Remove semester filter ${semesterLabel}`,
    });
  }
  if (state.subject && !invalidKeySet.has("subject")) {
    chips.push({
      key: "subject",
      label: `Subject: ${subjectLabel}`,
      removeLabel: `Remove subject filter ${subjectLabel}`,
    });
  }
  if (state.exam && !invalidKeySet.has("exam")) {
    chips.push({
      key: "exam",
      label: `Exam: ${state.exam}`,
      removeLabel: `Remove exam filter ${state.exam}`,
    });
  }
  if (state.year !== null && !invalidKeySet.has("year")) {
    chips.push({
      key: "year",
      label: `Year: ${state.year}`,
      removeLabel: `Remove year filter ${state.year}`,
    });
  }
  if (state.teacher && !invalidKeySet.has("teacher")) {
    chips.push({
      key: "teacher",
      label: `Teacher: ${state.teacher}`,
      removeLabel: `Remove teacher filter ${state.teacher}`,
    });
  }
  if (state.section && !invalidKeySet.has("section")) {
    chips.push({
      key: "section",
      label: `Section: ${state.section}`,
      removeLabel: `Remove section filter ${state.section}`,
    });
  }
  if (state.status && !invalidKeySet.has("status")) {
    chips.push({
      key: "status",
      label: `Status: ${state.status}`,
      removeLabel: `Remove status filter ${state.status}`,
    });
  }
  if (state.q && !invalidKeySet.has("q")) {
    chips.push({
      key: "q",
      label: `Search: "${state.q}"`,
      removeLabel: `Remove search filter ${state.q}`,
    });
  }

  // Blocking filter recovery suggestions when valid filters yield 0 results
  const recoverySuggestions: Array<{
    key: keyof PaperRouteState;
    label: string;
    count: number;
  }> = [];
  if (total === 0 && !hasInvalidFilters) {
    for (const chip of chips) {
      const recoveredCount = countWithoutKey(state, chip.key, visiblePapers);
      if (recoveredCount > 0) {
        recoverySuggestions.push({
          key: chip.key,
          label: chip.label,
          count: recoveredCount,
        });
      }
    }
  }

  const filterRecoverySuggestions = recoverySuggestions.filter(
    (item) => item.key !== "q",
  );
  const queryRecoverySuggestion =
    recoverySuggestions.find((item) => item.key === "q") ?? null;
  const resultCounts = useMemo(
    () => getPaperStatusCounts(sortedItems),
    [sortedItems],
  );

  const deptVisiblePapers = useMemo(
    () =>
      activeDepartment
        ? visiblePapers.filter((p) => p.department === activeDepartment.slug)
        : [],
    [activeDepartment, visiblePapers],
  );

  const deptSubjects = useMemo(() => {
    if (!activeDepartment) return [];
    const bySlug = new Map<
      string,
      { slug: string; course: string; courseCode: string | null; count: number }
    >();
    for (const p of deptVisiblePapers) {
      const existing = bySlug.get(p.courseSlug);
      if (existing) {
        existing.count += 1;
      } else {
        bySlug.set(p.courseSlug, {
          slug: p.courseSlug,
          course: p.course,
          courseCode: p.courseCode,
          count: 1,
        });
      }
    }
    return Array.from(bySlug.values()).sort((a, b) =>
      a.course.localeCompare(b.course),
    );
  }, [activeDepartment, deptVisiblePapers]);

  const deptActiveSemesters = useMemo(() => {
    if (!activeDepartment) return [];
    return STANDARD_SEMESTERS.map((sem) => ({
      ...sem,
      papers: deptVisiblePapers.filter(
        (p) => formatSemester(p.semester) === sem.label,
      ),
    })).filter((sem) => sem.papers.length > 0);
  }, [activeDepartment, deptVisiblePapers]);

  const deptExamCounts = useMemo(() => {
    if (!activeDepartment) return { midterm: 0, final: 0 };
    return {
      midterm: deptVisiblePapers.filter((p) => p.examType === "Midterm").length,
      final: deptVisiblePapers.filter((p) => p.examType === "Final").length,
    };
  }, [activeDepartment, deptVisiblePapers]);

  const courseDeptPapers = useMemo(
    () =>
      activeDepartment && activeSubject
        ? visiblePapers.filter(
            (p) =>
              p.department === activeDepartment.slug &&
              p.courseSlug === activeSubject.slug,
          )
        : [],
    [activeDepartment, activeSubject, visiblePapers],
  );

  const courseOtherOfferings = useMemo(() => {
    if (!activeDepartment || !activeSubject) return [];
    return Array.from(
      new Set(
        activeSubject.offerings
          .map((o) => o.department)
          .filter((slug) => slug !== activeDepartment.slug),
      ),
    )
      .map((slug) => getDepartmentBySlug(slug))
      .filter((dept): dept is NonNullable<typeof dept> => dept !== undefined);
  }, [activeDepartment, activeSubject]);

  const courseExamCounts = useMemo(
    () => ({
      midterm: courseDeptPapers.filter((p) => p.examType === "Midterm").length,
      final: courseDeptPapers.filter((p) => p.examType === "Final").length,
    }),
    [courseDeptPapers],
  );

  const courseSemesters = useMemo(() => {
    if (!activeDepartment || !activeSubject) return [];
    return Array.from(
      new Set(
        activeSubject.offerings
          .filter((o) => o.department === activeDepartment.slug)
          .map((o) => o.semester),
      ),
    );
  }, [activeDepartment, activeSubject]);

  const validDeptCourseRelation = useMemo(
    () =>
      activeDepartment && activeSubject
        ? validateDeptCourseRelation(
            activeDepartment.slug,
            activeSubject.slug,
            visiblePapers,
          )
        : undefined,
    [activeDepartment, activeSubject, visiblePapers],
  );
  const hasDeptCourseOffering = Boolean(validDeptCourseRelation);

  const validDeptCourseUrl = useMemo(
    () =>
      activeDepartment && activeSubject
        ? getValidDepartmentCourseUrl(
            activeDepartment.slug,
            activeSubject.slug,
            visiblePapers,
          )
        : null,
    [activeDepartment, activeSubject, visiblePapers],
  );

  const validMidtermCourseUrl = useMemo(
    () =>
      activeDepartment && activeSubject
        ? getValidDepartmentCourseExamUrl(
            activeDepartment.slug,
            activeSubject.slug,
            "Midterm",
            visiblePapers,
          )
        : null,
    [activeDepartment, activeSubject, visiblePapers],
  );

  const validFinalCourseUrl = useMemo(
    () =>
      activeDepartment && activeSubject
        ? getValidDepartmentCourseExamUrl(
            activeDepartment.slug,
            activeSubject.slug,
            "Final",
            visiblePapers,
          )
        : null,
    [activeDepartment, activeSubject, visiblePapers],
  );

  const zeroAnalysis = useMemo(
    () =>
      total === 0
        ? analyzeZeroResults(state, visiblePapers, invalidQueryFilters)
        : null,
    [total, state, visiblePapers, invalidQueryFilters],
  );

  const breadcrumbs: BreadcrumbItem[] = [{ label: "Home", href: "/" }];
  let backLabel = "Back to Home";
  let backHref = "/";
  let heading = "All papers";
  let contextText = "Filter by department, semester, subject, exam, or year.";

  if (activeDepartment) {
    breadcrumbs.push({ label: "Departments", href: "/papers" });
    backLabel = "Back to Departments";
    backHref = "/papers";

    const deptUrl = getDepartmentPath(activeDepartment.slug);

    if (activeSubject && !hasDeptCourseOffering) {
      const courseHeading = formatCourseHeading({
        courseCode: activeSubject.courseCode,
        course: activeSubject.name,
      });
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      breadcrumbs.push({
        label: state.exam ? `${courseHeading} (${state.exam})` : courseHeading,
      });
      backLabel = `Back to ${activeDepartment.name}`;
      backHref = deptUrl;
      heading = `${courseHeading}${state.exam ? ` ${state.exam}` : ""} — ${activeDepartment.name}`;
      contextText =
        zeroAnalysis?.contextLine ??
        `${activeDepartment.name} does not have a recorded ${activeSubject.name} offering in the archive.`;
    } else if (activeSubject && state.exam) {
      const courseHeading = formatCourseHeading({
        courseCode: activeSubject.courseCode,
        course: activeSubject.name,
      });
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      const courseUrl =
        validDeptCourseUrl ??
        buildResultsUrl(
          { department: activeDepartment.slug, subject: activeSubject.slug },
          visiblePapers,
        );
      breadcrumbs.push({ label: courseHeading, href: courseUrl });
      const hasExtraYearCrumb =
        state.year !== null && !parsed.pathLockedKeys.has("year");
      if (hasExtraYearCrumb) {
        breadcrumbs.push({
          label: state.exam,
          href: getDepartmentCourseExamUrl(
            activeDepartment.slug,
            activeSubject.slug,
            state.exam,
          ),
        });
        breadcrumbs.push({ label: String(state.year) });
      } else {
        breadcrumbs.push({ label: state.exam });
      }
      backLabel = `Back to ${activeSubject.name}`;
      backHref = courseUrl;
      heading = `${courseHeading} ${state.exam} Past Papers — ${activeDepartment.name}`;
      const yearsLabel =
        sortedItems.length > 0 ? getYearRangeLabel(sortedItems) : null;
      contextText = yearsLabel
        ? `${activeDepartment.name} · ${formatAvailabilitySummary(resultCounts)} · Years: ${yearsLabel}.`
        : zeroAnalysis?.contextLine ??
          `No ${state.exam.toLowerCase()} listings recorded yet for ${activeSubject.name} in ${activeDepartment.name}.`;
    } else if (activeSubject) {
      const courseHeading = formatCourseHeading({
        courseCode: activeSubject.courseCode,
        course: activeSubject.name,
      });
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      breadcrumbs.push({ label: courseHeading });
      backLabel = `Back to ${activeDepartment.name}`;
      backHref = deptUrl;
      heading = `${courseHeading} Past Papers — ${activeDepartment.name}`;
      const yearsLabel =
        courseDeptPapers.length > 0
          ? getYearRangeLabel(courseDeptPapers)
          : null;
      const semPart =
        courseSemesters.length > 0 ? ` · ${courseSemesters.join(", ")}` : "";
      const codePart = activeSubject.courseCode
        ? ` · Code: ${activeSubject.courseCode}`
        : "";
      const yearPart = yearsLabel ? ` · ${yearsLabel}` : "";
      contextText = `${activeDepartment.name}${semPart}${codePart}${yearPart} · ${formatAvailabilitySummary(courseDeptPapers)}.`;
    } else if (state.exam && state.year !== null) {
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      const examUrl = buildResultsUrl(
        { department: activeDepartment.slug, exam: state.exam },
        visiblePapers,
      );
      breadcrumbs.push({ label: state.exam, href: examUrl });
      breadcrumbs.push({ label: String(state.year) });
      backLabel = `Back to ${state.exam}`;
      backHref = examUrl;
      heading = `${activeDepartment.name} ${state.exam} ${state.year}`;
      contextText =
        zeroAnalysis?.contextLine ??
        `${state.exam} listings for ${state.year} in ${activeDepartment.name}.`;
    } else if (state.exam) {
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      breadcrumbs.push({ label: state.exam });
      backLabel = `Back to ${activeDepartment.name}`;
      backHref = deptUrl;
      heading = `${activeDepartment.name} ${state.exam} Past Papers`;
      contextText =
        sortedItems.length > 0
          ? `${formatAvailabilitySummary(resultCounts)} for ${state.exam} exams in ${activeDepartment.name}.`
          : zeroAnalysis?.contextLine ??
            `No ${state.exam.toLowerCase()} listings have been added for ${activeDepartment.name} yet.`;
    } else if (activeSemesterDef) {
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      breadcrumbs.push({ label: activeSemesterDef.label });
      backLabel = `Back to ${activeDepartment.name}`;
      backHref = deptUrl;
      heading = `${activeDepartment.name} — ${activeSemesterDef.label}`;
      contextText =
        sortedItems.length > 0
          ? `${formatAvailabilitySummary(resultCounts)} in ${activeSemesterDef.label}, ${activeDepartment.name}.`
          : zeroAnalysis?.contextLine ??
            `No listings have been added for ${activeDepartment.name}, ${activeSemesterDef.label} yet.`;
    } else {
      breadcrumbs.push({ label: activeDepartment.name });
      heading = `${activeDepartment.name} Past Papers`;
      if (deptVisiblePapers.length > 0) {
        const examParts: string[] = [];
        if (deptExamCounts.midterm > 0) examParts.push("Midterm");
        if (deptExamCounts.final > 0) examParts.push("Final");
        const semNames = deptActiveSemesters.map((s) => s.label).join(", ");
        contextText = `${formatAvailabilitySummary(deptVisiblePapers)} across ${deptSubjects.length} ${deptSubjects.length === 1 ? "subject" : "subjects"}${semNames ? ` (${semNames})` : ""}${examParts.length > 0 ? ` · ${examParts.join(" and ")}` : ""}.`;
      } else {
        contextText =
          "No listings have been added for this department yet. You can request a paper or contribute one.";
      }
    }
  } else if (activeSubject) {
    breadcrumbs.push({ label: "Papers", href: "/papers" });
    breadcrumbs.push({ label: activeSubject.name });
    backLabel = "Back to Papers";
    backHref = "/papers";
    heading = `${formatCourseHeading({ courseCode: activeSubject.courseCode, course: activeSubject.name })} Past Papers`;
    contextText = state.exam
      ? `Across all departments · ${state.exam} · ${formatAvailabilitySummary(resultCounts)}`
      : `Across all departments · ${formatAvailabilitySummary(resultCounts)}`;
  } else {
    breadcrumbs.push({ label: "Papers" });
    if (hasAnyFilter) {
      heading = state.exam ? `${state.exam} papers` : "Filtered papers";
      contextText =
        zeroAnalysis?.contextLine ??
        "Matching listings based on your selected filters.";
    } else {
      heading = "Browse papers";
      contextText =
        "Filter by department, semester, subject, exam, or year — or pick a department below.";
    }
  }

  const countText = formatMatchCountLabel(resultCounts);

  const requestParams = new URLSearchParams();
  if (activeDepartment) requestParams.set("dept", activeDepartment.slug);
  if (activeSemesterDef) requestParams.set("semester", activeSemesterDef.label);
  if (activeSubject) requestParams.set("course", activeSubject.name);
  if (state.exam) requestParams.set("exam", state.exam);
  if (state.year !== null) requestParams.set("year", String(state.year));
  const requestQs = requestParams.toString();
  const requestHref = requestQs ? `/request?${requestQs}` : "/request";

  const semesterCourses =
    (showSemesterLinks || showSubjectLinks) &&
    activeDepartment &&
    activeSemesterDef
      ? getCoursesForDepartmentAndSemester(
          activeDepartment.slug,
          activeSemesterDef.label,
          visiblePapers,
        )
      : [];

  const showDeptDirectoryNow =
    showDepartmentDirectory && !hasAnyFilter && invalidQueryFilters.length === 0;
  const showSemesterLinksNow =
    showSemesterLinks &&
    Boolean(activeDepartment) &&
    !state.semester &&
    !state.subject &&
    !state.exam &&
    state.year === null;
  const showSubjectLinksNow =
    showSubjectLinks &&
    Boolean(activeDepartment) &&
    Boolean(activeSemesterDef) &&
    !state.subject &&
    !state.exam &&
    state.year === null &&
    semesterCourses.length > 0;

  const isYearOpen = yearOpenToggle ?? state.year !== null;
  const isTeacherOpen = teacherOpenToggle ?? Boolean(state.teacher);
  const isEmptyDepartment =
    total === 0 && Boolean(activeDepartment) && deptVisiblePapers.length === 0;
  const activeFilterCount = chips.length + invalidQueryFilters.length;
  const { populated: populatedDepartments, empty: emptyDepartments } = useMemo(
    () => splitDepartmentsByAvailability(visiblePapers, DEPARTMENTS),
    [visiblePapers],
  );

  const filterRail = (
    <aside
      aria-label="Filter papers"
      className="min-w-0 flex flex-col gap-3 border border-rule bg-surface p-3.5 sm:p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="hidden text-xs font-semibold uppercase tracking-wider text-ink-muted lg:block">
          Filters
        </h2>
        <button
          type="button"
          aria-expanded={mobileFiltersOpen}
          aria-controls={filterPanelId}
          onClick={() => setMobileFiltersOpen((prev) => !prev)}
          className="inline-flex min-h-11 flex-1 items-center justify-between gap-2 rounded-control px-1 text-left text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle lg:hidden"
        >
          <span>
            {activeFilterCount > 0
              ? `Filters (${activeFilterCount} active)`
              : "Filters"}
          </span>
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`shrink-0 text-ink-muted transition-transform motion-reduce:transition-none ${mobileFiltersOpen ? "rotate-180" : ""}`}
          >
            <path d="M4 6l4 4 4-4" />
          </svg>
        </button>
        {(chips.length > 0 || hasInvalidFilters) && (
          <button
            type="button"
            onClick={handleClearAll}
            className="inline-flex min-h-11 shrink-0 items-center px-2 text-xs font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink lg:min-h-0 lg:px-0"
          >
            Clear all
          </button>
        )}
      </div>

      <div
        id={filterPanelId}
        className={`${mobileFiltersOpen ? "flex" : "hidden"} flex-col gap-3 border-t border-rule pt-3 lg:flex lg:border-t-0 lg:pt-0`}
      >
      <div
        className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${
          isEmptyDepartment
            ? "lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,0.95fr)]"
            : "lg:grid-cols-1"
        }`}
      >
        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor={deptSelectId}
            className="text-xs font-semibold text-ink"
          >
            Department
          </label>
          <select
            id={deptSelectId}
            value={state.department ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              if (value) {
                savePreferences({ department: value });
              }
              replaceWithPatch({
                department: value || null,
                page: 1,
              });
            }}
            className="min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background px-3 text-sm text-ink transition-colors hover:border-ink sm:min-h-10"
          >
            <option value="">All departments</option>
            {state.department && !activeDepartment && (
              <option value={state.department}>
                {state.department} (0)
              </option>
            )}
            <optgroup label="Available now">
              {availableNowDepts.map((dept) => (
                <option
                  key={dept.value}
                  value={dept.value}
                  disabled={dept.disabled && state.department !== dept.value}
                >
                  {dept.label} ({dept.count})
                </option>
              ))}
            </optgroup>
            <optgroup label="Coming soon">
              {comingSoonDepts.map((dept) => (
                <option
                  key={dept.value}
                  value={dept.value}
                  disabled={dept.disabled && state.department !== dept.value}
                >
                  {dept.label} ({dept.count})
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor={semesterSelectId}
            className="text-xs font-semibold text-ink"
          >
            Semester
          </label>
          <select
            id={semesterSelectId}
            value={state.semester ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              if (value) {
                savePreferences({ semester: value });
              }
              replaceWithPatch({
                semester: value || null,
                page: 1,
              });
            }}
            className="min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background px-3 text-sm text-ink transition-colors hover:border-ink sm:min-h-10"
          >
            <option value="">All semesters</option>
            {state.semester &&
              !options.semesters.some((s) => s.value === state.semester) && (
                <option value={state.semester}>
                  {state.semester} (0)
                </option>
              )}
            {options.semesters.map((sem) => (
              <option
                key={sem.value}
                value={sem.value}
                disabled={sem.disabled && state.semester !== sem.value}
              >
                {sem.label} ({sem.count})
              </option>
            ))}
          </select>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor={subjectSelectId}
            className="text-xs font-semibold text-ink"
          >
            Subject
          </label>
          <select
            id={subjectSelectId}
            value={state.subject ?? ""}
            onChange={(event) =>
              replaceWithPatch({
                subject: event.target.value || null,
                page: 1,
              })
            }
            className="min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background px-3 text-sm text-ink transition-colors hover:border-ink sm:min-h-10"
          >
            <option value="">All subjects</option>
            {state.subject &&
              !options.subjects.some((s) => s.value === state.subject) && (
                <option value={state.subject}>
                  {state.subject} (0)
                </option>
              )}
            {options.subjects.map((subj) => (
              <option
                key={subj.value}
                value={subj.value}
                disabled={subj.disabled && state.subject !== subj.value}
              >
                {subj.label} ({subj.count})
              </option>
            ))}
          </select>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor={examSelectId}
            className="text-xs font-medium text-ink-secondary"
          >
            Exam
          </label>
          <select
            id={examSelectId}
            value={state.exam ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              const exam: ExamType | null =
                value === "Midterm" || value === "Final" ? value : null;
              replaceWithPatch({ exam, page: 1 });
            }}
            className="min-h-11 w-full min-w-0 rounded-control border border-rule bg-background px-3 text-sm text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9 sm:text-xs"
          >
            <option value="">All exams</option>
            {options.exams.map((exam) => (
              <option
                key={exam.value}
                value={exam.value}
                disabled={exam.disabled && state.exam !== exam.value}
              >
                {exam.label} ({exam.count})
              </option>
            ))}
          </select>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor={sortSelectId}
            className="text-xs font-medium text-ink-secondary"
          >
            Sort by
          </label>
          <select
            id={sortSelectId}
            value={state.sort}
            onChange={(event) =>
              replaceWithPatch({
                sort: event.target.value as SearchSort,
                page: 1,
              })
            }
            className="min-h-11 w-full min-w-0 rounded-control border border-rule bg-background px-3 text-sm text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9 sm:text-xs"
          >
            {state.q && <option value="best">Best match</option>}
            <option value="year">Year (newest)</option>
            <option value="course">Subject (A–Z)</option>
            <option value="recent">Recently added</option>
          </select>
        </div>
      </div>

      <div className="flex min-w-0 flex-col border-t border-rule pt-2">
        <button
          type="button"
          aria-expanded={isYearOpen}
          aria-controls={isYearOpen ? yearPanelId : undefined}
          onClick={() =>
            setYearOpenToggle((prev) => !(prev ?? state.year !== null))
          }
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-1 text-left text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink sm:min-h-9"
        >
          <span className="min-w-0 truncate">Year</span>
          <span className="flex shrink-0 items-center gap-1.5">
            {!isYearOpen && state.year !== null && (
              <span className="tabular-nums text-[11px] font-semibold text-highlight-text">
                {state.year}
              </span>
            )}
            <svg
              aria-hidden="true"
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`shrink-0 text-ink-muted transition-transform motion-reduce:transition-none ${isYearOpen ? "rotate-180" : ""}`}
            >
              <path d="M4 6l4 4 4-4" />
            </svg>
          </span>
        </button>
        {isYearOpen && (
          <div id={yearPanelId} className="pt-1.5">
            <label htmlFor={yearSelectId} className="sr-only">
              Year
            </label>
            <select
              id={yearSelectId}
              value={state.year !== null ? String(state.year) : ""}
              onChange={(event) => {
                const value = event.target.value;
                const year = /^\d{4}$/.test(value) ? Number(value) : null;
                replaceWithPatch({ year, page: 1 });
              }}
              className="min-h-11 w-full min-w-0 rounded-control border border-rule bg-background px-3 text-sm text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9 sm:text-xs"
            >
              <option value="">All years</option>
              {options.years.map((yr) => (
                <option
                  key={yr.value}
                  value={String(yr.value)}
                  disabled={yr.disabled && state.year !== yr.value}
                >
                  {yr.label} ({yr.count})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {showTeacherControl && (
        <div className="flex min-w-0 flex-col border-t border-rule pt-2">
          <button
            type="button"
            aria-expanded={isTeacherOpen}
            aria-controls={isTeacherOpen ? teacherPanelId : undefined}
            onClick={() =>
              setTeacherOpenToggle((prev) => !(prev ?? Boolean(state.teacher)))
            }
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-1 text-left text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink sm:min-h-9"
          >
            <span className="min-w-0 truncate">Teacher</span>
            <span className="flex min-w-0 max-w-[65%] shrink items-center gap-1.5">
              {!isTeacherOpen && state.teacher && (
                <span className="min-w-0 truncate text-[11px] font-semibold text-highlight-text">
                  {state.teacher}
                </span>
              )}
              <svg
                aria-hidden="true"
                width="12"
                height="12"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`shrink-0 text-ink-muted transition-transform motion-reduce:transition-none ${isTeacherOpen ? "rotate-180" : ""}`}
              >
                <path d="M4 6l4 4 4-4" />
              </svg>
            </span>
          </button>
          {isTeacherOpen && (
            <div id={teacherPanelId} className="pt-1.5">
              <label htmlFor={teacherSelectId} className="sr-only">
                Teacher
              </label>
              <select
                id={teacherSelectId}
                value={state.teacher ?? ""}
                onChange={(event) =>
                  replaceWithPatch({
                    teacher: event.target.value || null,
                    page: 1,
                  })
                }
                className="min-h-11 w-full min-w-0 rounded-control border border-rule bg-background px-3 text-sm text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9 sm:text-xs"
              >
                <option value="">All teachers</option>
                {visibleTeachers.map((teacher) => (
                  <option
                    key={teacher.value}
                    value={teacher.value}
                    disabled={
                      teacher.disabled && state.teacher !== teacher.value
                    }
                  >
                    {teacher.label} ({teacher.count})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
      </div>
    </aside>
  );

  const chipsSection =
    chips.length > 0 || hasInvalidFilters ? (
      <div className="flex flex-wrap items-center gap-2 border border-rule bg-surface px-4 py-3">
        {invalidQueryFilters.map((item) => (
          <button
            key={`invalid-${item.key}`}
            type="button"
            aria-label={`Remove invalid or conflicting ${item.key} filter`}
            onClick={() => handleRemoveInvalidFilter(item.key)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-rule-strong bg-highlight-soft px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-ink sm:min-h-7"
          >
            <span className="break-words">{formatInvalidFilterLabel(item)}</span>
            <span aria-hidden="true" className="text-ink-muted">
              &times;
            </span>
          </button>
        ))}

        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            aria-label={chip.removeLabel}
            onClick={() =>
              replaceWithPatch({
                [chip.key]: chip.key === "q" ? "" : null,
                page: 1,
              })
            }
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-rule-strong bg-background px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-7"
          >
            <span className="break-words">{chip.label}</span>
            <span aria-hidden="true" className="text-ink-muted">
              &times;
            </span>
          </button>
        ))}

        <button
          type="button"
          onClick={handleClearAll}
          className="inline-flex min-h-9 items-center px-2 text-xs font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink sm:min-h-7"
        >
          Clear all
        </button>
      </div>
    ) : null;

  const resultsSection = (
    <section aria-label="Paper listings" className="flex flex-col gap-3">
      {total === 0 ? (
        <div className="flex flex-col items-start gap-4 border border-dashed border-rule-strong bg-surface px-4 py-6 sm:px-5 sm:py-7">
          <div className="flex flex-col gap-1.5">
            <h2 className="text-base font-semibold text-ink">
              {zeroAnalysis?.heading ?? "No papers match these filters"}
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-ink-secondary">
              {zeroAnalysis?.message ??
                "No listings match your current selection. We never substitute unrelated papers."}
            </p>
          </div>

          {zeroAnalysis && zeroAnalysis.semesterAlternatives.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-ink">
                Available in other semesters:
              </p>
              <div className="flex flex-wrap gap-2">
                {zeroAnalysis.semesterAlternatives.map((alt) => (
                  <Link
                    key={`alt-sem-${alt.semester}`}
                    href={alt.href}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule-strong bg-background px-3 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                  >
                    <span>Browse {alt.semester}</span>
                    <span className="tabular-nums text-highlight-text">
                      ({alt.summary})
                    </span>
                  </Link>
                ))}
                {activeDepartment && deptVisiblePapers.length > 0 && (
                  <Link
                    href={getDepartmentPath(activeDepartment.slug)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9"
                  >
                    View all {activeDepartment.name}
                  </Link>
                )}
              </div>
            </div>
          )}

          {zeroAnalysis && zeroAnalysis.yearAlternatives.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-ink">
                Available years in this scope:
              </p>
              <div className="flex flex-wrap gap-2">
                {zeroAnalysis.yearAlternatives.map((alt) => (
                  <Link
                    key={`alt-year-${alt.year}`}
                    href={buildResultsUrl(
                      { ...state, year: alt.year, page: 1 },
                      visiblePapers,
                    )}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule-strong bg-background px-3 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                  >
                    <span>View {alt.year}</span>
                    <span className="tabular-nums text-highlight-text">
                      ({alt.summary})
                    </span>
                  </Link>
                ))}
                <button
                  type="button"
                  onClick={() => replaceWithPatch({ year: null, page: 1 })}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9"
                >
                  View all years
                </button>
              </div>
            </div>
          )}

          {zeroAnalysis && zeroAnalysis.otherDepartmentOfferings.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-ink">
                Available in other departments:
              </p>
              <div className="flex flex-wrap gap-2">
                {zeroAnalysis.otherDepartmentOfferings.map((alt) => (
                  <Link
                    key={`alt-dept-${alt.department.slug}`}
                    href={alt.href}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule-strong bg-background px-3 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                  >
                    <span>
                      View {activeSubject?.name ?? state.subject} in{" "}
                      {alt.department.name}
                    </span>
                    <span className="tabular-nums text-highlight-text">
                      ({alt.summary})
                    </span>
                  </Link>
                ))}
                {activeSubject && (
                  <Link
                    href={getCrossDepartmentSubjectUrl(
                      activeSubject.slug,
                      visiblePapers,
                    )}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9"
                  >
                    View all {activeSubject.name} papers
                  </Link>
                )}
                {activeDepartment && (
                  <Link
                    href={getDepartmentPath(activeDepartment.slug)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9"
                  >
                    Browse {activeDepartment.name}
                  </Link>
                )}
              </div>
            </div>
          )}

          {hasInvalidFilters && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-ink">
                Remove the flagged filter:
              </p>
              <div className="flex flex-wrap gap-2">
                {invalidQueryFilters.map((item) => (
                  <button
                    key={`empty-${item.key}`}
                    type="button"
                    onClick={() => handleRemoveInvalidFilter(item.key)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule-strong bg-background px-3 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                  >
                    <span>Remove {formatInvalidFilterLabel(item)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {filterRecoverySuggestions.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-ink">
                {state.q
                  ? "Remove a filter to keep your search:"
                  : "Remove a filter to see matches:"}
              </p>
              <div className="flex flex-wrap gap-2">
                {filterRecoverySuggestions.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      replaceWithPatch({
                        [item.key]: null,
                        page: 1,
                      })
                    }
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule-strong bg-background px-3 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                  >
                    <span>Remove {item.label}</span>
                    <span className="tabular-nums text-highlight-text">
                      ({item.count})
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {queryRecoverySuggestion && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-ink">
                Or change your search:
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => replaceWithPatch({ q: "", page: 1 })}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-rule-strong bg-background px-3 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                >
                  <span>Clear search &ldquo;{state.q}&rdquo;</span>
                  <span className="tabular-nums text-highlight-text">
                    ({queryRecoverySuggestion.count})
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {hasAnyFilter && !isEmptyDepartment && (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-background px-4 text-sm font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-10"
              >
                Clear all filters
              </button>
            )}
            {isEmptyDepartment && (
              <Link
                href="/papers"
                className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-background px-4 text-sm font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-10"
              >
                Browse all departments
              </Link>
            )}
            <Link
              href={requestHref}
              className="inline-flex min-h-11 items-center justify-center rounded-control bg-highlight px-4 text-sm font-semibold text-highlight-ink transition-colors hover:bg-highlight-hover sm:min-h-10"
            >
              Request a paper
            </Link>
            <Link
              href="/contribute"
              className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-10"
            >
              Contribute
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink sm:text-base">
              {showDeptDirectoryNow
                ? resultCounts.real > 0 && resultCounts.sample === 0
                  ? "All past papers"
                  : resultCounts.sample > 0 && resultCounts.real === 0
                    ? "All sample listings"
                    : "All listings"
                : "Listings"}
            </h2>
            {totalPages > 1 && (
              <p className="text-xs tabular-nums text-ink-muted">
                Page {safePage} of {totalPages}
              </p>
            )}
          </div>

          <ul className="divide-y divide-rule border border-rule bg-surface">
            {pageItems.map((paper) => (
              <PaperRow
                key={paper.id}
                paper={paper}
                showDepartment={!activeDepartment}
                showExamAndYear
                highlightQuery={state.q || undefined}
              />
            ))}
          </ul>

          {totalPages > 1 && (
            <nav
              aria-label="Pagination"
              className="flex flex-wrap items-center justify-between gap-3 pt-2"
            >
              <div className="text-xs tabular-nums text-ink-muted">
                Showing {startIndex + 1}–
                {Math.min(startIndex + pageSize, total)} of {total}
              </div>
              <div className="flex items-center gap-2">
                {safePage > 1 ? (
                  <Link
                    href={buildPageHref(safePage - 1)}
                    className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
                  >
                    &larr; Previous
                  </Link>
                ) : (
                  <span
                    aria-disabled="true"
                    className="inline-flex min-h-10 cursor-not-allowed items-center justify-center rounded-control border border-rule bg-surface-subtle px-3.5 text-xs font-medium text-ink-muted"
                  >
                    &larr; Previous
                  </span>
                )}

                {safePage < totalPages ? (
                  <Link
                    href={buildPageHref(safePage + 1)}
                    className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
                  >
                    Next &rarr;
                  </Link>
                ) : (
                  <span
                    aria-disabled="true"
                    className="inline-flex min-h-10 cursor-not-allowed items-center justify-center rounded-control border border-rule bg-surface-subtle px-3.5 text-xs font-medium text-ink-muted"
                  >
                    Next &rarr;
                  </span>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-5">
      <Breadcrumbs
        backLabel={backLabel}
        backHref={backHref}
        items={breadcrumbs}
      />

      <header className="flex flex-col gap-1.5 border-b border-rule pb-4">
        <h1 className="text-[clamp(1.625rem,3.2vw,2.25rem)] leading-tight font-semibold tracking-tight text-ink break-words">
          {heading}
        </h1>
        <p className="max-w-2xl text-sm text-ink-secondary break-words">
          {contextText}
        </p>
        <p
          role="status"
          aria-live="polite"
          className="text-xs font-medium tabular-nums text-highlight-text sm:text-sm"
        >
          {countText}
        </p>
        {activeDepartment && activeSubject && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs">
            {hasDeptCourseOffering && validDeptCourseUrl && state.exam && (
              <Link
                href={validDeptCourseUrl}
                className="font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
              >
                View all {activeSubject.name} papers in {activeDepartment.name}
              </Link>
            )}
            {state.exam !== "Midterm" && validMidtermCourseUrl && (
              <Link
                href={validMidtermCourseUrl}
                className="font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
              >
                Midterm ({courseExamCounts.midterm})
              </Link>
            )}
            {state.exam !== "Final" && validFinalCourseUrl && (
              <Link
                href={validFinalCourseUrl}
                className="font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
              >
                Final ({courseExamCounts.final})
              </Link>
            )}
            {hasDeptCourseOffering &&
              courseSemesters.map((semLabel) => {
                const semDef = getSemesterByValue(semLabel);
                if (!semDef) return null;
                return (
                  <Link
                    key={semDef.slug}
                    href={getSemesterPath(activeDepartment.slug, semDef.slug)}
                    className="font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
                  >
                    {semDef.label}
                  </Link>
                );
              })}
            {courseOtherOfferings.map((otherDept) => (
              <Link
                key={otherDept.slug}
                href={getDepartmentCourseUrl(
                  otherDept.slug,
                  activeSubject.slug,
                )}
                className="font-medium text-highlight-text underline decoration-rule-strong underline-offset-2 transition-colors hover:decoration-ink"
              >
                {hasDeptCourseOffering
                  ? `Also in ${otherDept.name}`
                  : `View ${activeSubject.name} in ${otherDept.name}`}
              </Link>
            ))}
            <Link
              href={getCrossDepartmentSubjectUrl(
                activeSubject.slug,
                visiblePapers,
              )}
              className="font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
            >
              {isMultiOfferingSubject
                ? `View ${activeSubject.name} across departments`
                : `View all ${activeSubject.name} papers`}
            </Link>
            {!hasDeptCourseOffering && (
              <Link
                href={getDepartmentPath(activeDepartment.slug)}
                className="font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
              >
                Browse {activeDepartment.name}
              </Link>
            )}
          </div>
        )}
      </header>

      {hasInvalidFilters && (
        <div
          role="alert"
          className="flex flex-col gap-3 border border-rule-strong bg-highlight-soft px-4 py-3 text-xs leading-relaxed text-ink sm:text-sm"
        >
          <p>
            <span className="font-semibold">
              Invalid or conflicting filter:
            </span>{" "}
            {invalidQueryFilters.map(formatInvalidFilterLabel).join("; ")}. No
            unrelated papers are shown.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {invalidQueryFilters.map((item) => (
              <button
                key={`banner-${item.key}`}
                type="button"
                onClick={() => handleRemoveInvalidFilter(item.key)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-rule-strong bg-background px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
              >
                <span>Remove {item.key} filter</span>
                <span aria-hidden="true" className="text-ink-muted">
                  &times;
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex min-h-9 items-center px-2 text-xs font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
            >
              Clear all filters
            </button>
          </div>
        </div>
      )}

      {/* Main layout: empty department places recovery BEFORE filters in both DOM and visual order */}
      {isEmptyDepartment ? (
        <div className="flex min-w-0 flex-col gap-5">
          {resultsSection}
          {chipsSection}
          {filterRail}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-8">
          {filterRail}

          <div className="flex min-w-0 flex-col gap-5">
            {chipsSection}

            {/* Department discovery links (only catalog-supported collections, no large empty grid) */}
            {showSemesterLinksNow && activeDepartment && deptVisiblePapers.length > 0 && (
              <section
                aria-labelledby={`${baseId}-semesters-heading`}
                className="flex flex-col gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2
                    id={`${baseId}-semesters-heading`}
                    className="text-sm font-semibold text-ink sm:text-base"
                  >
                    Explore {activeDepartment.name}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {deptExamCounts.midterm > 0 && (
                      <Link
                        href={getDepartmentExamPath(activeDepartment.slug, "Midterm")}
                        className="inline-flex min-h-9 items-center rounded-control border border-rule-strong bg-surface px-3 font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
                      >
                        Midterm ({deptExamCounts.midterm})
                      </Link>
                    )}
                    {deptExamCounts.final > 0 && (
                      <Link
                        href={getDepartmentExamPath(activeDepartment.slug, "Final")}
                        className="inline-flex min-h-9 items-center rounded-control border border-rule-strong bg-surface px-3 font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
                      >
                        Final ({deptExamCounts.final})
                      </Link>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {deptActiveSemesters.map((sem) => (
                    <Link
                      key={sem.slug}
                      href={getSemesterPath(activeDepartment.slug, sem.slug)}
                      className="inline-flex min-h-9 items-center gap-2 rounded-control border border-rule bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-rule-strong hover:bg-surface-subtle"
                    >
                      <span>{sem.label}</span>
                      <span className="tabular-nums text-highlight-text">
                        ({sem.papers.length})
                      </span>
                    </Link>
                  ))}
                </div>

                {deptSubjects.length > 0 && (
                  <ul className="flex flex-wrap gap-2">
                    {deptSubjects.map((subj) => (
                      <li key={subj.slug}>
                        <Link
                          href={getDepartmentCourseUrl(
                            activeDepartment.slug,
                            subj.slug,
                          )}
                          className="inline-flex min-h-9 items-center gap-2 rounded-control border border-rule bg-surface px-3 py-1.5 text-xs text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink"
                        >
                          <span className="font-medium text-ink">
                            {formatCourseHeading(subj)}
                          </span>
                          <span className="tabular-nums text-ink-muted">
                            ({subj.count})
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* Quick subject links on /departments/[dept]/semesters/[sem] */}
            {showSubjectLinksNow && activeDepartment && (
              <section
                aria-labelledby={`${baseId}-subjects-heading`}
                className="flex flex-col gap-2.5"
              >
                <h2
                  id={`${baseId}-subjects-heading`}
                  className="text-sm font-semibold text-ink sm:text-base"
                >
                  Subjects
                </h2>
                <ul className="flex flex-wrap gap-2">
                  {semesterCourses.map((course) => (
                    <li key={course.courseSlug}>
                      <Link
                        href={buildResultsUrl(
                          {
                            department: activeDepartment.slug,
                            subject: course.courseSlug,
                            semester: state.semester,
                          },
                          visiblePapers,
                        )}
                        className="inline-flex min-h-9 items-center gap-2 rounded-control border border-rule bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-rule-strong hover:bg-surface-subtle"
                      >
                        <span>{formatCourseHeading(course)}</span>
                        <span className="tabular-nums text-highlight-text">
                          ({course.count})
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {resultsSection}

            {prefsHydrated &&
              hasPreferences &&
              !state.department &&
              !state.semester && (
                <div className="flex flex-wrap items-center justify-between gap-2 border border-rule bg-surface-subtle px-3.5 py-2 text-xs">
                  <span className="min-w-0 break-words text-ink-secondary">
                    Remembered:{" "}
                    <span className="font-medium text-ink">
                      {[
                        preferences.department
                          ? (getDepartmentBySlug(preferences.department)?.name ??
                            preferences.department)
                          : null,
                        preferences.semester,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        replaceWithPatch({
                          department: preferences.department ?? state.department,
                          semester: preferences.semester ?? state.semester,
                          page: 1,
                        })
                      }
                      className="inline-flex min-h-8 items-center rounded-control border border-rule-strong bg-surface px-2.5 font-medium text-ink motion-safe:transition-colors hover:border-ink"
                    >
                      Apply
                    </button>
                    <button
                      type="button"
                      onClick={clearPreferences}
                      className="inline-flex min-h-8 items-center px-1.5 font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 motion-safe:transition-colors hover:text-ink hover:decoration-ink"
                    >
                      Forget
                    </button>
                  </div>
                </div>
              )}

            {/* Department directory BELOW paper results on unfiltered /papers */}
            {showDeptDirectoryNow && (
              <section
                aria-labelledby={`${baseId}-depts-heading`}
                className="flex flex-col gap-3 border-t border-rule pt-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2
                    id={`${baseId}-depts-heading`}
                    className="text-sm font-semibold text-ink sm:text-base"
                  >
                    Departments
                  </h2>
                  <p className="text-xs tabular-nums text-ink-muted">
                    {populatedDepartments.length} with listings &middot;{" "}
                    {emptyDepartments.length} empty
                  </p>
                </div>

                {populatedDepartments.length > 0 && (
                  <ul aria-label="Departments" className={GUIDED_LIST_CLASS}>
                    {populatedDepartments.map(({ department, counts: deptCounts }) => (
                      <li key={department.slug} className="min-w-0">
                        <Link
                          href={getDepartmentPath(department.slug)}
                          className={GUIDED_ROW_LINK_CLASS}
                        >
                          <span className="min-w-0 text-sm leading-snug font-medium text-ink break-words">
                            {department.name}
                          </span>
                          <span className="flex shrink-0 items-center gap-3 text-xs">
                            <span className="font-medium tabular-nums text-highlight-text">
                              {formatShortCountLabel(deptCounts)}
                            </span>
                            <span
                              aria-hidden="true"
                              className="hidden text-ink-muted sm:inline"
                            >
                              &rarr;
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}

                {emptyDepartments.length > 0 && (
                  <details className="group border border-rule bg-surface">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink sm:text-sm [&::-webkit-details-marker]:hidden">
                      <span>
                        Departments with no papers yet ({emptyDepartments.length})
                      </span>
                      <span
                        aria-hidden="true"
                        className="shrink-0 text-ink-muted transition-transform group-open:rotate-180"
                      >
                        &#9662;
                      </span>
                    </summary>

                    <div className="border-t border-rule">
                      <ul className="divide-y divide-rule">
                        {emptyDepartments.map(({ department, counts: deptCounts }) => (
                          <li key={department.slug} className="min-w-0">
                            <Link
                              href={getDepartmentPath(department.slug)}
                              className="flex min-h-12 w-full min-w-0 items-center justify-between gap-4 px-4 py-2.5 text-left transition-colors hover:bg-surface-subtle"
                            >
                              <span className="min-w-0 text-sm leading-snug font-medium text-ink-secondary break-words">
                                {department.name}
                              </span>
                              <span className="flex shrink-0 items-center gap-3 text-xs">
                                <span className="tabular-nums text-ink-muted">
                                  {formatShortCountLabel(deptCounts)}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="hidden text-ink-muted sm:inline"
                                >
                                  &rarr;
                                </span>
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule bg-surface-subtle px-4 py-2.5 text-xs text-ink-secondary">
                        <span>Don&apos;t see your department or subject?</span>
                        <Link
                          href="/request"
                          className="inline-flex min-h-9 items-center font-semibold text-highlight-text underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
                        >
                          Request a paper &rarr;
                        </Link>
                      </div>
                    </div>
                  </details>
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
