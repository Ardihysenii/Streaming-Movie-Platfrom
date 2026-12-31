import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/AppChrome";
import { Footer } from "@/components/Footer";
import { Providers } from "@/components/Providers";
import { SettingsPanel } from "@/components/SettingsPanel";
import { SignedInRedirect } from "@/components/SignedInRedirect";
import "./globals.css";

export const metadata: Metadata = {
  title: "NIGHTOWL — Your cinema, uninterrupted",
  description: "A personal, cinematic movie discovery and viewing interface.",
  applicationName: "NIGHTOWL",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "NightOwl",
    statusBarStyle: "black-translucent",
  },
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
