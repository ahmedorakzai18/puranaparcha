import type { Metadata } from "next";
import { SITE_NAME } from "@/lib/catalog";
import {
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import { getActiveSeoConfig } from "@/lib/server-catalog";
import OfflineClient from "./offline-client";

const offlineDecision = getIndexingDecision(
  { routeType: "offline" },
  getActiveSeoConfig(),
);

export const metadata: Metadata = {
  title: `Offline | ${SITE_NAME}`,
  description: `You are currently offline. Saved listings on ${SITE_NAME} remain available on this device.`,
  robots: getRobotsMetadata(offlineDecision),
};

export default function OfflinePage() {
  return <OfflineClient />;
}
