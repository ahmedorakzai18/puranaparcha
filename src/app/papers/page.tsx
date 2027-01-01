import type { Metadata } from "next";
import { Suspense } from "react";
import { SITE_NAME } from "@/lib/catalog";
import {
  buildPapersMetadataDescription,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import {
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
} from "@/lib/server-catalog";
import PapersBrowser from "./papers-browser";

export async function generateMetadata({
  searchParams,
}: PageProps<"/papers">): Promise<Metadata> {
  const config = getActiveSeoConfig();
  const queryParams = await searchParams;
  const decision = getIndexingDecision(
    { routeType: "papers", queryParams },
    config,
  );
  const title = `Browse Past Papers | ${SITE_NAME}`;
  const description = buildPapersMetadataDescription(config.papers);

  return {
    title,
    description,
    ...buildSocialMetadata({
      title,
      description,
      canonicalUrl: decision.canonicalUrl,
    }),
    alternates: decision.canonicalPath
      ? { canonical: decision.canonicalPath }
      : undefined,
    robots: getRobotsMetadata(decision),
  };
}

function BrowserFallback() {
  return (
    <div
      className="flex flex-col gap-5"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="h-11 border-b border-rule" />
      <div className="flex flex-col gap-2 border-b border-rule pb-4">
        <div className="h-8 w-52 max-w-full animate-pulse rounded-control bg-surface-subtle" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded-control bg-surface-subtle" />
        <div className="h-4 w-36 animate-pulse rounded-control bg-surface-subtle" />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-8">
        <div className="border border-rule bg-surface p-3.5 sm:p-4">
          <div className="h-11 w-full animate-pulse rounded-control bg-surface-subtle lg:hidden" />
          <div className="hidden flex-col gap-3 lg:flex">
            <div className="h-4 w-16 animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-10 w-full animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-10 w-full animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-10 w-full animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-9 w-full animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-9 w-full animate-pulse rounded-control bg-surface-subtle" />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="h-5 w-32 animate-pulse rounded-control bg-surface-subtle" />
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
      <span className="sr-only">Loading papers...</span>
    </div>
  );
}

export default function PapersPage() {
  const activePapers = getActiveVisiblePublicPapers();
  return (
    <Suspense fallback={<BrowserFallback />}>
      <PapersBrowser papers={activePapers} showDepartmentDirectory />
    </Suspense>
  );
}
