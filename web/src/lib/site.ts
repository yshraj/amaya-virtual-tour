/*
 * Production site settings, all decided at build time (static export), all off or empty by default.
 *
 * INDEXING: search engines may list the site only when NEXT_PUBLIC_AMAYA_INDEXING=1. It stays off until the owner approves public indexing
 * (that approval depends on the promoter's authorisation, the RERA number and counsel's sign-off: docs/amaya-master-plan).
 * SITE_URL: the public address (for example https://example.com), needed for canonical, Open Graph and sitemap links. No address is invented:
 * while it is empty those tags are simply not written.
 */
export const INDEXING: boolean = process.env.NEXT_PUBLIC_AMAYA_INDEXING === "1";
export const SITE_URL: string = (process.env.NEXT_PUBLIC_AMAYA_SITE_URL ?? "").replace(/\/+$/, "");
export const SITE_TITLE = "AMAYA";
export const SITE_DESCRIPTION = "Explore AMAYA: three residential towers, their floors and homes, on the picture. Artist's impressions.";
