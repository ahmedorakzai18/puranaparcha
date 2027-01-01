"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import PaperRow from "@/components/paper-row";
import { track } from "@/lib/analytics";
import {
  DEPARTMENTS,
  SAMPLE_PAPERS,
  formatAvailabilitySummary,
  formatShortCountLabel,
  getDepartmentBySlug,
  getDepartmentPath,
  getDidYouMeanSuggestions,
  getPaperStatusCounts,
  getPapersForDepartment,
  getVisiblePapers,
  validateSubjectValue,
  type PublicPaper,
} from "@/lib/catalog";
import { buildNormalizedPageUrl } from "@/lib/paper-routes";
import {
  PAGE_SIZE,
  buildSearchHref,
  getAutocompleteSuggestions,
  hasActiveFilters,
  matchesInvalidSearchKey,
  parseSearchFilters,
  removeInvalidSearchFilterHref,
  runSearch,
  setSearchInputDraft,
  syncSearchInputWithUrl,
  type AutocompleteItem,
  type InvalidSearchFilter,
  type InvalidSearchFilterKey,
  type SearchFilters,
  type SearchInputState,
  type SearchSort,
} from "@/lib/search";

function toggleListValue<T extends string | number>(list: T[], value: T): T[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

function formatInvalidSearchFilter(item: InvalidSearchFilter): string {
  const joined = item.values.map((v) => `"${v}"`).join(", ");
  return `Invalid ${item.key}: ${joined}`;
}

function buildSearchHrefPreservingInvalid(
  next: SearchFilters,
  currentParams: URLSearchParams,
  patchedKeys: Set<string>,
): string {
  const baseHref = buildSearchHref(next);
  const invalidFilters = next.invalidFilters ?? [];
  if (invalidFilters.length === 0) {
    return baseHref;
  }
  const qIndex = baseHref.indexOf("?");
  const params = new URLSearchParams(
    qIndex === -1 ? "" : baseHref.slice(qIndex + 1),
  );
  for (const item of invalidFilters) {
    if (patchedKeys.has(item.key)) continue;
    if (item.key === "subject" && patchedKeys.has("course")) continue;
    params.delete(item.key);
    if (item.key === "subject") params.delete("course");
    for (const [k, v] of currentParams.entries()) {
      if (matchesInvalidSearchKey(k, item.key) && v.trim()) {
        params.append(
          item.key === "subject" ? k.trim().toLowerCase() : item.key,
          v,
        );
      }
    }
  }
  const qs = params.toString();
  return qs ? `/search?${qs}` : "/search";
}

type SearchClientProps = {
  papers?: readonly PublicPaper[];
};

export default function SearchClient({ papers }: SearchClientProps) {
  const activePapers = papers ?? SAMPLE_PAPERS;
  const visiblePapers = getVisiblePapers(activePapers);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlKey = searchParams.toString();
  const filters = parseSearchFilters(searchParams);
  const invalidFilters = filters.invalidFilters ?? [];
  const hasInvalidFilters = invalidFilters.length > 0;
  const invalidKeySet = new Set<InvalidSearchFilterKey>(
    invalidFilters.map((item) => item.key),
  );
  const result = runSearch(filters, visiblePapers);
  const archiveCounts = getPaperStatusCounts(visiblePapers);
  const resultCounts = getPaperStatusCounts(result.items);
  const totalSummaryPhrase =
    result.total === result.items.length
      ? formatAvailabilitySummary(resultCounts)
      : result.total === 1
        ? "1 listing"
        : `${result.total} listings`;

  const normalizedPageUrl = buildNormalizedPageUrl(
    pathname,
    searchParams,
    result.page,
  );

  useEffect(() => {
    if (normalizedPageUrl) {
      router.replace(normalizedPageUrl, { scroll: false });
    }
  }, [normalizedPageUrl, router]);

  const [inputState, setInputState] = useState<SearchInputState>(() => ({
    urlKey,
    value: filters.q,
  }));
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [yearOpenToggle, setYearOpenToggle] = useState<boolean | null>(null);
  const [teacherOpenToggle, setTeacherOpenToggle] = useState<boolean | null>(
    null,
  );
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const syncedInput = syncSearchInputWithUrl(inputState, urlKey, filters.q);
  if (syncedInput !== inputState) {
    setInputState(syncedInput);
    setDropdownOpen(false);
    setActiveIndex(-1);
  }
  const inputValue = syncedInput.value;

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        searchBoxRef.current &&
        event.target instanceof Node &&
        !searchBoxRef.current.contains(event.target)
      ) {
        setDropdownOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const hasFilters = hasActiveFilters(filters);

  useEffect(() => {
    if (result.total === 0 && hasFilters) {
      track("search_zero", {
        has_query: Boolean(filters.q),
        dept_count: filters.dept.length,
        exam_count: filters.exam.length,
        year_count: filters.year.length,
      });
    }
  }, [
    filters.dept.length,
    filters.exam.length,
    filters.q,
    filters.year.length,
    hasFilters,
    result.total,
  ]);

  const autocomplete = getAutocompleteSuggestions(inputValue, {
    idPrefix: "search-ac",
    maxPapers: 5,
    papers: visiblePapers,
  });
  const activeSuggestion =
    activeIndex >= 0 && activeIndex < autocomplete.flatItems.length
      ? autocomplete.flatItems[activeIndex]
      : undefined;
  const showAutocomplete =
    dropdownOpen &&
    inputValue.trim().length > 0 &&
    autocomplete.flatItems.length > 0;

  useEffect(() => {
    if (!activeSuggestion) return;
    document.getElementById(activeSuggestion.id)?.scrollIntoView({
      block: "nearest",
    });
  }, [activeSuggestion]);

  function resetLocalInput(nextValue: string) {
    setInputState(setSearchInputDraft(urlKey, nextValue));
    setDropdownOpen(false);
    setActiveIndex(-1);
  }

  function navigateWith(patch: Partial<SearchFilters>) {
    const next: SearchFilters = {
      ...filters,
      ...patch,
      page: patch.page ?? 1,
    };
    const patchedKeys = new Set<string>(Object.keys(patch));
    router.push(
      buildSearchHrefPreservingInvalid(next, searchParams, patchedKeys),
    );
  }

  function handleRemoveInvalidFilter(key: InvalidSearchFilterKey) {
    setDropdownOpen(false);
    setActiveIndex(-1);
    router.push(removeInvalidSearchFilterHref(searchParams, key));
  }

  function handleClearAll() {
    resetLocalInput("");
    setYearOpenToggle(null);
    setTeacherOpenToggle(null);
    track("facet_change", { source: "search_page", action: "clear_all" });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = inputValue.trim();
    resetLocalInput(trimmed);
    track("search_submit", {
      source: "search_page",
      has_query: Boolean(trimmed),
      query_length: trimmed.length,
    });
    navigateWith({ q: trimmed, page: 1 });
  }

  function handleSelectSuggestion(item: AutocompleteItem) {
    resetLocalInput(item.searchQuery ?? "");
    router.push(item.href);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setDropdownOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (event.key === "ArrowDown" && autocomplete.flatItems.length > 0) {
      event.preventDefault();
      setDropdownOpen(true);
      setActiveIndex((prev) => (prev + 1) % autocomplete.flatItems.length);
      return;
    }

    if (event.key === "ArrowUp" && autocomplete.flatItems.length > 0) {
      event.preventDefault();
      setDropdownOpen(true);
      setActiveIndex((prev) =>
        prev <= 0 ? autocomplete.flatItems.length - 1 : prev - 1,
      );
      return;
    }

    if (event.key === "Enter" && showAutocomplete && activeSuggestion) {
      event.preventDefault();
      handleSelectSuggestion(activeSuggestion);
    }
  }

  function handleSortChange(nextSort: SearchSort) {
    track("facet_change", {
      source: "search_page",
      facet: "sort",
      value: nextSort,
    });
    navigateWith({ sort: nextSort, page: 1 });
  }

  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (filters.q) {
    activeChips.push({
      key: `q-${filters.q}`,
      label: `Query: "${filters.q}"`,
      onRemove: () => {
        resetLocalInput("");
        navigateWith({ q: "", page: 1 });
      },
    });
  }
  for (const slug of filters.dept) {
    if (invalidKeySet.has("dept")) continue;
    const name = getDepartmentBySlug(slug)?.name ?? slug;
    activeChips.push({
      key: `dept-${slug}`,
      label: `Department: ${name}`,
      onRemove: () =>
        navigateWith({ dept: filters.dept.filter((item) => item !== slug) }),
    });
  }
  for (const exam of filters.exam) {
    if (invalidKeySet.has("exam")) continue;
    activeChips.push({
      key: `exam-${exam}`,
      label: `Exam: ${exam}`,
      onRemove: () =>
        navigateWith({ exam: filters.exam.filter((item) => item !== exam) }),
    });
  }
  for (const year of filters.year) {
    if (invalidKeySet.has("year")) continue;
    activeChips.push({
      key: `year-${year}`,
      label: `Year: ${year}`,
      onRemove: () =>
        navigateWith({ year: filters.year.filter((item) => item !== year) }),
    });
  }
  for (const course of filters.course) {
    if (invalidKeySet.has("subject")) continue;
    const subjectName = validateSubjectValue(course, visiblePapers)?.name ?? course;
    activeChips.push({
      key: `course-${course}`,
      label: `Subject: ${subjectName}`,
      onRemove: () =>
        navigateWith({
          course: filters.course.filter((item) => item !== course),
        }),
    });
  }
  for (const semester of filters.semester) {
    if (invalidKeySet.has("semester")) continue;
    activeChips.push({
      key: `semester-${semester}`,
      label: `Semester: ${semester}`,
      onRemove: () =>
        navigateWith({
          semester: filters.semester.filter((item) => item !== semester),
        }),
    });
  }
  for (const teacher of filters.teacher) {
    activeChips.push({
      key: `teacher-${teacher}`,
      label: `Teacher: ${teacher}`,
      onRemove: () =>
        navigateWith({
          teacher: filters.teacher.filter((item) => item !== teacher),
        }),
    });
  }
  for (const section of filters.section) {
    activeChips.push({
      key: `section-${section}`,
      label: `Section: ${section}`,
      onRemove: () =>
        navigateWith({
          section: filters.section.filter((item) => item !== section),
        }),
    });
  }
  for (const status of filters.status) {
    if (invalidKeySet.has("status")) continue;
    activeChips.push({
      key: `status-${status}`,
      label: `Status: ${status}`,
      onRemove: () =>
        navigateWith({
          status: filters.status.filter((item) => item !== status),
        }),
    });
  }

  const didYouMean =
    result.total === 0 && filters.q
      ? getDidYouMeanSuggestions(filters.q, 4, visiblePapers)
      : [];

  const blockingFilterSuggestions = result.blockingSuggestions.filter(
    (item) => item.facet !== "q",
  );
  const blockingQuerySuggestion =
    result.blockingSuggestions.find((item) => item.facet === "q") ?? null;

  const highlightTerm = result.appliedCorrection ?? filters.q;

  const requestPrefillParams = new URLSearchParams();
  if (filters.dept[0]) requestPrefillParams.set("dept", filters.dept[0]);
  if (filters.q) requestPrefillParams.set("course", filters.q);
  if (filters.exam[0]) requestPrefillParams.set("exam", filters.exam[0]);
  if (filters.year[0]) requestPrefillParams.set("year", String(filters.year[0]));
  if (filters.semester[0]) requestPrefillParams.set("semester", filters.semester[0]);
  const requestHref = requestPrefillParams.toString()
    ? `/request?${requestPrefillParams.toString()}`
    : "/request";

  const startItem = result.total === 0 ? 0 : (result.page - 1) * PAGE_SIZE + 1;
  const endItem = Math.min(result.page * PAGE_SIZE, result.total);
  const isYearOpen = yearOpenToggle ?? filters.year.length > 0;
  const isTeacherOpen = teacherOpenToggle ?? filters.teacher.length > 0;
  const activeFilterCount = activeChips.length + invalidFilters.length;

  return (
    <div className="flex flex-col gap-5">
      {/* Search input with keyboard-navigable autocomplete */}
      <div ref={searchBoxRef} className="relative">
        <form
          action="/search"
          method="get"
          role="search"
          aria-label="Search past papers archive"
          onSubmit={handleSubmit}
          className="flex flex-col gap-2.5 border border-rule bg-surface p-3.5 sm:flex-row sm:items-end sm:p-4"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <label
              htmlFor="search-page-input"
              className="text-xs font-semibold text-ink-secondary"
            >
              Search papers
            </label>
            <input
              id="search-page-input"
              name="q"
              type="search"
              autoComplete="off"
              value={inputValue}
              onFocus={() => setDropdownOpen(true)}
              onChange={(event) => {
                setInputState(setSearchInputDraft(urlKey, event.target.value));
                setDropdownOpen(true);
                setActiveIndex(-1);
              }}
              onKeyDown={handleInputKeyDown}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={showAutocomplete}
              aria-controls={showAutocomplete ? "search-ac-listbox" : undefined}
              aria-activedescendant={showAutocomplete ? activeSuggestion?.id : undefined}
              placeholder="Search past papers"
              className="min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background px-3 text-sm text-ink placeholder:text-ink-muted sm:min-h-10"
            />
          </div>
          <button
            type="submit"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-control bg-highlight px-5 text-sm font-semibold whitespace-nowrap text-highlight-ink transition-colors hover:bg-highlight-hover sm:min-h-10"
          >
            Search
          </button>
        </form>

        {showAutocomplete && (
          <div
            id="search-ac-listbox"
            role="listbox"
            aria-label="Autocomplete suggestions"
            className="absolute right-0 left-0 z-30 mt-1 max-h-80 overflow-y-auto border border-rule-strong bg-surface shadow-sm"
          >
            {autocomplete.correctedQuery && (
              <div className="border-b border-rule bg-highlight-soft px-3 py-2 text-xs text-ink">
                No exact suggestion for &ldquo;{inputValue.trim()}&rdquo;.
                Showing suggestions for{" "}
                <span className="font-semibold">
                  &ldquo;{autocomplete.correctedQuery}&rdquo;
                </span>
                .
              </div>
            )}
            {autocomplete.groups.map((group, groupIndex) => (
              <div
                key={group.key}
                role="group"
                aria-labelledby={`search-ac-group-${group.key}`}
                className={groupIndex > 0 ? "border-t border-rule" : ""}
              >
                <div
                  id={`search-ac-group-${group.key}`}
                  className="bg-surface-subtle px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
                >
                  {group.heading}
                </div>
                <div className="divide-y divide-rule">
                  {group.items.map((item) => {
                    const isActive = activeSuggestion?.id === item.id;
                    return (
                      <Link
                        key={item.id}
                        id={item.id}
                        href={item.href}
                        role="option"
                        aria-selected={isActive}
                        tabIndex={-1}
                        onClick={() => resetLocalInput(item.searchQuery ?? "")}
                        className={
                          isActive
                            ? "flex min-h-11 items-center justify-between gap-3 bg-highlight-soft px-3 py-2 text-sm text-ink"
                            : "flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm text-ink transition-colors hover:bg-surface-subtle"
                        }
                      >
                        <span className="min-w-0 font-medium break-words">
                          {item.label}
                        </span>
                        <span className="flex shrink-0 items-center gap-2 text-xs">
                          {item.badge && (
                            <span className="text-ink-muted">{item.badge}</span>
                          )}
                          <span className="tabular-nums text-ink-secondary">
                            {item.meta}
                          </span>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Explicit notice when spelling tolerance showed results — never silently changes query */}
      {result.appliedCorrection && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 border border-rule bg-highlight-soft px-4 py-3 text-xs text-ink sm:text-sm"
        >
          <span>
            No exact matches for{" "}
            <span className="font-semibold">&ldquo;{filters.q}&rdquo;</span>.
            Showing results for{" "}
            <span className="font-semibold">
              &ldquo;{result.appliedCorrection}&rdquo;
            </span>
            .
          </span>
          <Link
            href={buildSearchHref({
              ...filters,
              q: result.appliedCorrection,
              page: 1,
            })}
            className="inline-flex min-h-9 items-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium text-ink hover:border-ink hover:bg-surface-subtle"
          >
            Search for &ldquo;{result.appliedCorrection}&rdquo; instead
          </Link>
        </div>
      )}

      {/* Explicit invalid filter warning — never silently broaden results */}
      {hasInvalidFilters && (
        <div
          role="alert"
          className="flex flex-col gap-3 border border-rule-strong bg-highlight-soft px-4 py-3 text-xs leading-relaxed text-ink sm:text-sm"
        >
          <p>
            <span className="font-semibold">Invalid filter:</span>{" "}
            {invalidFilters.map(formatInvalidSearchFilter).join("; ")}. No
            unrelated papers are shown.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {invalidFilters.map((item) => (
              <button
                key={`alert-${item.key}`}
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
            <Link
              href="/search"
              onClick={handleClearAll}
              className="inline-flex min-h-9 items-center px-2 text-xs font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
            >
              Clear all filters
            </Link>
          </div>
        </div>
      )}

      {/* Interpreted filter chips */}
      {(activeChips.length > 0 || hasInvalidFilters) && (
        <div
          aria-label="Active search filters"
          className="flex flex-wrap items-center gap-2"
        >
          {invalidFilters.map((item) => (
            <button
              key={`invalid-chip-${item.key}`}
              type="button"
              onClick={() => handleRemoveInvalidFilter(item.key)}
              aria-label={`Remove invalid ${item.key} filter`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-rule-strong bg-highlight-soft px-2.5 text-xs font-medium text-ink transition-colors hover:border-ink"
            >
              <span>{formatInvalidSearchFilter(item)}</span>
              <span aria-hidden="true" className="text-ink-muted">
                &times;
              </span>
            </button>
          ))}
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onRemove}
              aria-label={`Remove ${chip.label}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-rule-strong bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
            >
              <span>{chip.label}</span>
              <span aria-hidden="true" className="text-ink-muted">
                &times;
              </span>
            </button>
          ))}
          <Link
            href="/search"
            onClick={handleClearAll}
            className="inline-flex min-h-9 items-center px-2 text-xs font-semibold text-highlight-text underline underline-offset-2"
          >
            Clear all
          </Link>
        </div>
      )}

      {/* Main layout: facet sidebar + results */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-8">
        <aside
          aria-label="Search filters"
          className="min-w-0 flex flex-col gap-3 border border-rule bg-surface p-3.5 sm:p-4 lg:p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="hidden text-xs font-semibold uppercase tracking-wider text-ink-muted lg:block">
              Filters
            </h2>
            <button
              type="button"
              aria-expanded={mobileFiltersOpen}
              aria-controls="search-filters-panel"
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
          </div>

          <div
            id="search-filters-panel"
            className={`${mobileFiltersOpen ? "flex" : "hidden"} flex-col gap-3 lg:flex`}
          >
          {/* Department */}
          <div className="min-w-0 border-t border-rule pt-2.5">
            <fieldset className="min-w-0 flex flex-col gap-1.5">
              <legend className="text-xs font-semibold text-ink">Department</legend>
              <div className="flex max-h-52 flex-col gap-0.5 overflow-y-auto pr-1 lg:max-h-none lg:overflow-visible lg:pr-0">
                {result.facets.department.map((option) => (
                  <label
                    key={option.value}
                    className="flex min-h-9 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-control px-1.5 text-xs text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={option.active}
                        onChange={() => {
                          track("facet_change", {
                            source: "search_page",
                            facet: "dept",
                            value: option.value,
                          });
                          navigateWith({
                            dept: toggleListValue(filters.dept, option.value),
                          });
                        }}
                        className="h-4 w-4 shrink-0 accent-[var(--highlight)]"
                      />
                      <span className="min-w-0 truncate">{option.label}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-ink-muted">
                      {option.count}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          {/* Semester */}
          <div className="border-t border-rule pt-2.5">
            <fieldset className="flex flex-col gap-1.5">
              <legend className="text-xs font-semibold text-ink">Semester</legend>
              {result.facets.semester.map((option) => (
                <label
                  key={option.value}
                  className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-control px-1.5 text-xs text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={option.active}
                      onChange={() => {
                        track("facet_change", {
                          source: "search_page",
                          facet: "semester",
                          value: option.value,
                        });
                        navigateWith({
                          semester: toggleListValue(filters.semester, option.value),
                        });
                      }}
                      className="h-4 w-4 accent-[var(--highlight)]"
                    />
                    <span>{option.label}</span>
                  </span>
                  <span className="tabular-nums text-ink-muted">{option.count}</span>
                </label>
              ))}
            </fieldset>
          </div>

          {/* Exam */}
          <div className="border-t border-rule pt-2.5">
            <fieldset className="flex flex-col gap-1.5">
              <legend className="text-xs font-semibold text-ink">Exam type</legend>
              {result.facets.exam.map((option) => (
                <label
                  key={option.value}
                  className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-control px-1.5 text-xs text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={option.active}
                      onChange={() => {
                        track("facet_change", {
                          source: "search_page",
                          facet: "exam",
                          value: option.value,
                        });
                        navigateWith({
                          exam: toggleListValue(filters.exam, option.value),
                        });
                      }}
                      className="h-4 w-4 accent-[var(--highlight)]"
                    />
                    <span>{option.label}</span>
                  </span>
                  <span className="tabular-nums text-ink-muted">{option.count}</span>
                </label>
              ))}
            </fieldset>
          </div>

          {/* Year (collapsible) */}
          <div className="flex flex-col border-t border-rule pt-2">
            <button
              type="button"
              aria-expanded={isYearOpen}
              aria-controls={isYearOpen ? "search-facet-year-panel" : undefined}
              onClick={() =>
                setYearOpenToggle((prev) => !(prev ?? filters.year.length > 0))
              }
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-1.5 text-left text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle sm:min-h-9"
            >
              <span>Year</span>
              <span className="flex shrink-0 items-center gap-1.5">
                {!isYearOpen && filters.year.length > 0 && (
                  <span className="tabular-nums text-[11px] font-semibold text-highlight-text">
                    {filters.year.length === 1
                      ? String(filters.year[0])
                      : `${filters.year.length} selected`}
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
              <fieldset
                id="search-facet-year-panel"
                className="flex flex-col gap-1 pt-1.5"
              >
                <legend className="sr-only">Year</legend>
                {result.facets.year.map((option) => {
                  const yearNum = Number(option.value);
                  return (
                    <label
                      key={option.value}
                      className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-control px-1.5 text-xs text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={option.active}
                          onChange={() => {
                            track("facet_change", {
                              source: "search_page",
                              facet: "year",
                              value: option.value,
                            });
                            navigateWith({
                              year: toggleListValue(filters.year, yearNum),
                            });
                          }}
                          className="h-4 w-4 accent-[var(--highlight)]"
                        />
                        <span className="tabular-nums">{option.label}</span>
                      </span>
                      <span className="tabular-nums text-ink-muted">
                        {option.count}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}
          </div>

          {/* Teacher facet (collapsible) — only shown when recorded values exist */}
          {result.facets.teacher.length > 0 && (
            <div className="min-w-0 flex flex-col border-t border-rule pt-2">
              <button
                type="button"
                aria-expanded={isTeacherOpen}
                aria-controls={
                  isTeacherOpen ? "search-facet-teacher-panel" : undefined
                }
                onClick={() =>
                  setTeacherOpenToggle(
                    (prev) => !(prev ?? filters.teacher.length > 0),
                  )
                }
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-1.5 text-left text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle sm:min-h-9"
              >
                <span className="min-w-0 truncate">Teacher</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {!isTeacherOpen && filters.teacher.length > 0 && (
                    <span className="tabular-nums text-[11px] font-semibold text-highlight-text">
                      {filters.teacher.length} selected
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
                <fieldset
                  id="search-facet-teacher-panel"
                  className="min-w-0 flex flex-col gap-1 pt-1.5"
                >
                  <legend className="sr-only">Teacher</legend>
                  {result.facets.teacher.map((option) => (
                    <label
                      key={option.value}
                      className="flex min-h-9 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-control px-1.5 text-xs text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={option.active}
                          onChange={() =>
                            navigateWith({
                              teacher: toggleListValue(
                                filters.teacher,
                                option.value,
                              ),
                            })
                          }
                          className="h-4 w-4 shrink-0 accent-[var(--highlight)]"
                        />
                        <span className="min-w-0 truncate">{option.label}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-ink-muted">
                        {option.count}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          )}

          {/* Section facet — only shown when recorded values exist */}
          {result.facets.section.length > 0 && (
            <div className="min-w-0 border-t border-rule pt-2.5">
              <fieldset className="min-w-0 flex flex-col gap-1.5">
                <legend className="text-xs font-semibold text-ink">
                  Section / group
                </legend>
                {result.facets.section.map((option) => (
                  <label
                    key={option.value}
                    className="flex min-h-9 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-control px-1.5 text-xs text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={option.active}
                        onChange={() =>
                          navigateWith({
                            section: toggleListValue(filters.section, option.value),
                          })
                        }
                        className="h-4 w-4 shrink-0 accent-[var(--highlight)]"
                      />
                      <span className="min-w-0 truncate">{option.label}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-ink-muted">
                      {option.count}
                    </span>
                  </label>
                ))}
              </fieldset>
            </div>
          )}

          </div>
        </aside>

        {/* Results area */}
        <section
          aria-label="Search results"
          className="flex min-w-0 flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p
              role="status"
              aria-live="polite"
              className="text-sm text-ink-secondary"
            >
              {result.total === 0
                ? highlightTerm
                  ? `No papers found for "${highlightTerm}"`
                  : "0 matching listings"
                : `Showing ${startItem}–${endItem} of ${totalSummaryPhrase}${highlightTerm ? ` for "${highlightTerm}"` : ""}`}
            </p>

            <div className="flex items-center gap-2">
              <label
                htmlFor="search-sort-select"
                className="text-xs font-medium text-ink-secondary"
              >
                Sort
              </label>
              <select
                id="search-sort-select"
                value={filters.sort}
                onChange={(event) =>
                  handleSortChange(event.target.value as SearchSort)
                }
                className="min-h-10 rounded-control border border-rule-strong bg-surface px-2.5 text-xs font-medium text-ink"
              >
                <option value="best">Best match</option>
                <option value="year">Year (newest first)</option>
                <option value="course">Course (A–Z)</option>
                <option value="recent">Recently added</option>
              </select>
            </div>
          </div>

          {result.matchingDepartments.length > 0 && (
            <section
              aria-labelledby="search-dept-matches-heading"
              className="flex flex-col gap-2"
            >
              <h2
                id="search-dept-matches-heading"
                className="text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Matching departments
              </h2>
              <ul className="divide-y divide-rule border border-rule bg-surface">
                {result.matchingDepartments.map((dept) => {
                  const deptPapers = getPapersForDepartment(
                    dept.slug,
                    visiblePapers,
                  );
                  return (
                    <li key={dept.slug}>
                      <Link
                        href={getDepartmentPath(dept.slug)}
                        className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5 text-sm text-ink hover:bg-surface-subtle"
                      >
                        <span className="font-medium break-words">
                          {dept.name}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-ink-secondary">
                          {formatShortCountLabel(deptPapers)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {result.total === 0 ? (
            <div className="flex flex-col items-start gap-4 border border-dashed border-rule-strong bg-surface px-4 py-6 sm:px-5 sm:py-7">
              <div className="flex flex-col gap-1.5">
                <h2 className="text-base font-semibold text-ink">
                  {hasInvalidFilters
                    ? "Filter needs attention"
                    : filters.status.length === 1 &&
                        filters.status[0] === "Real" &&
                        archiveCounts.real === 0
                      ? "No real papers have been published yet"
                      : filters.q
                        ? `No papers found for "${filters.q}"`
                        : "No listings match your selected filters"}
                </h2>
                <p className="max-w-xl text-sm text-ink-secondary">
                  {hasInvalidFilters
                    ? "One or more filter values in the URL are unsupported. Remove the flagged filter or clear all filters to browse matching listings. We never substitute unrelated papers."
                    : filters.status.length === 1 &&
                        filters.status[0] === "Real" &&
                        archiveCounts.real === 0 &&
                        archiveCounts.sample > 0
                      ? `Only ${formatAvailabilitySummary(archiveCounts)} ${archiveCounts.sample === 1 ? "is" : "are"} available.`
                      : archiveCounts.visible === 0
                        ? "No listings are available yet."
                        : filters.q && blockingFilterSuggestions.length > 0
                          ? `No papers matched "${filters.q}" with the active filters. Remove a filter below to see matching listings. The archive currently holds ${formatAvailabilitySummary(archiveCounts)}.${
                              archiveCounts.real === 0
                                ? " No real paper files are attached yet."
                                : ""
                            }`
                          : filters.q && blockingQuerySuggestion
                            ? `No papers matched "${filters.q}" with the active filters. Clear your search below to see the remaining listings. The archive currently holds ${formatAvailabilitySummary(archiveCounts)}.${
                                archiveCounts.real === 0
                                  ? " No real paper files are attached yet."
                                  : ""
                              }`
                          : `${filters.q ? "Try checking your spelling or using fewer keywords. " : ""}The archive currently holds ${formatAvailabilitySummary(archiveCounts)}.${
                              archiveCounts.real === 0
                                ? " No real paper files are attached yet."
                                : ""
                            }`}
                </p>
              </div>

              {didYouMean.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-semibold text-ink-secondary">
                    Did you mean:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {didYouMean.map((suggestion) => (
                      <Link
                        key={suggestion}
                        href={buildSearchHref({
                          ...filters,
                          q: suggestion,
                          page: 1,
                        })}
                        className="inline-flex min-h-9 items-center rounded-control border border-rule-strong bg-background px-3 text-xs font-medium text-ink hover:border-ink hover:bg-surface-subtle"
                      >
                        {suggestion}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {blockingFilterSuggestions.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-semibold text-ink-secondary">
                    {filters.q
                      ? "Remove a filter to keep your search:"
                      : "Remove a filter to see results:"}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {blockingFilterSuggestions.map((blocking) => (
                      <button
                        key={blocking.facet}
                        type="button"
                        onClick={() => {
                          if (blocking.facet === "dept")
                            navigateWith({ dept: [] });
                          else if (blocking.facet === "exam")
                            navigateWith({ exam: [] });
                          else if (blocking.facet === "year")
                            navigateWith({ year: [] });
                          else if (blocking.facet === "course")
                            navigateWith({ course: [] });
                          else if (blocking.facet === "semester")
                            navigateWith({ semester: [] });
                          else if (blocking.facet === "teacher")
                            navigateWith({ teacher: [] });
                          else if (blocking.facet === "section")
                            navigateWith({ section: [] });
                          else if (blocking.facet === "status")
                            navigateWith({ status: [] });
                        }}
                        className="inline-flex min-h-9 items-center rounded-control border border-rule-strong bg-background px-3 text-xs font-medium text-ink hover:border-ink hover:bg-surface-subtle"
                      >
                        Remove {blocking.label} ({blocking.resultCount}{" "}
                        {blocking.resultCount === 1 ? "result" : "results"})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {blockingQuerySuggestion && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-semibold text-ink-secondary">
                    Or change your search:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        resetLocalInput("");
                        navigateWith({ q: "" });
                      }}
                      className="inline-flex min-h-9 items-center rounded-control border border-rule-strong bg-background px-3 text-xs font-medium text-ink hover:border-ink hover:bg-surface-subtle"
                    >
                      Clear search &ldquo;{filters.q}&rdquo; (
                      {blockingQuerySuggestion.resultCount}{" "}
                      {blockingQuerySuggestion.resultCount === 1
                        ? "result"
                        : "results"}
                      )
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5 pt-1">
                <Link
                  href={requestHref}
                  onClick={() =>
                    track("request_click", { source: "search_zero" })
                  }
                  className="inline-flex min-h-11 items-center justify-center rounded-control bg-highlight px-4 text-sm font-semibold text-highlight-ink hover:bg-highlight-hover sm:min-h-10"
                >
                  Request this paper
                </Link>
                <Link
                  href="/papers"
                  className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle sm:min-h-10"
                >
                  Browse {DEPARTMENTS.length} departments
                </Link>
                <Link
                  href="/search"
                  onClick={handleClearAll}
                  className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle sm:min-h-10"
                >
                  Clear all filters
                </Link>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-rule border border-rule bg-surface">
              {result.items.map((paper) => (
                <PaperRow
                  key={paper.id}
                  paper={paper}
                  showDepartment
                  showExamAndYear
                  highlightQuery={highlightTerm}
                  exactCodeMatch={result.exactCodeMatchIds.has(paper.id)}
                />
              ))}
            </ul>
          )}

          {/* Numbered pagination (20 per page) */}
          {result.totalPages > 1 && (
            <nav
              aria-label="Search results pagination"
              className="flex flex-wrap items-center justify-center gap-1.5 pt-2"
            >
              {result.page > 1 && (
                <Link
                  href={buildSearchHref({ ...filters, page: result.page - 1 })}
                  className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-subtle"
                >
                  &larr; Prev
                </Link>
              )}
              {Array.from({ length: result.totalPages }, (_, i) => i + 1).map(
                (pageNumber) => {
                  const isCurrent = pageNumber === result.page;
                  return (
                    <Link
                      key={pageNumber}
                      href={buildSearchHref({ ...filters, page: pageNumber })}
                      aria-current={isCurrent ? "page" : undefined}
                      className={
                        isCurrent
                          ? "inline-flex min-h-10 min-w-10 items-center justify-center rounded-control bg-highlight px-3 text-xs font-semibold tabular-nums text-highlight-ink"
                          : "inline-flex min-h-10 min-w-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium tabular-nums text-ink hover:bg-surface-subtle"
                      }
                    >
                      {pageNumber}
                    </Link>
                  );
                },
              )}
              {result.page < result.totalPages && (
                <Link
                  href={buildSearchHref({ ...filters, page: result.page + 1 })}
                  className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-subtle"
                >
                  Next &rarr;
                </Link>
              )}
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
