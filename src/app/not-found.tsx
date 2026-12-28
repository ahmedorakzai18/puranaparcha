import type { Metadata } from "next";
import { SITE_NAME } from "@/lib/catalog";
import { getIndexingDecision, getRobotsMetadata } from "@/lib/seo-policy";
import {
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
} from "@/lib/server-catalog";
import NotFoundClient from "./not-found-client";

const notFoundDecision = getIndexingDecision(
  { routeType: "not-found" },
  getActiveSeoConfig(),
);

export const metadata: Metadata = {
  title: `Page not found (404) | ${SITE_NAME}`,
  robots: getRobotsMetadata(notFoundDecision),
};

export default function NotFound() {
  const activePapers = getActiveVisiblePublicPapers();
  return <NotFoundClient papers={activePapers} />;
}
