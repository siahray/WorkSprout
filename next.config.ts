import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Covers the largest file a Server Action here accepts — payment claim
    // screenshots, up to MAX_SCREENSHOT_BYTES (10 MB) in lib/payment-methods.ts
    // — plus multipart overhead. The Next.js default is 1 MB.
    serverActions: {
      bodySizeLimit: "12mb",
    },
  },
};

export default nextConfig;
