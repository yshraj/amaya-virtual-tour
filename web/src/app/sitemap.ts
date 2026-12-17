import type { MetadataRoute } from "next";
import { INDEXING, SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

/** The two public pages, listed only when indexing is approved and the public address is configured. */
export default function sitemap(): MetadataRoute.Sitemap {
  if (!INDEXING || !SITE_URL) return [];
  return [{ url: `${SITE_URL}/` }, { url: `${SITE_URL}/story/` }];
}
