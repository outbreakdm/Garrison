import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/hosts";

const PUBLIC = ["", "/status", "/terms", "/privacy", "/refunds"] as const;

/** Public pages on garrisonbot.com. Dashboard paths stay off the sitemap. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl(process.env.APP_URL) || "https://garrisonbot.com";
  return PUBLIC.map((path) => ({
    url: `${base}${path || "/"}`,
    changeFrequency: path === "" || path === "/status" ? "weekly" : "monthly",
    priority: path === "" ? 1 : 0.6,
  }));
}
