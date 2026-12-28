import type { Metadata } from "next";
import InfoPageHeader from "@/components/info-page-header";
import { SITE_NAME } from "@/lib/catalog";
import { getIndexingDecision, getRobotsMetadata } from "@/lib/seo-policy";
import {
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
} from "@/lib/server-catalog";
import SavedList from "./saved-list";

const savedDecision = getIndexingDecision(
  { routeType: "saved" },
  getActiveSeoConfig(),
);

export const metadata: Metadata = {
  title: `Saved on this device | ${SITE_NAME}`,
  description: `Listings saved locally in this browser on ${SITE_NAME}.`,
  alternates: savedDecision.canonicalPath
    ? { canonical: savedDecision.canonicalPath }
    : undefined,
  robots: getRobotsMetadata(savedDecision),
};

export default function SavedPage() {
  const activePapers = getActiveVisiblePublicPapers();
  return (
    <div className="flex flex-col gap-5">
      <InfoPageHeader
        title="Saved on this device"
        description="Listings you save are stored only in this browser's local storage. No account is required, and clearing browser site data removes them."
      />

      <SavedList papers={activePapers} />
    </div>
  );
}
