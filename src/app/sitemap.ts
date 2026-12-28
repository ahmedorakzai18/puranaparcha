import type { MetadataRoute } from "next";
import { getServerSeoConfig, getSitemapEntries } from "@/lib/seo-policy";

/**
 * Generates sitemap.xml strictly from the shared publication gate and SEO policy.
 * Returns an empty sitemap while PUBLIC_INDEXING_ENABLED !== "true" or zero Real
 * papers are published. Never includes sample-only, withdrawn, empty, utility,
 * detail, semester, dept-exam, or filtered URLs.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return getSitemapEntries(getServerSeoConfig());
}
