import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  env: {
    CATALOG_TMDB: String(Boolean(process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY)),
    CATALOG_FANART: String(Boolean(process.env.FANART_API_KEY || process.env.FANART_CLIENT_KEY ||
      process.env.NEXT_PUBLIC_FANART_API_KEY || process.env.NEXT_PUBLIC_FANART_CLIENT_KEY)),
  },
  async headers() {
    return [
      { source: "/:path*", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ] },
      { source: "/:section(account|history|wishlist|sign-in|watch|api)/:path*", headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ] },
    ];
  },
  agentRules: false,
  trailingSlash: true,
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "image.tmdb.org",
      },
      {
        protocol: "https",
        hostname: "api.mediux.pro",
      },
      {
        protocol: "https",
        hostname: "assets.fanart.tv",
      },
      {
        protocol: "https",
        hostname: "upload.wikimedia.org",
      },
      {
        protocol: "https",
        hostname: "images.metahub.space",
      },
      {
        protocol: "https",
        hostname: "m.media-amazon.com",
      },
    ],
  },
};

export default nextConfig;
