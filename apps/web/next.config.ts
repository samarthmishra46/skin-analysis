import path from "node:path";
import { config } from "dotenv";
import type { NextConfig } from "next";

// Single .env at the repo root (shared with packages/db scripts and the Shopify app).
config({ path: path.resolve(import.meta.dirname, "../../.env"), quiet: true });

const nextConfig: NextConfig = {
  transpilePackages: ["@repo/core", "@repo/db", "@repo/ai"],
  // Keep the MongoDB driver out of the bundle (Node runtime only).
  serverExternalPackages: ["mongoose", "mongodb", "sharp", "@anthropic-ai/sdk"],
  poweredByHeader: false,
  async headers() {
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ...(process.env.NODE_ENV === "production"
        ? [
            {
              key: "Strict-Transport-Security",
              value: "max-age=63072000; includeSubDomains; preload",
            },
          ]
        : []),
    ];
    const noFraming = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    ];
    return [
      { source: "/:path*", headers: security },
      { source: "/dashboard/:path*", headers: noFraming },
      { source: "/(login|signup)", headers: noFraming },
      // Hosted scan page uses the camera on our own origin only.
      {
        source: "/s/:path*",
        headers: [
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
      // Self-hosted MediaPipe assets and the widget: cacheable, usable from brand sites.
      {
        source: "/mediapipe/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
        ],
      },
      {
        source: "/widget/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=300, stale-while-revalidate=3600" },
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
    ];
  },
};

export default nextConfig;
