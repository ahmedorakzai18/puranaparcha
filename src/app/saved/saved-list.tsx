"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type MouseEvent } from "react";
import SaveButton from "@/components/save-button";
import {
  SAMPLE_PAPERS,
  formatCourseHeading,
  formatSemester,
  formatShortCountLabel,
  getAllCourses,
  getCoursePath,
  getDepartmentBySlug,
  getPaperPath,
  getPaperStatusCounts,
  getVisiblePapers,
  type PublicPaper,
  type SamplePaper,
} from "@/lib/catalog";
import { useRecentlyViewedPaperIds } from "@/lib/recently-viewed";
import { useSavedPaperIds } from "@/lib/saved-papers";

type SavedSort = "recent" | "year" | "course" | "dept";
type SavedGroupBy = "none" | "dept" | "semester";

type UndoState =
  | { kind: "single"; paperId: string; title: string; index: number }
  | { kind: "all"; ids: string[] }
  | null;

type SavedListProps = {
  papers?: readonly PublicPaper[];
};

function subscribeOnline(callback: () => void) {
  window.addEventListener("offline", callback);
  window.addEventListener("online", callback);
  return () => {
    window.removeEventListener("offline", callback);
    window.removeEventListener("online", callback);
  };
}

export default function SavedList({ papers }: SavedListProps) {
  const {
    savedIds,
    isHydrated,
    removeSaved,
    restoreSaved,
    clearSaved,
    replaceSaved,
  } = useSavedPaperIds();
  const { recentIds, clearRecent } = useRecentlyViewedPaperIds();
  const [confirmClear, setConfirmClear] = useState(false);
  const [sortBy, setSortBy] = useState<SavedSort>("recent");
  const [groupBy, setGroupBy] = useState<SavedGroupBy>("none");
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [undoState, setUndoState] = useState<UndoState>(null);
  const [offlineOpenTitle, setOfflineOpenTitle] = useState<string | null>(null);
  const isOffline = useSyncExternalStore(
    subscribeOnline,
    () => !navigator.onLine,
    () => false,
  );

  useEffect(() => {
    function handleOnline() {
      setOfflineOpenTitle(null);
    }
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, []);

  if (!isHydrated) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex min-h-[12.5rem] flex-col justify-center gap-3 border border-rule bg-surface px-4 py-6 sm:px-5"
      >
        <div className="h-5 w-56 max-w-full animate-pulse rounded-control bg-surface-subtle" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded-control bg-surface-subtle" />
        <div className="flex flex-wrap gap-2 pt-1">
          <div className="h-10 w-36 animate-pulse rounded-control bg-surface-subtle" />
          <div className="h-10 w-32 animate-pulse rounded-control bg-surface-subtle" />
        </div>
        <span className="sr-only">Checking saved listings on this device...</span>
      </div>
    );
  }

  const visiblePapers = getVisiblePapers(papers ?? SAMPLE_PAPERS);
  const popularCourses = getAllCourses(visiblePapers);
  const archiveCounts = getPaperStatusCounts(visiblePapers);
  const visibleById = new Map(visiblePapers.map((paper) => [paper.id, paper]));
  const savedPapers = savedIds
    .map((id) => visibleById.get(id))
    .filter((paper): paper is NonNullable<typeof paper> => paper !== undefined);
  const unavailableIds = savedIds.filter((id) => !visibleById.has(id));
  const totalSavedCount = savedPapers.length + unavailableIds.length;

  const recentPapers = recentIds
    .map((id) => visibleById.get(id))
    .filter((paper): paper is NonNullable<typeof paper> => paper !== undefined)
    .slice(0, 6);

  const deptCountsMap = new Map<string, { slug: string; name: string; count: number }>();
  for (const paper of savedPapers) {
    const existing = deptCountsMap.get(paper.department);
    if (existing) {
      existing.count += 1;
    } else {
      deptCountsMap.set(paper.department, {
        slug: paper.department,
        name: getDepartmentBySlug(paper.department)?.name ?? paper.department,
        count: 1,
      });
    }
  }
  const savedDepartments = Array.from(deptCountsMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const effectiveDeptFilter =
    deptFilter !== "all" && deptCountsMap.has(deptFilter) ? deptFilter : "all";

  const filteredSavedPapers =
    effectiveDeptFilter === "all"
      ? savedPapers
      : savedPapers.filter((paper) => paper.department === effectiveDeptFilter);

  const sortedPapers = [...filteredSavedPapers].sort((a, b) => {
    if (sortBy === "year") {
      return b.year - a.year || a.course.localeCompare(b.course);
    }
    if (sortBy === "course") {
      return a.course.localeCompare(b.course) || b.year - a.year;
    }
    if (sortBy === "dept") {
      const deptA = getDepartmentBySlug(a.department)?.name ?? a.department;
      const deptB = getDepartmentBySlug(b.department)?.name ?? b.department;
      return deptA.localeCompare(deptB) || a.course.localeCompare(b.course);
    }
    // "recent": preserve savedIds order (newest saved first)
    return 0;
  });

  const groupedPapers: Array<{ key: string; label: string; items: SamplePaper[] }> = [];
  if (groupBy === "none") {
    groupedPapers.push({ key: "all", label: "", items: sortedPapers });
  } else {
    const groupMap = new Map<string, { label: string; items: SamplePaper[] }>();
    for (const paper of sortedPapers) {
      const label =
        groupBy === "dept"
          ? (getDepartmentBySlug(paper.department)?.name ?? paper.department)
          : formatSemester(paper.semester);
      const existing = groupMap.get(label);
      if (existing) {
        existing.items.push(paper);
      } else {
        groupMap.set(label, { label, items: [paper] });
      }
    }
    const sortedGroups = Array.from(groupMap.entries()).sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    for (const [key, val] of sortedGroups) {
      groupedPapers.push({ key, label: val.label, items: val.items });
    }
  }

  function renderSavedPaperRow(paper: SamplePaper) {
    const departmentName =
      getDepartmentBySlug(paper.department)?.name ?? paper.department;
    const paperHref = getPaperPath(paper);

    return (
      <li
        key={paper.id}
        className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={paperHref}
              onClick={(event) => handleOpenSaved(event, paper.title)}
              className="text-sm font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink break-words"
            >
              {paper.title}
            </Link>
            <span
              className={
                paper.status === "Sample"
                  ? "rounded-full bg-highlight-soft px-2 py-0.5 text-[11px] font-semibold tracking-wide text-highlight-text"
                  : "rounded-full border border-rule-strong bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold tracking-wide text-ink"
              }
            >
              {paper.status === "Sample" ? "SAMPLE" : "PAST PAPER"}
            </span>
          </div>
          <p className="text-xs text-ink-muted break-words">
            ID #{paper.id} &middot; {departmentName} &middot; {paper.course}{" "}
            &middot; {formatSemester(paper.semester)} &middot; {paper.examType}{" "}
            &middot; {paper.year}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Link
            href={paperHref}
            onClick={(event) => handleOpenSaved(event, paper.title)}
            className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium whitespace-nowrap text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
          >
            Open
          </Link>
          <button
            type="button"
            onClick={() => handleRemove(paper.id, paper.title)}
            aria-label={`Remove ${paper.title} from saved papers`}
            className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium whitespace-nowrap text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
          >
            Remove
          </button>
        </div>
      </li>
    );
  }

  function handleOpenSaved(
    event: MouseEvent<HTMLAnchorElement>,
    paperTitle: string,
  ) {
    if (isOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      event.preventDefault();
      setOfflineOpenTitle(paperTitle);
    }
  }

  function handleRemove(paperId: string, title: string) {
    const index = savedIds.indexOf(paperId);
    removeSaved(paperId);
    setUndoState({ kind: "single", paperId, title, index });
    setOfflineOpenTitle((prev) => (prev === title ? null : prev));
  }

  function handleConfirmClear() {
    const previousIds = [...savedIds];
    clearSaved();
    setConfirmClear(false);
    setOfflineOpenTitle(null);
    setUndoState({ kind: "all", ids: previousIds });
  }

  function handleUndo() {
    if (!undoState) return;
    if (undoState.kind === "single") {
      restoreSaved(undoState.paperId, undoState.index);
    } else {
      replaceSaved(undoState.ids);
    }
    setUndoState(null);
  }

  return (
    <div className="flex flex-col gap-5">
      {isOffline && (
        <div
          role="status"
          className="border border-rule bg-highlight-soft px-4 py-2.5 text-xs font-medium text-ink"
        >
          Offline — bookmarks work here. PDFs are not cached offline.
        </div>
      )}

      {offlineOpenTitle && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 border border-rule-strong bg-highlight-soft px-4 py-3 text-xs leading-relaxed text-ink sm:text-sm"
        >
          <span>
            Offline: can&apos;t open{" "}
            <span className="font-semibold">&ldquo;{offlineOpenTitle}&rdquo;</span>.
            Pages and PDFs are not cached offline. Reconnect and try again.
          </span>
          <button
            type="button"
            onClick={() => setOfflineOpenTitle(null)}
            className="inline-flex min-h-9 items-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium text-ink hover:border-ink"
          >
            Dismiss
          </button>
        </div>
      )}

      {undoState && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 border border-rule-strong bg-surface-subtle px-4 py-2.5 text-xs text-ink"
        >
          <span>
            {undoState.kind === "single"
              ? `Removed "${undoState.title}".`
              : `Cleared ${undoState.ids.length} saved listings.`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUndo}
              className="inline-flex min-h-9 items-center rounded-control bg-highlight px-3 font-semibold text-highlight-ink hover:bg-highlight-hover"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={() => setUndoState(null)}
              className="inline-flex min-h-9 items-center rounded-control border border-rule-strong bg-surface px-2.5 font-medium text-ink-secondary hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {totalSavedCount === 0 ? (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col items-start gap-4 border border-dashed border-rule-strong bg-surface px-4 py-6 sm:px-5 sm:py-7">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-semibold text-ink">
                No saved papers on this device yet
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-ink-secondary">
                Tap Save on any paper to keep it here on this device. No
                account needed. PDFs are not cached offline.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link
                href="/papers"
                className="inline-flex min-h-11 items-center justify-center rounded-control bg-highlight px-4 py-2 text-sm font-semibold text-highlight-ink transition-colors hover:bg-highlight-hover sm:min-h-10"
              >
                Browse departments
              </Link>
              <Link
                href="/search"
                className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle sm:min-h-10"
              >
                Search papers
              </Link>
            </div>
          </div>

          {popularCourses.length > 0 && (
            <section
              aria-labelledby="saved-popular-subjects-heading"
              className="flex flex-col gap-2.5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  id="saved-popular-subjects-heading"
                  className="text-base font-semibold text-ink"
                >
                  {archiveCounts.real > 0 && archiveCounts.sample === 0
                    ? "Popular subjects"
                    : "Popular sample subjects"}
                </h2>
                <span className="text-xs text-ink-muted">
                  Start with one of the current subjects
                </span>
              </div>
              <ul className="divide-y divide-rule border border-rule bg-surface">
                {popularCourses.map((course) => {
                  const deptName =
                    getDepartmentBySlug(course.department)?.name ??
                    course.department;
                  const coursePapers = visiblePapers.filter(
                    (p) =>
                      p.department === course.department &&
                      p.courseSlug === course.courseSlug,
                  );
                  return (
                    <li key={`${course.department}-${course.courseSlug}`}>
                      <Link
                        href={getCoursePath(course.department, course.courseSlug)}
                        className="flex min-h-14 w-full flex-col justify-center gap-1 px-4 py-3 text-left transition-colors hover:bg-surface-subtle sm:min-h-12 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:py-2.5"
                      >
                        <div className="min-w-0">
                          <span className="text-sm font-medium text-ink break-words">
                            {formatCourseHeading(course)}
                          </span>
                          <p className="text-xs text-ink-muted">
                            {deptName} &middot; {course.semesters.join(", ")}
                          </p>
                        </div>
                        <span className="flex shrink-0 items-center gap-3 text-xs">
                          <span className="font-medium tabular-nums text-ink-secondary">
                            {formatShortCountLabel(coursePapers)}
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
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-secondary">
              {effectiveDeptFilter === "all" ? (
                <>
                  <span className="font-semibold tabular-nums text-ink">
                    {totalSavedCount}
                  </span>{" "}
                  {totalSavedCount === 1 ? "saved listing" : "saved listings"} on
                  this device.
                </>
              ) : (
                <>
                  Showing{" "}
                  <span className="font-semibold tabular-nums text-ink">
                    {sortedPapers.length}
                  </span>{" "}
                  of{" "}
                  <span className="font-semibold tabular-nums text-ink">
                    {savedPapers.length}
                  </span>{" "}
                  saved listings.
                </>
              )}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              {savedPapers.length >= 2 && (
                <>
                  <label htmlFor="saved-group" className="text-xs text-ink-secondary">
                    Group
                  </label>
                  <select
                    id="saved-group"
                    value={groupBy}
                    onChange={(event) =>
                      setGroupBy(event.target.value as SavedGroupBy)
                    }
                    className="min-h-10 rounded-control border border-rule-strong bg-surface px-2.5 text-xs font-medium text-ink"
                  >
                    <option value="none">Flat list</option>
                    <option value="dept">Department</option>
                    <option value="semester">Semester</option>
                  </select>
                </>
              )}

              <label htmlFor="saved-sort" className="text-xs text-ink-secondary">
                Sort
              </label>
              <select
                id="saved-sort"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value as SavedSort)}
                className="min-h-10 rounded-control border border-rule-strong bg-surface px-2.5 text-xs font-medium text-ink"
              >
                <option value="recent">Recently saved</option>
                <option value="year">Year (newest first)</option>
                <option value="course">Course (A–Z)</option>
                <option value="dept">Department (A–Z)</option>
              </select>

              {confirmClear ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-ink-secondary">Remove all?</span>
                  <button
                    type="button"
                    onClick={handleConfirmClear}
                    className="inline-flex min-h-10 items-center justify-center rounded-control bg-highlight px-3 text-xs font-semibold text-highlight-ink motion-safe:transition-colors hover:bg-highlight-hover"
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle"
                >
                  Clear all saved
                </button>
              )}
            </div>
          </div>

          {savedDepartments.length >= 2 && (
            <div
              role="group"
              aria-label="Filter saved papers by department"
              className="flex flex-wrap gap-2"
            >
              <button
                type="button"
                aria-pressed={effectiveDeptFilter === "all"}
                onClick={() => setDeptFilter("all")}
                className={`inline-flex min-h-9 items-center rounded-full px-3 text-xs font-medium tabular-nums motion-safe:transition-colors ${
                  effectiveDeptFilter === "all"
                    ? "bg-highlight font-semibold text-highlight-ink"
                    : "border border-rule-strong bg-surface text-ink hover:border-ink hover:bg-surface-subtle"
                }`}
              >
                All ({savedPapers.length})
              </button>
              {savedDepartments.map((dept) => {
                const active = effectiveDeptFilter === dept.slug;
                return (
                  <button
                    key={dept.slug}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDeptFilter(active ? "all" : dept.slug)}
                    className={`inline-flex min-h-9 items-center rounded-full px-3 text-xs font-medium tabular-nums motion-safe:transition-colors ${
                      active
                        ? "bg-highlight font-semibold text-highlight-ink"
                        : "border border-rule-strong bg-surface text-ink hover:border-ink hover:bg-surface-subtle"
                    }`}
                  >
                    {dept.name} ({dept.count})
                  </button>
                );
              })}
            </div>
          )}

          {groupBy === "none" ? (
            <ul className="divide-y divide-rule border border-rule bg-surface">
              {sortedPapers.map((paper) => renderSavedPaperRow(paper))}
              {unavailableIds.map((retiredId) => (
                <li
                  key={`unavailable-${retiredId}`}
                  className="flex flex-col gap-3 bg-surface-subtle px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-ink">
                        Listing no longer available
                      </span>
                      <span className="rounded-full border border-rule-strong bg-surface px-2 py-0.5 text-[11px] font-semibold tracking-wide text-ink-secondary">
                        UNAVAILABLE
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted break-words">
                      Saved ID #{retiredId} was retired or withdrawn from the
                      current archive.
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleRemove(retiredId, `Listing #${retiredId}`)
                      }
                      aria-label={`Remove unavailable listing #${retiredId} from saved papers`}
                      className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium whitespace-nowrap text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col gap-4">
              {groupedPapers.map((group) => (
                <section
                  key={group.key}
                  aria-label={group.label}
                  className="flex flex-col gap-1.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-sm font-semibold text-ink">
                      {group.label}
                    </h2>
                    <span className="text-xs tabular-nums text-ink-muted">
                      {group.items.length}{" "}
                      {group.items.length === 1 ? "paper" : "papers"}
                    </span>
                  </div>
                  <ul className="divide-y divide-rule border border-rule bg-surface">
                    {group.items.map((paper) => renderSavedPaperRow(paper))}
                  </ul>
                </section>
              ))}
              {unavailableIds.length > 0 && (
                <section
                  aria-label="Unavailable saved listings"
                  className="flex flex-col gap-1.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-sm font-semibold text-ink">
                      Unavailable
                    </h2>
                    <span className="text-xs tabular-nums text-ink-muted">
                      {unavailableIds.length}
                    </span>
                  </div>
                  <ul className="divide-y divide-rule border border-rule bg-surface-subtle">
                    {unavailableIds.map((retiredId) => (
                      <li
                        key={`unavailable-${retiredId}`}
                        className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                      >
                        <div className="flex min-w-0 flex-col gap-1">
                          <span className="text-sm font-medium text-ink">
                            Listing no longer available
                          </span>
                          <p className="text-xs text-ink-muted break-words">
                            Saved ID #{retiredId} was retired or withdrawn from
                            the current archive.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleRemove(retiredId, `Listing #${retiredId}`)
                          }
                          aria-label={`Remove unavailable listing #${retiredId} from saved papers`}
                          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium whitespace-nowrap text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </>
      )}

      {recentPapers.length > 0 && (
        <section
          aria-labelledby="saved-recently-viewed-heading"
          className="flex flex-col gap-2.5 border-t border-rule pt-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2
                id="saved-recently-viewed-heading"
                className="text-base font-semibold text-ink"
              >
                Recently viewed
              </h2>
              <span className="text-xs text-ink-muted">On this device</span>
            </div>
            <button
              type="button"
              onClick={clearRecent}
              className="inline-flex min-h-9 items-center rounded-control px-2 text-xs font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 motion-safe:transition-colors hover:text-ink hover:decoration-ink sm:min-h-0 sm:px-0"
            >
              Clear history
            </button>
          </div>
          <ul className="divide-y divide-rule border border-rule bg-surface">
            {recentPapers.map((paper) => {
              const departmentName =
                getDepartmentBySlug(paper.department)?.name ?? paper.department;
              const paperHref = getPaperPath(paper);
              return (
                <li
                  key={`recent-${paper.id}`}
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <Link
                      href={paperHref}
                      onClick={(event) => handleOpenSaved(event, paper.title)}
                      className="text-sm font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink break-words"
                    >
                      {paper.title}
                    </Link>
                    <p className="text-xs text-ink-muted break-words">
                      {departmentName} &middot; {formatSemester(paper.semester)}{" "}
                      &middot; {paper.examType} &middot; {paper.year}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <SaveButton paperId={paper.id} paperTitle={paper.title} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
