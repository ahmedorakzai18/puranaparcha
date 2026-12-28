import type { Metadata } from "next";
import { Suspense } from "react";
import InfoPageHeader from "@/components/info-page-header";
import { MonitoredEmailBox } from "@/components/message-actions";
import { SITE_NAME } from "@/lib/catalog";
import {
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import { getActiveSeoConfig } from "@/lib/server-catalog";
import ReportForm from "./report-form";

const pageDecision = getIndexingDecision(
  { routeType: "info", path: "/report" },
  getActiveSeoConfig(),
);

export const metadata: Metadata = {
  title: `Report a problem | ${SITE_NAME}`,
  description: `Report a wrong detail, broken link, duplicate, copyright concern, or accessibility issue on ${SITE_NAME}.`,
  alternates: pageDecision.canonicalPath
    ? { canonical: pageDecision.canonicalPath }
    : undefined,
  robots: getRobotsMetadata(pageDecision),
};

export default function ReportPage() {
  return (
    <article className="flex flex-col gap-6">
      <InfoPageHeader
        title="Report a problem"
        description={`Flag something wrong, broken, duplicated, inaccessible, or concerning on ${SITE_NAME}.`}
      />

      <div className="flex max-w-3xl flex-col gap-5">
        <MonitoredEmailBox />
        <Suspense
          fallback={
            <div className="border border-rule bg-surface px-4 py-6 text-sm text-ink-muted">
              Loading report form...
            </div>
          }
        >
          <ReportForm />
        </Suspense>
      </div>
    </article>
  );
}
