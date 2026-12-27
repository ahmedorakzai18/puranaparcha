"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo } from "react";
import Breadcrumbs, { type BreadcrumbItem } from "@/components/breadcrumbs";
import {
  GUIDED_LIST_CLASS,
  GUIDED_ROW_LINK_CLASS,
} from "@/components/guided-step-shell";
import PaperRow from "@/components/paper-row";
import {
  DEPARTMENTS,
  PREVIEW_DEPARTMENT_SLUG,
  SAMPLE_PAPERS,
  STANDARD_SEMESTERS,
  UNIDENTIFIED_TEACHER,
  countPapersForDepartment,
  countPapersForDepartmentAndSemester,
  formatCourseHeading,
  getCoursesForDepartmentAndSemester,
  getDepartmentBySlug,
  getDepartmentPath,
  getSemesterByValue,
  getSemesterPath,
  getVisiblePapers,
  type ExamType,
  type SamplePaper,
} from "@/lib/catalog";
import {
  filterPapers,
  getCascadingFilterOptions,
  type FilterSelection,
} from "@/lib/filters";
import {
  buildNormalizedPageUrl,
  buildResultsUrl,
  getCrossDepartmentSubjectUrl,
  getDefaultSort,
  parseResultsRoute,
  toFilterSelection,
  validateSubjectParam,
  type InvalidQueryFilter,
  type InvalidQueryFilterKey,
  type PaperRouteState,
  type PathFilterInput,
} from "@/lib/paper-routes";
import { PAGE_SIZE, scorePaperForQuery, type SearchSort } from "@/lib/search";

type PapersBrowserProps = {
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

function applyStateFilter(
  state: PaperRouteState,
  papers: readonly SamplePaper[],
): { matched: SamplePaper[]; scores: Map<string, number> } {
  const baseMatched = filterPapers(toFilterSelection(state), papers);
  const scores = new Map<string, number>();

  if (!state.q) {
    return { matched: baseMatched, scores };
  }

  const matched: SamplePaper[] = [];
  for (const paper of baseMatched) {
    const res = scorePaperForQuery(paper, state.q);
    if (res.matched) {
      scores.set(paper.id, res.score);
      matched.push(paper);
    }
  }
  return { matched, scores };
}

function sortPapers(
  papers: SamplePaper[],
  sort: SearchSort,
  q: string,
  scores: Map<string, number>,
): SamplePaper[] {
  const copy = [...papers];
  copy.sort((a, b) => {
    if (sort === "best" && q) {
      const diff = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
      if (diff !== 0) return diff;
    }

    if (sort === "course") {
      const byCourse = a.course.localeCompare(b.course);
      if (byCourse !== 0) return byCourse;
      if (b.year !== a.year) return b.year - a.year;
      return a.examType.localeCompare(b.examType);
    }

    if (sort === "recent") {
      return b.addedOrder - a.addedOrder;
    }

    if (b.year !== a.year) return b.year - a.year;
    const byCourse = a.course.localeCompare(b.course);
    if (byCourse !== 0) return byCourse;
    return a.examType.localeCompare(b.examType);
  });
  return copy;
}

function countWithoutKey(
  state: PaperRouteState,
  key: keyof PaperRouteState,
  papers: readonly SamplePaper[],
): number {
  const next: PaperRouteState = {
    ...state,
    [key]: key === "q" ? "" : null,
  };
  return applyStateFilter(next, papers).matched.length;
}

function queryKeyToStateKey(
  key: InvalidQueryFilterKey,
): keyof PaperRouteState {
  return key === "dept" ? "department" : key;
}

function stateKeyToQueryKey(
  key: keyof PaperRouteState,
): InvalidQueryFilterKey | null {
  if (key === "department") return "dept";
  if (
    key === "semester" ||
    key === "subject" ||
    key === "exam" ||
    key === "year" ||
    key === "teacher" ||
    key === "section" ||
    key === "q"
  ) {
    return key;
  }
  return null;
}

function formatInvalidFilterLabel(item: InvalidQueryFilter): string {
  if (item.reason === "conflict") {
    return `Conflicting ${item.key}: ${item.values.map((v) => `"${v}"`).join(" vs ")}`;
  }
  return `Invalid ${item.key}: "${item.value}"`;
}

export default function PapersBrowser({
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
  const teacherSelectId = `${baseId}-teacher`;
  const sortSelectId = `${baseId}-sort`;

  const visiblePapers = useMemo(() => getVisiblePapers(SAMPLE_PAPERS), []);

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

  const { matched, scores } = useMemo(() => {
    if (hasInvalidFilters) {
      return { matched: [] as SamplePaper[], scores: new Map<string, number>() };
    }
    return applyStateFilter(state, visiblePapers);
  }, [hasInvalidFilters, state, visiblePapers]);

  const sortedItems = useMemo(
    () => sortPapers(matched, state.sort, state.q, scores),
    [matched, state.sort, state.q, scores],
  );

  const total = sortedItems.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, state.page), totalPages);
  const startIndex = (safePage - 1) * pageSize;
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
      state.section,
  );

  const availableNowDepts = useMemo(() => {
    return options.departments
      .filter((dept) => !dept.comingSoon)
      .sort((a, b) => {
        if (a.value === PREVIEW_DEPARTMENT_SLUG) return -1;
        if (b.value === PREVIEW_DEPARTMENT_SLUG) return 1;
        return a.label.localeCompare(b.label);
      });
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
    const nextState: PaperRouteState = {
      ...state,
      ...patch,
      page: patch.page ?? 1,
    };
    const nextQ = nextState.q.trim();
    if (!patch.sort) {
      const prevDefault = getDefaultSort(state.q);
      const nextDefault = getDefaultSort(nextQ);
      if (state.sort === prevDefault) {
        nextState.sort = nextDefault;
      }
    }

    if (hasInvalidFilters) {
      const patchedQueryKeys = new Set<InvalidQueryFilterKey>();
      for (const rawKey of Object.keys(patch) as (keyof PaperRouteState)[]) {
        const qKey = stateKeyToQueryKey(rawKey);
        if (qKey) patchedQueryKeys.add(qKey);
      }
      const remainingInvalid = invalidQueryFilters.filter(
        (item) => !patchedQueryKeys.has(item.key),
      );
      if (remainingInvalid.length > 0) {
        const params = new URLSearchParams(searchParams.toString());
        params.delete("page");
        for (const rawKey of Object.keys(patch) as (keyof PaperRouteState)[]) {
          if (rawKey === "page") continue;
          if (rawKey === "sort") {
            const nextSort = nextState.sort;
            if (nextSort === getDefaultSort(nextQ)) {
              params.delete("sort");
            } else {
              params.set("sort", nextSort);
            }
            continue;
          }
          const qKey = stateKeyToQueryKey(rawKey);
          if (!qKey) continue;
          params.delete(qKey);
          if (qKey === "subject") {
            params.delete("course");
          }
          const value = patch[rawKey];
          if (value !== null && value !== undefined && String(value).trim() !== "") {
            const encoded =
              qKey === "exam"
                ? String(value).toLowerCase()
                : qKey === "semester"
                  ? (getSemesterByValue(String(value))?.slug ?? String(value))
                  : qKey === "teacher" && value === UNIDENTIFIED_TEACHER
                    ? "none"
                    : String(value);
            params.set(qKey, encoded);
          }
        }
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        return;
      }
    }

    const targetUrl = buildResultsUrl(nextState, visiblePapers);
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

  // Heading, breadcrumbs, and destination-labelled back link derived from current state
  const breadcrumbs: BreadcrumbItem[] = [{ label: "Home", href: "/" }];
  let backLabel = "Back to Home";
  let backHref = "/";
  let heading = "All papers";
  let contextText = "Filter by department, semester, subject, exam, or year.";

  if (activeDepartment) {
    breadcrumbs.push({ label: "Papers", href: "/papers" });
    backLabel = "Back to Papers";
    backHref = "/papers";

    const deptUrl = getDepartmentPath(activeDepartment.slug);

    if (activeSubject && state.exam) {
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      const courseUrl = buildResultsUrl(
        { department: activeDepartment.slug, subject: activeSubject.slug },
        visiblePapers,
      );
      breadcrumbs.push({ label: activeSubject.name, href: courseUrl });
      breadcrumbs.push({ label: state.exam });
      backLabel = `Back to ${activeSubject.name}`;
      backHref = courseUrl;
      heading = `${formatCourseHeading({ courseCode: activeSubject.courseCode, course: activeSubject.name })} — ${state.exam}`;
      contextText = `${activeDepartment.name}${state.year ? ` · ${state.year}` : ""}`;
    } else if (activeSubject) {
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      breadcrumbs.push({ label: activeSubject.name });
      backLabel = `Back to ${activeDepartment.name}`;
      backHref = deptUrl;
      heading = formatCourseHeading({
        courseCode: activeSubject.courseCode,
        course: activeSubject.name,
      });
      contextText = activeDepartment.name;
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
      heading = `${activeDepartment.name} — ${state.exam} ${state.year}`;
      contextText = `${state.exam} listings for ${state.year}`;
    } else if (state.exam) {
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      breadcrumbs.push({ label: state.exam });
      backLabel = `Back to ${activeDepartment.name}`;
      backHref = deptUrl;
      heading = `${activeDepartment.name} — ${state.exam}`;
      contextText = `${state.exam} listings in ${activeDepartment.name}`;
    } else if (activeSemesterDef) {
      breadcrumbs.push({ label: activeDepartment.name, href: deptUrl });
      breadcrumbs.push({ label: activeSemesterDef.label });
      backLabel = `Back to ${activeDepartment.name}`;
      backHref = deptUrl;
      heading = `${activeDepartment.name} — ${activeSemesterDef.label}`;
      contextText = `${activeSemesterDef.label} listings in ${activeDepartment.name}`;
    } else {
      breadcrumbs.push({ label: activeDepartment.name });
      heading = activeDepartment.name;
      contextText =
        countPapersForDepartment(activeDepartment.slug) > 0
          ? "Choose a semester or filter listings below."
          : "No papers recorded yet for this department.";
    }
  } else if (activeSubject) {
    breadcrumbs.push({ label: "Papers", href: "/papers" });
    breadcrumbs.push({ label: activeSubject.name });
    backLabel = "Back to Papers";
    backHref = "/papers";
    heading = `${formatCourseHeading({ courseCode: activeSubject.courseCode, course: activeSubject.name })} papers`;
    contextText = state.exam
      ? `Across all departments · ${state.exam}`
      : "Across all departments";
  } else {
    breadcrumbs.push({ label: "Papers" });
    if (hasAnyFilter) {
      heading = state.exam ? `${state.exam} papers` : "Filtered papers";
      contextText = "Matching listings based on your selected filters.";
    } else {
      heading = "Browse papers";
      contextText =
        "Filter by department, semester, subject, exam, or year — or pick a department below.";
    }
  }

  const countText =
    total === 1
      ? "1 sample listing matches"
      : `${total} sample listings match`;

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
          <p className="text-xs text-ink-muted">
            <Link
              href={getCrossDepartmentSubjectUrl(
                activeSubject.slug,
                visiblePapers,
              )}
              className="font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
            >
              View all {activeSubject.name} papers
              {isMultiOfferingSubject ? " (all departments)" : ""}
            </Link>
          </p>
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

      {/* Unified Filter Bar */}
      <section
        aria-label="Filter papers"
        className="flex flex-col gap-3 border border-rule bg-surface p-4 sm:p-5"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
              onChange={(event) =>
                replaceWithPatch({
                  department: event.target.value || null,
                  page: 1,
                })
              }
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
              onChange={(event) =>
                replaceWithPatch({
                  semester: event.target.value || null,
                  page: 1,
                })
              }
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
              htmlFor={yearSelectId}
              className="text-xs font-medium text-ink-secondary"
            >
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

          {showTeacherControl && (
            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor={teacherSelectId}
                className="text-xs font-medium text-ink-secondary"
              >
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

        {/* Active filter chips */}
        {(chips.length > 0 || hasInvalidFilters) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
            {invalidQueryFilters.map((item) => (
              <button
                key={`invalid-${item.key}`}
                type="button"
                aria-label={`Remove invalid or conflicting ${item.key} filter`}
                onClick={() => handleRemoveInvalidFilter(item.key)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-rule-strong bg-highlight-soft px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-ink sm:min-h-7"
              >
                <span className="break-words">
                  {formatInvalidFilterLabel(item)}
                </span>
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
        )}
      </section>

      {/* Quick department directory on unfiltered /papers */}
      {showDeptDirectoryNow && (
        <section
          aria-labelledby={`${baseId}-depts-heading`}
          className="flex flex-col gap-2.5"
        >
          <h2
            id={`${baseId}-depts-heading`}
            className="text-sm font-semibold text-ink sm:text-base"
          >
            Departments
          </h2>
          <ul aria-label="Departments" className={GUIDED_LIST_CLASS}>
            {DEPARTMENTS.map((department) => {
              const count = countPapersForDepartment(department.slug);
              const hasSamples = count > 0;
              return (
                <li key={department.slug} className="min-w-0">
                  <Link
                    href={getDepartmentPath(department.slug)}
                    className={GUIDED_ROW_LINK_CLASS}
                  >
                    <span className="min-w-0 text-sm leading-snug font-medium text-ink break-words">
                      {department.name}
                    </span>
                    <span className="flex shrink-0 items-center gap-3 text-xs">
                      <span
                        className={
                          hasSamples
                            ? "font-medium tabular-nums text-highlight-text"
                            : "tabular-nums text-ink-muted"
                        }
                      >
                        {hasSamples ? `${count} sample` : "0 papers"}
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
              );
            })}
          </ul>
        </section>
      )}

      {/* Quick semester links on /departments/[dept] */}
      {showSemesterLinksNow && activeDepartment && (
        <section
          aria-labelledby={`${baseId}-semesters-heading`}
          className="flex flex-col gap-2.5"
        >
          <h2
            id={`${baseId}-semesters-heading`}
            className="text-sm font-semibold text-ink sm:text-base"
          >
            Semesters
          </h2>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {STANDARD_SEMESTERS.map((sem) => {
              const count = countPapersForDepartmentAndSemester(
                activeDepartment.slug,
                sem.label,
              );
              const hasSamples = count > 0;
              return (
                <li key={sem.slug} className="min-w-0">
                  <Link
                    href={getSemesterPath(activeDepartment.slug, sem.slug)}
                    className="flex min-h-11 items-center justify-between gap-2 rounded-control border border-rule bg-surface px-3 py-2 text-xs transition-colors hover:border-rule-strong hover:bg-surface-subtle"
                  >
                    <span className="font-medium text-ink">
                      {sem.shortLabel}
                    </span>
                    <span
                      className={
                        hasSamples
                          ? "font-medium tabular-nums text-highlight-text"
                          : "tabular-nums text-ink-muted"
                      }
                    >
                      {count}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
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

      {/* Results list or zero-match recovery */}
      <section aria-label="Paper listings" className="flex flex-col gap-3">
        {total === 0 ? (
          <div className="flex flex-col items-start gap-4 border border-dashed border-rule-strong bg-surface px-4 py-6 sm:px-5 sm:py-7">
            <div className="flex flex-col gap-1.5">
              <h2 className="text-base font-semibold text-ink">
                {hasInvalidFilters
                  ? "Filter needs attention"
                  : "No papers match these filters"}
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-ink-secondary">
                {hasInvalidFilters
                  ? "One or more filter values in the URL are invalid or contradictory. Remove the flagged filter or clear all filters to browse matching papers. We never substitute unrelated papers."
                  : "No sample or verified listings match your current selection. We never substitute unrelated papers."}
              </p>
            </div>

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

            {recoverySuggestions.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-ink">
                  Remove a filter to see matches:
                </p>
                <div className="flex flex-wrap gap-2">
                  {recoverySuggestions.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        replaceWithPatch({
                          [item.key]: item.key === "q" ? "" : null,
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

            <div className="flex flex-wrap gap-2">
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-background px-4 text-sm font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-10"
                >
                  Clear all filters
                </button>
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
                {showDeptDirectoryNow ? "All sample listings" : "Listings"}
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
    </div>
  );
}
