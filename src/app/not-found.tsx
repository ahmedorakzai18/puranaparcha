import type { Metadata } from "next";
import { SITE_NAME } from "@/lib/catalog";
import {
  getIndexingDecision,
  getRobotsMetadata,
  getServerSeoConfig,
} from "@/lib/seo-policy";
import NotFoundClient from "./not-found-client";

const notFoundDecision = getIndexingDecision(
  { routeType: "not-found" },
  getServerSeoConfig(),
);

export const metadata: Metadata = {
  title: `Page not found (404) | ${SITE_NAME}`,
  robots: getRobotsMetadata(notFoundDecision),
};

export default function NotFound() {
  return <NotFoundClient />;
}
