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
        description="Saved listing bookmarks are stored only in this browser's local storage (no account required, cleared if you clear site data). PDF files are not cached offline and need an internet connection to open or download."
      />

      <SavedList papers={activePapers} />
    </div>
  );
}
