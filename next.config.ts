import type { NextConfig } from "next";

/**
 * Headers that never vary. middleware.ts adds the Content Security Policy and HTTPS enforcement,
 * which depend on the request and on APP_ORIGIN.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // For browsers that ignore the policy's frame-ancestors.
  { key: "X-Frame-Options", value: "DENY" },
  // Record IDs and search terms in our addresses never reach another site.
  { key: "Referrer-Policy", value: "same-origin" },
  // Coinbase Wallet opens a window and needs to hear back from it; plain same-origin breaks that.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
};

export default nextConfig;
