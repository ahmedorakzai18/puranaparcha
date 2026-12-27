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
  PREVIEW_DEPARTMENT_SLUG,
  type ExamType,
} from "@/lib/catalog";
import {
  getCascadingFilterOptions,
  getMatchSummary,
  getSubjectAutoFill,
  lookupSubjects,
  type FilterSelection,
} from "@/lib/filters";
import { buildResultsUrl } from "@/lib/paper-routes";

const STORAGE_KEY = "purana-parcha-home-filters";

const EMPTY_SELECTION: FilterSelection = {
  department: null,
  semester: null,
  subject: null,
  exam: null,
  year: null,
  teacher: null,
};

const listeners = new Set<() => void>();

function notifyStorageListeners() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribeStorage(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getStorageSnapshot(): string {
  try {
    return sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function getServerSnapshot(): string {
  return "";
}

function parseStoredSelection(raw: string): FilterSelection {
  if (!raw) return EMPTY_SELECTION;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const exam =
      parsed.exam === "Midterm" || parsed.exam === "Final" ? parsed.exam : null;
    const year =
      typeof parsed.year === "number" && Number.isInteger(parsed.year)
        ? parsed.year
        : null;
    return {
      department:
        typeof parsed.department === "string" && parsed.department
          ? parsed.department
          : null,
      semester:
        typeof parsed.semester === "string" && parsed.semester
          ? parsed.semester
          : null,
      subject:
        typeof parsed.subject === "string" && parsed.subject
          ? parsed.subject
          : null,
      exam,
      year,
      teacher:
        typeof parsed.teacher === "string" && parsed.teacher
          ? parsed.teacher
          : null,
    };
  } catch {
    return EMPTY_SELECTION;
  }
}

function writeStoredSelection(selection: FilterSelection) {
  try {
    const hasAny =
      Boolean(selection.department) ||
      Boolean(selection.semester) ||
      Boolean(selection.subject) ||
      Boolean(selection.exam) ||
      selection.year !== null ||
      Boolean(selection.teacher);
    if (!hasAny) {
      sessionStorage.removeItem(STORAGE_KEY);
    } else {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(selection));
    }
  } catch {
    // Ignore storage errors (e.g. restricted browsing contexts).
  }
  notifyStorageListeners();
}

function clearStoredSelection() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
  notifyStorageListeners();
}

function pruneIncompatible(
  next: FilterSelection,
  changed: keyof FilterSelection,
): FilterSelection {
  if (getMatchSummary(next).count > 0) return next;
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
      if (getMatchSummary(result).count > 0) break;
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

export default function HomeFilterCard() {
  const router = useRouter();
  const baseId = useId();
  const deptId = `${baseId}-department`;
  const semesterId = `${baseId}-semester`;
  const subjectId = `${baseId}-subject`;
  const listboxId = `${baseId}-subject-listbox`;
  const examId = `${baseId}-exam`;
  const yearId = `${baseId}-year`;
  const teacherId = `${baseId}-teacher`;

  const storedRaw = useSyncExternalStore(
    subscribeStorage,
    getStorageSnapshot,
    getServerSnapshot,
  );
  const selection = useMemo(
    () => parseStoredSelection(storedRaw),
    [storedRaw],
  );

  // null means "show selected subject label"; non-null means user is actively typing.
  const [subjectInput, setSubjectInput] = useState<string | null>(null);
  const [isSubjectOpen, setIsSubjectOpen] = useState(false);
  const [activeSubjectIndex, setActiveSubjectIndex] = useState(-1);
  const comboboxWrapperRef = useRef<HTMLDivElement | null>(null);

  const options = useMemo(
    () => getCascadingFilterOptions(selection),
    [selection],
  );
  const matchSummary = useMemo(() => getMatchSummary(selection), [selection]);

  const hasActiveFilter =
    Boolean(selection.department) ||
    Boolean(selection.semester) ||
    Boolean(selection.subject) ||
    Boolean(selection.exam) ||
    selection.year !== null ||
    Boolean(selection.teacher);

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
    const raw = lookupSubjects(query);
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
  }, [subjectInput, subjectCountMap]);

  // Only show teachers recorded in the current subject/filter scope (+ "Unidentified" if in data).
  const visibleTeachers = useMemo(() => {
    return options.teachers.filter(
      (opt) => opt.count > 0 || selection.teacher === opt.value,
    );
  }, [options.teachers, selection.teacher]);

  function updateSelection(next: FilterSelection) {
    writeStoredSelection(next);
  }

  function handleDepartmentChange(value: string) {
    const next = pruneIncompatible(
      { ...selection, department: value || null },
      "department",
    );
    if (!next.subject) setSubjectInput(null);
    updateSelection(next);
  }

  function handleSemesterChange(value: string) {
    const next = pruneIncompatible(
      { ...selection, semester: value || null },
      "semester",
    );
    if (!next.subject) setSubjectInput(null);
    updateSelection(next);
  }

  function handleSelectSubject(slug: string) {
    const autoFill = getSubjectAutoFill(slug);
    const nextBase: FilterSelection = {
      ...selection,
      subject: slug,
      department: autoFill?.department ?? selection.department,
      semester: autoFill?.semester ?? selection.semester,
    };
    const next = pruneIncompatible(nextBase, "subject");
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
      setSubjectInput(null);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isSubjectOpen) {
        setIsSubjectOpen(true);
      }
      const enabledIndices = subjectResults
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
      const enabledIndices = subjectResults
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
    if (event.key === "Enter" && isSubjectOpen) {
      const activeItem =
        activeSubjectIndex >= 0
          ? subjectResults[activeSubjectIndex]
          : undefined;
      if (activeItem && !activeItem.disabled) {
        event.preventDefault();
        handleSelectSubject(activeItem.slug);
      } else if (subjectResults.length === 1 && !subjectResults[0].disabled) {
        event.preventDefault();
        handleSelectSubject(subjectResults[0].slug);
      }
    }
  }

  function handleExamChange(value: string) {
    const exam: ExamType | null =
      value === "Midterm" || value === "Final" ? value : null;
    updateSelection(pruneIncompatible({ ...selection, exam }, "exam"));
  }

  function handleYearChange(value: string) {
    const year = /^\d{4}$/.test(value) ? Number(value) : null;
    updateSelection(pruneIncompatible({ ...selection, year }, "year"));
  }

  function handleTeacherChange(value: string) {
    updateSelection(
      pruneIncompatible({ ...selection, teacher: value || null }, "teacher"),
    );
  }

  function handleReset() {
    setSubjectInput(null);
    setIsSubjectOpen(false);
    setActiveSubjectIndex(-1);
    clearStoredSelection();
  }

  function handleApply() {
    if (!hasActiveFilter || matchSummary.count === 0) return;
    if (matchSummary.count === 1 && matchSummary.singleMatchPath) {
      router.push(matchSummary.singleMatchPath);
      return;
    }
    router.push(buildResultsUrl(selection));
  }

  const countLabel =
    matchSummary.count === 1
      ? "1 paper matches"
      : `${matchSummary.count} papers match`;

  const ctaLabel =
    matchSummary.count === 1
      ? "Open paper"
      : `Show ${matchSummary.count} papers`;

  const activeDescendant =
    isSubjectOpen &&
    activeSubjectIndex >= 0 &&
    activeSubjectIndex < subjectResults.length
      ? `${listboxId}-opt-${activeSubjectIndex}`
      : undefined;

  return (
    <section
      aria-labelledby={`${baseId}-heading`}
      className="border border-rule bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4">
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

        {/* Primary row: Department, Semester, Subject */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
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
              className="min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background px-3 text-sm text-ink transition-colors hover:border-ink sm:min-h-10"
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
              className="min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background px-3 text-sm text-ink transition-colors hover:border-ink sm:min-h-10"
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

          <div
            ref={comboboxWrapperRef}
            className="relative flex min-w-0 flex-col gap-1"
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
              setSubjectInput(null);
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
                placeholder="Type code or name (e.g. DS)"
                value={displayedSubjectValue}
                onFocus={() => {
                  setIsSubjectOpen(true);
                  if (selection.subject && subjectInput === null) {
                    setSubjectInput("");
                  }
                }}
                onChange={(event) => {
                  const val = event.target.value;
                  setSubjectInput(val);
                  setIsSubjectOpen(true);
                  setActiveSubjectIndex(-1);
                  if (val.trim() === "" && selection.subject) {
                    updateSelection({ ...selection, subject: null });
                  }
                }}
                onKeyDown={handleSubjectKeyDown}
                className="min-h-11 w-full min-w-0 rounded-control border border-rule-strong bg-background py-2 pl-3 pr-9 text-sm text-ink placeholder:text-ink-muted transition-colors hover:border-ink sm:min-h-10"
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
              <ul
                id={listboxId}
                role="listbox"
                aria-label="Matching subjects"
                className="absolute top-full left-0 z-30 mt-1 max-h-60 w-full overflow-y-auto divide-y divide-rule border border-rule-strong bg-surface shadow-sm"
              >
                {subjectResults.length === 0 ? (
                  <li className="px-3 py-2.5 text-xs text-ink-muted">
                    No matching subjects
                  </li>
                ) : (
                  subjectResults.map((item, idx) => {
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
                        <span className="min-w-0 break-words">{item.label}</span>
                        <span className="shrink-0 text-xs tabular-nums text-ink-muted">
                          ({item.count})
                        </span>
                      </li>
                    );
                  })
                )}
              </ul>
            )}
          </div>
        </div>

        {/* Secondary row (lighter visual weight): Exam, Year, Teacher */}
        <div className="grid grid-cols-1 gap-3 border-t border-rule pt-3 sm:grid-cols-3">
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

          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor={yearId}
              className="text-xs font-medium text-ink-secondary"
            >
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

          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor={teacherId}
              className="text-xs font-medium text-ink-secondary"
            >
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
        </div>

        <p className="order-1 border-t border-rule pt-3 text-xs leading-relaxed text-ink-muted sm:order-2">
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

        {/* Sticky action bar at bottom of filter card only on mobile */}
        <div className="sticky bottom-0 z-20 order-2 -mx-4 -mb-4 flex flex-col gap-2 border-t border-rule bg-surface px-4 py-3 sm:static sm:order-1 sm:mx-0 sm:mb-0 sm:flex-row sm:items-center sm:justify-between sm:bg-transparent sm:px-0 sm:pb-0 sm:pt-3">
          <p
            role="status"
            aria-live="polite"
            className="text-xs font-medium tabular-nums text-ink-secondary sm:text-sm"
          >
            {countLabel}
          </p>

          <button
            type="button"
            onClick={handleApply}
            disabled={!hasActiveFilter || matchSummary.count === 0}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-control bg-highlight px-5 py-2 text-sm font-semibold text-highlight-ink transition-colors hover:bg-highlight-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-muted sm:min-h-10 sm:w-auto"
          >
            {ctaLabel}
          </button>
        </div>
      </div>
    </section>
  );
}
