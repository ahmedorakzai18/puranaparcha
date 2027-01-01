"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type MouseEvent } from "react";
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
} from "@/lib/catalog";
import { useSavedPaperIds } from "@/lib/saved-papers";

type SavedSort = "recent" | "year" | "course" | "dept";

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
  const [confirmClear, setConfirmClear] = useState(false);
  const [sortBy, setSortBy] = useState<SavedSort>("recent");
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
      <div className="border border-rule bg-surface px-4 py-6 text-sm text-ink-muted">
        Checking saved listings on this device...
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

  const sortedPapers = [...savedPapers].sort((a, b) => {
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
          Offline mode: your saved listing bookmarks stay readable in this
          browser without internet. PDF files are not cached offline and need a
          connection to open or download.
        </div>
      )}

      {offlineOpenTitle && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 border border-rule-strong bg-highlight-soft px-4 py-3 text-xs leading-relaxed text-ink sm:text-sm"
        >
          <span>
            Can&apos;t open{" "}
            <span className="font-semibold">&ldquo;{offlineOpenTitle}&rdquo;</span>{" "}
            while offline. Your saved bookmark stays on this device, but paper
            detail pages and PDF files are not cached offline. Reconnect to the
            internet and try again.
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
                Click Save on any listing to bookmark it here for quick
                re-opening. Saved bookmarks stay in this browser&apos;s local
                storage only (no account required); PDF files are not cached
                offline and require a connection to open or download.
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
              <span className="font-semibold tabular-nums text-ink">
                {totalSavedCount}
              </span>{" "}
              {totalSavedCount === 1 ? "saved listing" : "saved listings"} on
              this device.
            </p>

            <div className="flex flex-wrap items-center gap-2">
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
                    className="inline-flex min-h-10 items-center justify-center rounded-control bg-highlight px-3 text-xs font-semibold text-highlight-ink transition-colors hover:bg-highlight-hover"
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
                >
                  Clear all saved
                </button>
              )}
            </div>
          </div>

          <ul className="divide-y divide-rule border border-rule bg-surface">
            {sortedPapers.map((paper) => {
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
                      ID #{paper.id} &middot; {departmentName} &middot;{" "}
                      {paper.course} &middot; {formatSemester(paper.semester)}{" "}
                      &middot; {paper.examType} &middot; {paper.year}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Link
                      href={paperHref}
                      onClick={(event) => handleOpenSaved(event, paper.title)}
                      className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium whitespace-nowrap text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                    >
                      Open
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleRemove(paper.id, paper.title)}
                      aria-label={`Remove ${paper.title} from saved papers`}
                      className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium whitespace-nowrap text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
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
                    className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-3 text-xs font-medium whitespace-nowrap text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9"
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
