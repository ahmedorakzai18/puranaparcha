import type { MetadataRoute } from "next";
import { getRobotsTxtConfig } from "@/lib/seo-policy";
import { getActiveSeoConfig } from "@/lib/server-catalog";

export default function robots(): MetadataRoute.Robots {
  return getRobotsTxtConfig(getActiveSeoConfig());
}
