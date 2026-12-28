import type { MetadataRoute } from "next";
import { getRobotsTxtConfig, getServerSeoConfig } from "@/lib/seo-policy";

export default function robots(): MetadataRoute.Robots {
  return getRobotsTxtConfig(getServerSeoConfig());
}
