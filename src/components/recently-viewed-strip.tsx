"use client";

import Link from "next/link";
import SaveButton from "@/components/save-button";
import {
  SAMPLE_PAPERS,
  formatSemester,
  getDepartmentBySlug,
  getPaperPath,
  getVisiblePapers,
  type PublicPaper,
} from "@/lib/catalog";
import { useRecentlyViewedPaperIds } from "@/lib/recently-viewed";

type RecentlyViewedStripProps = {
  papers?: readonly PublicPaper[];
  maxItems?: number;
};

export default function RecentlyViewedStrip({
  papers,
  maxItems = 4,
}: RecentlyViewedStripProps) {
  const { recentIds, isHydrated, clearRecent } = useRecentlyViewedPaperIds();

  if (!isHydrated || recentIds.length === 0) {
    return null;
  }

  const visiblePapers = getVisiblePapers(papers ?? SAMPLE_PAPERS);
  const byId = new Map(visiblePapers.map((paper) => [paper.id, paper]));
  const items = recentIds
    .map((id) => byId.get(id))
    .filter((paper): paper is NonNullable<typeof paper> => paper !== undefined)
    .slice(0, maxItems);

  if (items.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="recently-viewed-home-heading"
      className="mx-auto flex w-full max-w-3xl flex-col gap-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2
            id="recently-viewed-home-heading"
            className="text-sm font-semibold tracking-tight text-ink"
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
          Clear
        </button>
      </div>

      <ul className="divide-y divide-rule border border-rule bg-surface">
        {items.map((paper) => {
          const deptName =
            getDepartmentBySlug(paper.department)?.name ?? paper.department;
          const isSample = paper.status === "Sample";
          return (
            <li
              key={paper.id}
              className="flex flex-col sm:flex-row sm:items-stretch"
            >
              <Link
                href={getPaperPath(paper)}
                className="flex min-h-12 min-w-0 flex-1 flex-col justify-center gap-0.5 px-4 py-2.5 text-left motion-safe:transition-colors hover:bg-surface-subtle"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-ink break-words">
                    {paper.title}
                  </span>
                  <span
                    className={
                      isSample
                        ? "rounded-full bg-highlight-soft px-2 py-0.5 text-[11px] font-semibold tracking-wide text-highlight-text"
                        : "rounded-full border border-rule-strong bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold tracking-wide text-ink"
                    }
                  >
                    {isSample ? "SAMPLE" : "PAST PAPER"}
                  </span>
                </div>
                <p className="text-xs text-ink-muted break-words">
                  {deptName} &middot; {formatSemester(paper.semester)} &middot;{" "}
                  {paper.examType} &middot; {paper.year}
                </p>
              </Link>
              <div className="flex shrink-0 items-center border-t border-rule px-4 py-2 sm:border-t-0 sm:border-l sm:px-3">
                <SaveButton paperId={paper.id} paperTitle={paper.title} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
