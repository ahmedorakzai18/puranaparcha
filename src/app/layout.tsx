import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import SiteHeader from "@/components/site-header";
import SiteFooter from "@/components/site-footer";
import ServiceWorkerRegister from "@/components/service-worker-register";
import { LIVE_URL } from "@/lib/catalog";
import {
  SITE_ORIGIN,
  buildHomeMetadataDescription,
  buildHomePageTitle,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import { getActiveSeoConfig, getActiveVisiblePublicPapers } from "@/lib/server-catalog";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const rootSeoConfig = getActiveSeoConfig();
const rootTitle = buildHomePageTitle();
const rootDescription = buildHomeMetadataDescription(rootSeoConfig.papers);

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN || LIVE_URL),
  title: rootTitle,
  description: rootDescription,
  ...buildSocialMetadata({
    title: rootTitle,
    description: rootDescription,
    canonicalUrl: null,
  }),
  // Fail-closed safe default for any child route without explicit metadata.
  // Child pages set their own self-canonical URLs so none inherit "/".
  robots: getRobotsMetadata(
    getIndexingDecision({ routeType: "info" }, rootSeoConfig),
  ),
};

const themeInitScript = `
(function () {
  try {
    var newKey = "purana-parcha-theme";
    var oldKey = "paperhub-theme";
    var saved = localStorage.getItem(newKey);
    if (saved === null) {
      var legacy = localStorage.getItem(oldKey);
      if (legacy === "light" || legacy === "dark") {
        saved = legacy;
        localStorage.setItem(newKey, legacy);
        localStorage.removeItem(oldKey);
      }
    }
    var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var isManual = saved === "light" || saved === "dark";
    var isDark = saved === "dark" || (!isManual && prefersDark);
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.dataset.themeMode = isManual ? saved : "system";
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  const activePapers = getActiveVisiblePublicPapers();

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full bg-background text-foreground font-sans">
        <div className="flex min-h-screen flex-col">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:border focus:border-rule-strong focus:bg-surface focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-ink"
          >
            Skip to main content
          </a>
          <SiteHeader papers={activePapers} />
          <ServiceWorkerRegister />
          <main
            id="main-content"
            className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6 lg:px-8"
          >
            {children}
          </main>
          <SiteFooter />
        </div>
      </body>
    </html>
  );
}
