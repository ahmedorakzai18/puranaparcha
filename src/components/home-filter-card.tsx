"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import {
  getDepartmentBySlug,
  type ExamType,
  type PublicPaper,
} from "@/lib/catalog";
import { useStudyPreferences } from "@/lib/study-preferences";
import {
  getCascadingFilterOptions,
  getMatchSummary,
  getSubjectAutoFill,
  lookupSubjects,
  type FilterSelection,
} from "@/lib/filters";
import { buildResultsUrl } from "@/lib/paper-routes";
import {
  buildHomeFilterSearchHref,
  hasAnyHomeFilter,
  homeFilterStore,
  parseHomeFilterSelection,
  resolveHomeFilterAction,
} from "@/lib/home-filter-store";
import { scorePaperForQuery, suggestCorrectedQuery } from "@/lib/search";

function pruneIncompatible(
  next: FilterSelection,
  changed: keyof FilterSelection,
  papers?: readonly PublicPaper[],
): FilterSelection {
  if (getMatchSummary(next, papers).count > 0) return next;
  const result: FilterSelection = { ...next };
  const order: (keyof FilterSelection)[] = [
    "teacher",
    "year",
    "exam",
    "subject",
    "semester",
  ];
  for (const key of order) {
    if (key === changed) continue;
    if (result[key] !== null && result[key] !== undefined) {
      result[key] = null;
      if (getMatchSummary(result, papers).count > 0) break;
    }
  }
  return result;
}

function formatSubjectOptionLabel(subject: {
  courseCode: string | null;
  name: string;
}): string {
  return subject.courseCode
    ? `${subject.courseCode} — ${subject.name}`
    : subject.name;
}

type HomeFilterCardProps = {
  papers?: readonly PublicPaper[];
};

export default function HomeFilterCard({ papers }: HomeFilterCardProps) {
  const router = useRouter();
  const baseId = useId();
  const deptId = `${baseId}-department`;
  const semesterId = `${baseId}-semester`;
  const subjectId = `${baseId}-subject`;
  const listboxId = `${baseId}-subject-listbox`;
  const examId = `${baseId}-exam`;
  const yearId = `${baseId}-year`;
  const yearPanelId = `${baseId}-year-panel`;
  const teacherId = `${baseId}-teacher`;
  const teacherPanelId = `${baseId}-teacher-panel`;
  const mobileFiltersPanelId = `${baseId}-filters-panel`;

  const storedRaw = useSyncExternalStore(
    homeFilterStore.subscribe,
    homeFilterStore.getSnapshot,
    homeFilterStore.getServerSnapshot,
  );
  const selection = useMemo(
    () => parseHomeFilterSelection(storedRaw),
    [storedRaw],
  );
  const {
    preferences,
    isHydrated: prefsHydrated,
    hasPreferences,
    savePreferences,
    clearPreferences,
  } = useStudyPreferences();

  // null means "show selected subject label"; non-null means user is actively typing.
  const [subjectInput, setSubjectInput] = useState<string | null>(null);
  const [isSubjectOpen, setIsSubjectOpen] = useState(false);
  const [activeSubjectIndex, setActiveSubjectIndex] = useState(-1);
  const [yearOpenToggle, setYearOpenToggle] = useState<boolean | null>(null);
  const [teacherOpenToggle, setTeacherOpenToggle] = useState<boolean | null>(
    null,
  );
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const comboboxWrapperRef = useRef<HTMLDivElement | null>(null);

  const options = useMemo(
    () => getCascadingFilterOptions(selection, papers),
    [selection, papers],
  );
  const matchSummary = useMemo(
    () => getMatchSummary(selection, papers),
    [selection, papers],
  );

  const hasFilterFields = hasAnyHomeFilter(selection);
  const typedSubject = subjectInput !== null ? subjectInput.trim() : "";
  const hasTypedSubject = typedSubject.length > 0;
  const hasActiveFilter = hasFilterFields || hasTypedSubject;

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

  const subjectCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const opt of options.subjects) {
      map.set(opt.value, opt.count);
    }
    return map;
  }, [options.subjects]);

  const selectedSubjectLabel = useMemo(() => {
    if (!selection.subject) return "";
    const match = options.subjects.find(
      (opt) => opt.value === selection.subject,
    );
    return match ? match.label : selection.subject;
  }, [options.subjects, selection.subject]);

  const displayedSubjectValue = subjectInput ?? selectedSubjectLabel;

  const subjectResults = useMemo(() => {
    const query = subjectInput ?? "";
    const raw = lookupSubjects(query, papers);
    const enriched = raw.map((item) => {
      const count = subjectCountMap.get(item.subject.slug) ?? 0;
      return {
        slug: item.subject.slug,
        label: formatSubjectOptionLabel(item.subject),
        count,
        disabled: count === 0,
      };
    });
    if (!query.trim()) {
      enriched.sort((a, b) => {
        if (a.disabled !== b.disabled) return a.disabled ? 1 : -1;
        return a.label.localeCompare(b.label);
      });
    }
    return enriched;
  }, [subjectInput, subjectCountMap, papers]);

  // Only show teachers recorded in the current subject/filter scope (+ "Unidentified" if in data).
  const visibleTeachers = useMemo(() => {
    return options.teachers.filter(
      (opt) => opt.count > 0 || selection.teacher === opt.value,
    );
  }, [options.teachers, selection.teacher]);

  const effectiveMatchCount = useMemo(() => {
    if (!hasTypedSubject) return matchSummary.count;
    return matchSummary.papers.filter(
      (paper) => scorePaperForQuery(paper, typedSubject).matched,
    ).length;
  }, [hasTypedSubject, matchSummary, typedSubject]);

  const correctedTypedSubject = useMemo(() => {
    if (
      !hasTypedSubject ||
      selection.subject ||
      (effectiveMatchCount > 0 && subjectResults.length > 0)
    ) {
      return null;
    }
    return suggestCorrectedQuery(typedSubject, papers);
  }, [
    hasTypedSubject,
    selection.subject,
    effectiveMatchCount,
    subjectResults.length,
    typedSubject,
    papers,
  ]);

  const correctedSubjectResults = useMemo(() => {
    if (!correctedTypedSubject) return [];
    const raw = lookupSubjects(correctedTypedSubject, papers);
    return raw
      .map((item) => {
        const count = subjectCountMap.get(item.subject.slug) ?? 0;
        return {
          slug: item.subject.slug,
          label: formatSubjectOptionLabel(item.subject),
          count,
          disabled: count === 0,
        };
      })
      .filter((item) => !item.disabled);
  }, [correctedTypedSubject, subjectCountMap, papers]);

  const correctedMatchCount = useMemo(() => {
    if (!correctedTypedSubject) return 0;
    return matchSummary.papers.filter(
      (paper) => scorePaperForQuery(paper, correctedTypedSubject).matched,
    ).length;
  }, [correctedTypedSubject, matchSummary]);

  const correctedSearchHref = useMemo(
    () =>
      correctedTypedSubject
        ? buildHomeFilterSearchHref(selection, correctedTypedSubject)
        : null,
    [selection, correctedTypedSubject],
  );

  const displayedSubjectResults =
    subjectResults.length > 0 ? subjectResults : correctedSubjectResults;

  const searchRecoveryHref = useMemo(
    () => buildHomeFilterSearchHref(selection, typedSubject),
    [selection, typedSubject],
  );

  const ctaAction = useMemo(
    () =>
      resolveHomeFilterAction({
        selection,
        typedSubject,
        matchCount: effectiveMatchCount,
        singleMatchPath: matchSummary.singleMatchPath,
        resultsHref: buildResultsUrl(selection, papers),
      }),
    [
      selection,
      typedSubject,
      effectiveMatchCount,
      matchSummary.singleMatchPath,
      papers,
    ],
  );

  function updateSelection(next: FilterSelection) {
    homeFilterStore.write(next);
  }

  function handleDepartmentChange(value: string) {
    if (value) {
      savePreferences({ department: value });
    }
    const next = pruneIncompatible(
      { ...selection, department: value || null },
      "department",
      papers,
    );
    updateSelection(next);
  }

  function handleSemesterChange(value: string) {
    if (value) {
      savePreferences({ semester: value });
    }
    const next = pruneIncompatible(
      { ...selection, semester: value || null },
      "semester",
      papers,
    );
    updateSelection(next);
  }

  function handleApplyPreference() {
    const nextBase: FilterSelection = {
      ...selection,
      department: preferences.department ?? selection.department,
      semester: preferences.semester ?? selection.semester,
    };
    const next = preferences.department
      ? pruneIncompatible(nextBase, "department", papers)
      : pruneIncompatible(nextBase, "semester", papers);
    updateSelection(next);
  }

  const rememberedLabel = useMemo(() => {
    const parts: string[] = [];
    if (preferences.department) {
      parts.push(
        getDepartmentBySlug(preferences.department)?.name ??
          preferences.department,
      );
    }
    if (preferences.semester) {
      parts.push(preferences.semester);
    }
    return parts.join(" · ");
  }, [preferences.department, preferences.semester]);

  const preferenceAlreadyApplied =
    (!preferences.department ||
      selection.department === preferences.department) &&
    (!preferences.semester || selection.semester === preferences.semester);

  function handleSelectSubject(slug: string) {
    const autoFill = getSubjectAutoFill(slug, papers);
    const nextBase: FilterSelection = {
      ...selection,
      subject: slug,
      department: autoFill?.department ?? selection.department,
      semester: autoFill?.semester ?? selection.semester,
    };
    const next = pruneIncompatible(nextBase, "subject", papers);
    setSubjectInput(null);
    setIsSubjectOpen(false);
    setActiveSubjectIndex(-1);
    updateSelection(next);
  }

  function handleClearSubject() {
    setSubjectInput("");
    setActiveSubjectIndex(-1);
    if (selection.subject) {
      updateSelection({ ...selection, subject: null });
    }
  }

  function handleSubjectKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setIsSubjectOpen(false);
      setActiveSubjectIndex(-1);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isSubjectOpen) {
        setIsSubjectOpen(true);
      }
      const enabledIndices = displayedSubjectResults
        .map((item, idx) => (item.disabled ? -1 : idx))
        .filter((idx) => idx >= 0);
      if (enabledIndices.length === 0) return;
      const pos = enabledIndices.indexOf(activeSubjectIndex);
      const nextIdx =
        pos === -1
          ? enabledIndices[0]
          : enabledIndices[(pos + 1) % enabledIndices.length];
      setActiveSubjectIndex(nextIdx);
      document
        .getElementById(`${listboxId}-opt-${nextIdx}`)
        ?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isSubjectOpen) {
        setIsSubjectOpen(true);
      }
      const enabledIndices = displayedSubjectResults
        .map((item, idx) => (item.disabled ? -1 : idx))
        .filter((idx) => idx >= 0);
      if (enabledIndices.length === 0) return;
      const pos = enabledIndices.indexOf(activeSubjectIndex);
      const nextIdx =
        pos <= 0
          ? enabledIndices[enabledIndices.length - 1]
          : enabledIndices[pos - 1];
      setActiveSubjectIndex(nextIdx);
      document
        .getElementById(`${listboxId}-opt-${nextIdx}`)
        ?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (event.key === "Enter") {
      const activeItem =
        isSubjectOpen && activeSubjectIndex >= 0
          ? displayedSubjectResults[activeSubjectIndex]
          : undefined;
      if (activeItem && !activeItem.disabled) {
        event.preventDefault();
        handleSelectSubject(activeItem.slug);
      } else if (
        isSubjectOpen &&
        displayedSubjectResults.length === 1 &&
        !displayedSubjectResults[0].disabled
      ) {
        event.preventDefault();
        handleSelectSubject(displayedSubjectResults[0].slug);
      } else if (hasTypedSubject) {
        event.preventDefault();
        setIsSubjectOpen(false);
        setActiveSubjectIndex(-1);
        router.push(searchRecoveryHref);
      }
    }
  }

  function handleExamChange(value: string) {
    const exam: ExamType | null =
      value === "Midterm" || value === "Final" ? value : null;
    updateSelection(pruneIncompatible({ ...selection, exam }, "exam", papers));
  }

  function handleYearChange(value: string) {
    const year = /^\d{4}$/.test(value) ? Number(value) : null;
    updateSelection(pruneIncompatible({ ...selection, year }, "year", papers));
  }

  function handleTeacherChange(value: string) {
    updateSelection(
      pruneIncompatible(
        { ...selection, teacher: value || null },
        "teacher",
        papers,
      ),
    );
  }

  function handleReset() {
    setSubjectInput(null);
    setIsSubjectOpen(false);
    setActiveSubjectIndex(-1);
    setYearOpenToggle(null);
    setTeacherOpenToggle(null);
    homeFilterStore.clear();
  }

  function handleApply() {
    if (ctaAction.disabled || !ctaAction.href) return;
    router.push(ctaAction.href);
  }

  const countLabel = hasTypedSubject
    ? effectiveMatchCount === 0 && correctedTypedSubject && correctedMatchCount > 0
      ? `0 exact matches for "${typedSubject}" · Did you mean "${correctedTypedSubject}"? (${correctedMatchCount})`
      : effectiveMatchCount === 1
        ? `1 paper matches "${typedSubject}"`
        : `${effectiveMatchCount} papers match "${typedSubject}"`
    : effectiveMatchCount === 1
      ? "1 paper matches"
      : `${effectiveMatchCount} papers match`;

  const activeDescendant =
    isSubjectOpen &&
    activeSubjectIndex >= 0 &&
    activeSubjectIndex < displayedSubjectResults.length
      ? `${listboxId}-opt-${activeSubjectIndex}`
      : undefined;

  const isYearOpen = yearOpenToggle ?? selection.year !== null;
  const isTeacherOpen = teacherOpenToggle ?? Boolean(selection.teacher);
  const secondaryFilterCount = [
    selection.department,
    selection.semester,
    selection.exam,
    selection.year,
    selection.teacher,
  ].filter((value) => value !== null && value !== undefined && value !== "").length;

  return (
    <section
      aria-labelledby={`${baseId}-heading`}
      className="border border-rule bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3.5 sm:gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id={`${baseId}-heading`}
            className="text-sm font-semibold tracking-tight text-ink sm:text-base"
          >
            Find a paper
          </h2>
          <button
            type="button"
            onClick={handleReset}
            disabled={!hasActiveFilter}
            className="inline-flex min-h-9 items-center rounded-control px-2 text-xs font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink disabled:cursor-not-allowed disabled:text-ink-muted disabled:no-underline disabled:opacity-60 sm:min-h-0 sm:px-0"
          >
            Reset
          </button>
        </div>

        {/* Central subject search first */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
          <div
            ref={comboboxWrapperRef}
            className="relative flex min-w-0 flex-1 flex-col gap-1"
            onBlur={(event) => {
              const nextTarget = event.relatedTarget;
              if (
                nextTarget instanceof Node &&
                comboboxWrapperRef.current?.contains(nextTarget)
              ) {
                return;
              }
              setIsSubjectOpen(false);
              setActiveSubjectIndex(-1);
            }}
          >
            <label
              htmlFor={subjectId}
              className="text-xs font-semibold text-ink"
            >
              Subject
            </label>
            <div className="relative flex items-center">
              <input
                id={subjectId}
                type="text"
                role="combobox"
                autoComplete="off"
                aria-autocomplete="list"
                aria-expanded={isSubjectOpen}
                aria-controls={listboxId}
                aria-activedescendant={activeDescendant}
                placeholder="Subject or code e.g. DBMS"
                value={displayedSubjectValue}
                onFocus={() => {
                  setIsSubjectOpen(true);
                }}
                onChange={(event) => {
                  const val = event.target.value;
                  setSubjectInput(val);
                  setIsSubjectOpen(true);
                  setActiveSubjectIndex(-1);
                  if (selection.subject) {
                    updateSelection({ ...selection, subject: null });
                  }
                }}
                onKeyDown={handleSubjectKeyDown}
                className={`min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background py-2 pl-3 ${
                  displayedSubjectValue || selection.subject ? "pr-9" : "pr-3"
                } text-sm text-ink placeholder:text-ink-muted transition-colors hover:border-ink sm:min-h-11`}
              />
              {(displayedSubjectValue || selection.subject) && (
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={handleClearSubject}
                  aria-label="Clear subject"
                  className="absolute right-1 inline-flex h-9 w-9 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink sm:h-8 sm:w-8"
                >
                  <svg
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  >
                    <path d="M4 4l8 8" />
                    <path d="M12 4l-8 8" />
                  </svg>
                </button>
              )}
            </div>

            {isSubjectOpen && (
              <div className="absolute top-full left-0 z-30 mt-1 w-full border border-rule-strong bg-surface shadow-sm">
                {subjectResults.length === 0 && correctedTypedSubject && (
                  <div className="border-b border-rule bg-highlight-soft px-3 py-2 text-xs text-ink">
                    No exact match for &ldquo;{typedSubject}&rdquo;. Did you mean{" "}
                    <Link
                      href={correctedSearchHref ?? searchRecoveryHref}
                      onClick={() => {
                        setIsSubjectOpen(false);
                        setActiveSubjectIndex(-1);
                      }}
                      className="font-semibold underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
                    >
                      &ldquo;{correctedTypedSubject}&rdquo;
                    </Link>
                    ?
                  </div>
                )}
                <ul
                  id={listboxId}
                  role="listbox"
                  aria-label="Matching subjects"
                  className="max-h-60 w-full overflow-y-auto divide-y divide-rule"
                >
                  {displayedSubjectResults.length === 0 ? (
                    <li className="px-3 py-2.5 text-xs text-ink-muted">
                      No matching subjects for &ldquo;{typedSubject}&rdquo;
                    </li>
                  ) : (
                    displayedSubjectResults.map((item, idx) => {
                      const isSelected = selection.subject === item.slug;
                      const isActive = idx === activeSubjectIndex;
                      return (
                        <li
                          key={item.slug}
                          id={`${listboxId}-opt-${idx}`}
                          role="option"
                          aria-selected={isSelected}
                          aria-disabled={item.disabled || undefined}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            if (!item.disabled) {
                              handleSelectSubject(item.slug);
                            }
                          }}
                          className={`flex min-h-11 items-center justify-between gap-2 px-3 py-2 text-sm sm:min-h-9 ${
                            item.disabled
                              ? "cursor-not-allowed text-ink-muted opacity-65"
                              : isActive
                                ? "cursor-pointer bg-highlight-soft text-ink"
                                : isSelected
                                  ? "cursor-pointer bg-surface-subtle font-medium text-ink"
                                  : "cursor-pointer text-ink hover:bg-surface-subtle"
                          }`}
                        >
                          <span className="min-w-0 break-words">
                            {item.label}
                          </span>
                          <span className="shrink-0 text-xs tabular-nums text-ink-muted">
                            ({item.count})
                          </span>
                        </li>
                      );
                    })
                  )}
                </ul>
                {hasTypedSubject && (
                  <div className="border-t border-rule bg-surface-subtle px-3 py-2">
                    <Link
                      href={searchRecoveryHref}
                      onClick={() => {
                        setIsSubjectOpen(false);
                        setActiveSubjectIndex(-1);
                      }}
                      className="inline-flex min-h-9 w-full items-center justify-between gap-2 text-xs font-medium text-highlight-text hover:underline"
                    >
                      <span className="min-w-0 break-words">
                        Search all papers for &ldquo;{typedSubject}&rdquo;
                      </span>
                      <span aria-hidden="true" className="shrink-0">
                        &rarr;
                      </span>
                    </Link>
                  </div>
                )}
              </div>
            )}

            {!isSubjectOpen && hasTypedSubject && !selection.subject && (
              <p className="text-xs leading-snug text-ink-secondary">
                {correctedTypedSubject && correctedSearchHref ? (
                  <>
                    Did you mean{" "}
                    <Link
                      href={correctedSearchHref}
                      className="font-semibold text-highlight-text underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
                    >
                      &ldquo;{correctedTypedSubject}&rdquo;
                    </Link>
                    ?{" "}
                  </>
                ) : subjectResults.length === 0 ? (
                  "No matching subject option. "
                ) : (
                  "Using typed query. "
                )}
                <Link
                  href={searchRecoveryHref}
                  className="font-medium text-highlight-text underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
                >
                  Search &ldquo;{typedSubject}&rdquo;
                </Link>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={handleApply}
            disabled={ctaAction.disabled}
            className="inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded-control bg-highlight px-5 py-2 text-sm font-semibold whitespace-nowrap text-highlight-ink transition-colors hover:bg-highlight-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-muted sm:w-auto"
          >
            {ctaAction.label}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p
            role="status"
            aria-live="polite"
            className="text-xs font-medium tabular-nums text-ink-secondary"
          >
            {countLabel}
          </p>

          <button
            type="button"
            aria-expanded={mobileFiltersOpen}
            aria-controls={mobileFiltersPanelId}
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-rule-strong bg-background px-3 text-xs font-semibold text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:hidden"
          >
            <span>
              {secondaryFilterCount > 0
                ? `Filters (${secondaryFilterCount} active)`
                : "Filters"}
            </span>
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
              className={`shrink-0 text-ink-muted transition-transform motion-reduce:transition-none ${mobileFiltersOpen ? "rotate-180" : ""}`}
            >
              <path d="M4 6l4 4 4-4" />
            </svg>
          </button>
        </div>

        {/* Secondary filters: collapsed on mobile, compact row on sm+ */}
        <div
          id={mobileFiltersPanelId}
          className={`${mobileFiltersOpen ? "flex" : "hidden"} flex-col gap-3 border-t border-rule pt-3 sm:flex`}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor={deptId}
                className="text-xs font-semibold text-ink"
              >
                Department
              </label>
              <select
                id={deptId}
                value={selection.department ?? ""}
                onChange={(event) => handleDepartmentChange(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background px-3 text-sm text-ink transition-colors hover:border-ink sm:min-h-9 sm:text-xs"
              >
                <option value="">All departments</option>
                <optgroup label="Available now">
                  {availableNowDepts.map((dept) => (
                    <option
                      key={dept.value}
                      value={dept.value}
                      disabled={dept.disabled && selection.department !== dept.value}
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
                      disabled={dept.disabled && selection.department !== dept.value}
                    >
                      {dept.label} ({dept.count})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor={semesterId}
                className="text-xs font-semibold text-ink"
              >
                Semester
              </label>
              <select
                id={semesterId}
                value={selection.semester ?? ""}
                onChange={(event) => handleSemesterChange(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background px-3 text-sm text-ink transition-colors hover:border-ink sm:min-h-9 sm:text-xs"
              >
                <option value="">All semesters</option>
                {options.semesters.map((sem) => (
                  <option
                    key={sem.value}
                    value={sem.value}
                    disabled={sem.disabled && selection.semester !== sem.value}
                  >
                    {sem.label} ({sem.count})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor={examId}
                className="text-xs font-medium text-ink-secondary"
              >
                Exam
              </label>
              <select
                id={examId}
                value={selection.exam ?? ""}
                onChange={(event) => handleExamChange(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-control border border-rule bg-surface px-3 text-sm text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9 sm:text-xs"
              >
                <option value="">All exams</option>
                {options.exams.map((exam) => (
                  <option
                    key={exam.value}
                    value={exam.value}
                    disabled={exam.disabled && selection.exam !== exam.value}
                  >
                    {exam.label} ({exam.count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 border-t border-rule pt-2 sm:grid-cols-2 sm:items-start sm:gap-3">
            <div className="flex min-w-0 flex-col">
              <button
                type="button"
                aria-expanded={isYearOpen}
                aria-controls={isYearOpen ? yearPanelId : undefined}
                onClick={() => setYearOpenToggle((prev) => !(prev ?? selection.year !== null))}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-1 text-left text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink sm:min-h-9"
              >
                <span className="min-w-0 truncate">Year</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {!isYearOpen && selection.year !== null && (
                    <span className="tabular-nums text-[11px] font-semibold text-highlight-text">
                      {selection.year}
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
                  <label htmlFor={yearId} className="sr-only">
                    Year
                  </label>
                  <select
                    id={yearId}
                    value={selection.year !== null ? String(selection.year) : ""}
                    onChange={(event) => handleYearChange(event.target.value)}
                    className="min-h-11 w-full min-w-0 rounded-control border border-rule bg-surface px-3 text-sm text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9 sm:text-xs"
                  >
                    <option value="">All years</option>
                    {options.years.map((yr) => (
                      <option
                        key={yr.value}
                        value={String(yr.value)}
                        disabled={yr.disabled && selection.year !== yr.value}
                      >
                        {yr.label} ({yr.count})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex min-w-0 flex-col border-t border-rule pt-2 sm:border-t-0 sm:pt-0">
              <button
                type="button"
                aria-expanded={isTeacherOpen}
                aria-controls={isTeacherOpen ? teacherPanelId : undefined}
                onClick={() =>
                  setTeacherOpenToggle((prev) => !(prev ?? Boolean(selection.teacher)))
                }
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-1 text-left text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink sm:min-h-9"
              >
                <span className="min-w-0 truncate">Teacher</span>
                <span className="flex min-w-0 max-w-[65%] shrink items-center gap-1.5">
                  {!isTeacherOpen && selection.teacher && (
                    <span className="min-w-0 truncate text-[11px] font-semibold text-highlight-text">
                      {selection.teacher}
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
                  <label htmlFor={teacherId} className="sr-only">
                    Teacher
                  </label>
                  <select
                    id={teacherId}
                    value={selection.teacher ?? ""}
                    onChange={(event) => handleTeacherChange(event.target.value)}
                    className="min-h-11 w-full min-w-0 rounded-control border border-rule bg-surface px-3 text-sm text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink sm:min-h-9 sm:text-xs"
                  >
                    <option value="">All teachers</option>
                    {visibleTeachers.map((teacher) => (
                      <option
                        key={teacher.value}
                        value={teacher.value}
                        disabled={
                          teacher.disabled && selection.teacher !== teacher.value
                        }
                      >
                        {teacher.label} ({teacher.count})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-rule pt-2.5 text-xs leading-relaxed text-ink-muted">
          <p>
            Paper or subject missing?{" "}
            <Link
              href="/request"
              className="font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
            >
              Request
            </Link>{" "}
            or{" "}
            <Link
              href="/contribute"
              className="font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
            >
              contribute
            </Link>{" "}
            it
          </p>

          {prefsHydrated && hasPreferences && rememberedLabel && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="min-w-0 break-words text-ink-secondary">
                Remembered:{" "}
                <span className="font-medium text-ink">{rememberedLabel}</span>
              </span>
              {!preferenceAlreadyApplied && (
                <button
                  type="button"
                  onClick={handleApplyPreference}
                  className="inline-flex min-h-8 items-center rounded-control border border-rule-strong bg-surface px-2.5 font-medium text-ink motion-safe:transition-colors hover:border-ink"
                >
                  Apply
                </button>
              )}
              <button
                type="button"
                onClick={clearPreferences}
                className="inline-flex min-h-8 items-center px-1 font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 motion-safe:transition-colors hover:text-ink hover:decoration-ink"
              >
                Forget
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
