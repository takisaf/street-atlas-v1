import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/record";

/** Search engines and AI crawlers are welcome: the atlas is meant to be found, quoted and cited. */
export default function robots(): MetadataRoute.Robots {
  const bots = ["ClaudeBot", "Claude-User", "Claude-SearchBot", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "Google-Extended", "Applebot-Extended", "CCBot"];
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/"] }, ...bots.map((b) => ({ userAgent: b, allow: "/", disallow: ["/api/"] }))],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
