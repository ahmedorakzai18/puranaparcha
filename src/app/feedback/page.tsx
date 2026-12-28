import type { Metadata } from "next";
import InfoPageHeader from "@/components/info-page-header";
import { MonitoredEmailBox } from "@/components/message-actions";
import { SITE_NAME } from "@/lib/catalog";
import {
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import { getActiveSeoConfig } from "@/lib/server-catalog";
import FeedbackForm from "./feedback-form";

const pageDecision = getIndexingDecision(
  { routeType: "info", path: "/feedback" },
  getActiveSeoConfig(),
);

export const metadata: Metadata = {
  title: `Feedback | ${SITE_NAME}`,
  description: `Prepare feedback for ${SITE_NAME} to send via Gmail, your mail app, or clipboard copy.`,
  alternates: pageDecision.canonicalPath
    ? { canonical: pageDecision.canonicalPath }
    : undefined,
  robots: getRobotsMetadata(pageDecision),
};

export default function FeedbackPage() {
  return (
    <article className="flex flex-col gap-6">
      <InfoPageHeader
        title="Feedback"
        description={`Share what feels helpful, confusing, or missing on ${SITE_NAME}. Fill in the details below to prepare an email.`}
      />

      <div className="flex max-w-3xl flex-col gap-5">
        <MonitoredEmailBox />
        <FeedbackForm />
      </div>
    </article>
  );
}
