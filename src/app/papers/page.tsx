import type { Metadata } from "next";
import { Suspense } from "react";
import { SITE_NAME } from "@/lib/catalog";
import {
  buildPapersMetadataDescription,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
  getServerSeoConfig,
} from "@/lib/seo-policy";
import PapersBrowser from "./papers-browser";

export async function generateMetadata({
  searchParams,
}: PageProps<"/papers">): Promise<Metadata> {
  const config = getServerSeoConfig();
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
    <div className="border border-rule bg-surface px-4 py-6 text-sm text-ink-muted">
      Loading papers...
    </div>
  );
}

export default function PapersPage() {
  return (
    <Suspense fallback={<BrowserFallback />}>
      <PapersBrowser showDepartmentDirectory />
    </Suspense>
  );
}
