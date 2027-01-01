import type { Metadata } from "next";
import { Suspense } from "react";
import { SITE_NAME } from "@/lib/catalog";
import {
  buildSearchMetadataDescription,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import {
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
} from "@/lib/server-catalog";
import SearchClient from "./search-client";

const searchSeoConfig = getActiveSeoConfig();
const searchDecision = getIndexingDecision(
  { routeType: "search" },
  searchSeoConfig,
);
const searchTitle = `Search Archive | ${SITE_NAME}`;
const searchDescription = buildSearchMetadataDescription(searchSeoConfig.papers);

export const metadata: Metadata = {
  title: searchTitle,
  description: searchDescription,
  ...buildSocialMetadata({
    title: searchTitle,
    description: searchDescription,
    canonicalUrl: searchDecision.canonicalUrl,
  }),
  alternates: searchDecision.canonicalPath
    ? { canonical: searchDecision.canonicalPath }
    : undefined,
  // /search must be noindex, follow per approved SEO decision.
  robots: getRobotsMetadata(searchDecision),
};

function SearchFallback() {
  return (
    <div
      className="flex flex-col gap-5"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      {/* Search form skeleton matching SearchClient */}
      <div className="flex flex-col gap-2.5 border border-rule bg-surface p-3.5 sm:flex-row sm:items-end sm:p-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="h-4 w-64 max-w-full animate-pulse rounded-control bg-surface-subtle" />
          <div className="min-h-11 w-full animate-pulse rounded-control bg-surface-subtle sm:min-h-10" />
        </div>
        <div className="min-h-11 w-full shrink-0 animate-pulse rounded-control bg-surface-subtle sm:min-h-10 sm:w-24" />
      </div>

      {/* Main layout skeleton matching SearchClient grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-8">
        <div className="border border-rule bg-surface p-3.5 sm:p-4 lg:p-3.5">
          <div className="h-11 w-full animate-pulse rounded-control bg-surface-subtle lg:hidden" />
          <div className="hidden flex-col gap-3 lg:flex">
            <div className="h-4 w-16 animate-pulse rounded-control bg-surface-subtle" />
            <div className="flex flex-col gap-2 border-t border-rule pt-2.5">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-6 w-full animate-pulse rounded-control bg-surface-subtle"
                />
              ))}
            </div>
            <div className="flex flex-col gap-2 border-t border-rule pt-2.5">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-6 w-full animate-pulse rounded-control bg-surface-subtle"
                />
              ))}
            </div>
            <div className="flex flex-col gap-2 border-t border-rule pt-2.5">
              <div className="h-6 w-3/4 animate-pulse rounded-control bg-surface-subtle" />
              <div className="h-6 w-2/3 animate-pulse rounded-control bg-surface-subtle" />
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="h-5 w-48 max-w-full animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-10 w-36 animate-pulse rounded-control bg-surface-subtle" />
          </div>
          <div className="divide-y divide-rule border border-rule bg-surface">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex flex-col gap-2 px-4 py-3.5">
                <div className="h-4 w-3/4 animate-pulse rounded-control bg-surface-subtle" />
                <div className="h-3 w-1/2 animate-pulse rounded-control bg-surface-subtle" />
                <div className="h-3 w-1/3 animate-pulse rounded-control bg-surface-subtle" />
              </div>
            ))}
          </div>
        </div>
      </div>

      <span className="sr-only">Loading search results...</span>
    </div>
  );
}

export default function SearchPage() {
  const activePapers = getActiveVisiblePublicPapers();
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-1.5 border-b border-rule pb-4">
        <h1 className="text-[clamp(1.625rem,3.2vw,2.25rem)] leading-tight font-semibold tracking-tight text-ink">
          Search archive
        </h1>
        <p className="max-w-2xl text-sm text-ink-secondary sm:text-[15px]">
          Filter by department, exam type, year, or semester. Within a filter,
          selections match any option (OR); across filters, all must match
          (AND).
        </p>
      </section>

      <Suspense fallback={<SearchFallback />}>
        <SearchClient papers={activePapers} />
      </Suspense>
    </div>
  );
}
