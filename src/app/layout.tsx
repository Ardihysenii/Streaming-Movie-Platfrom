import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/AppChrome";
import { Footer } from "@/components/Footer";
import { Providers } from "@/components/Providers";
import { SettingsPanel } from "@/components/SettingsPanel";
import { SignedInRedirect } from "@/components/SignedInRedirect";
import "./globals.css";

import { site } from "@/lib/site";

const title = "MidSnack – Movies, TV Shows & Anime";
const description = "Discover trending movies, TV shows and anime on MidSnack. Explore trailers, build your watchlist and pick up where you left off.";
const images = [{ url: "/m-preview.png", width: 1200, height: 630, alt: "MidSnack" }];

export const metadata: Metadata = {
  metadataBase: site,
  title, description,
  applicationName: "MidSnack",
  icons: {
    icon: { url: "/m-96.png", sizes: "96x96", type: "image/png" },
    apple: "/m-180.png",
  },
  openGraph: { type: "website", siteName: "MidSnack", title, description, images },
  twitter: { card: "summary_large_image", title, description, images },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "MidSnack", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#070809",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
          "@context": "https://schema.org", "@type": "WebSite", name: "MidSnack", url: site.href,
        }).replace(/</g, "\\u003c") }} />
        <link rel="preconnect" href="https://cinesrc.st" />
        <link rel="dns-prefetch" href="//cinesrc.st" />
      </head>
      <body>
        <Providers>
          <SignedInRedirect header={<Header />} footer={<><Footer /><SettingsPanel /></>}>
            {children}
          </SignedInRedirect>
        </Providers>
      </body>
    </html>
  );
}
