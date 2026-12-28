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
    <div className="border border-rule bg-surface px-4 py-6 text-sm text-ink-muted">
      Loading search results...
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
          Filter by department, exam type, year, semester, or status. Within a
          filter, selections match any option (OR); across filters, all must
          match (AND).
        </p>
      </section>

      <Suspense fallback={<SearchFallback />}>
        <SearchClient papers={activePapers} />
      </Suspense>
    </div>
  );
}
