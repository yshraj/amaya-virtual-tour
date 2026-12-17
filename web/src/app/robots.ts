import type { MetadataRoute } from "next";
import { INDEXING, SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

/** Disallow everything until the owner approves indexing (NEXT_PUBLIC_AMAYA_INDEXING=1). */
export default function robots(): MetadataRoute.Robots {
  if (!INDEXING) return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: "/", disallow: ["/live/", "/dev/"] }, ...(SITE_URL ? { sitemap: `${SITE_URL}/sitemap.xml` } : {}) };
}
