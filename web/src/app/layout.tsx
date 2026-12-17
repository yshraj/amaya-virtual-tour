import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { INDEXING, SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/lib/site";

// Self-hosted, Latin, OFL 1.1 (see docs/amaya-interior-v2/assets/ASSET_LEDGER.md). Nothing is requested from a font CDN.
// adjustFontFallback is off so the sans does not borrow Arial metrics: Figtree has no prime glyphs, and the stack in
// globals.css falls back to Source Serif 4 for ′ and ″.
const figtree = localFont({
  src: "./fonts/figtree-latin.woff2",
  variable: "--font-figtree",
  weight: "300 900",
  display: "swap",
  adjustFontFallback: false,
});

const sourceSerif = localFont({
  src: "./fonts/sourceserif4-latin.woff2",
  variable: "--font-source-serif",
  weight: "200 900",
  display: "swap",
  adjustFontFallback: false,
});

// AMAYA display face. The official site sets headings in Optima (a system face, Apple only); Marcellus (SIL OFL 1.1, self-hosted) is the
// closest licensable web match and the fallback. See docs/amaya-p8/redesign/RESEARCH_AND_SPEC.md.
const marcellus = localFont({
  src: "./fonts/marcellus-latin.woff2",
  variable: "--font-marcellus",
  weight: "400",
  display: "swap",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  // search engines are kept out until the owner approves public indexing (NEXT_PUBLIC_AMAYA_INDEXING=1, see src/lib/site.ts)
  robots: { index: INDEXING, follow: INDEXING },
  // address-dependent tags are written only when the public address is configured; none is invented
  ...(SITE_URL ? {
    metadataBase: new URL(SITE_URL),
    alternates: { canonical: "/" },
    openGraph: { type: "website", siteName: SITE_TITLE, title: SITE_TITLE, description: SITE_DESCRIPTION, images: [{ url: "/renders/H1d_1600.webp", width: 1600, height: 900, alt: "Artist's impression of AMAYA" }] },
    twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION, images: ["/renders/H1d_1600.webp"] },
  } : {}),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Notched phones: env(safe-area-inset-*) is only non-zero when the page covers the screen edge to edge.
  viewportFit: "cover",
  themeColor: "#15171b",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${figtree.variable} ${sourceSerif.variable} ${marcellus.variable}`}>
      <body>{children}</body>
    </html>
  );
}
