import type { NextConfig } from "next";

// Security headers. HSTS and upgrade-insecure-requests are production-only so
// local http://localhost keeps working.
const isProd = process.env.NODE_ENV === "production";

// The browser talks to Supabase directly (auth, session refresh), and signed
// storage URLs are reached through same-origin redirects.
const supabaseOrigin = (() => {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
})();
const supabaseWs = supabaseOrigin.replace(/^https:/, "wss:");

const connectSrc = ["'self'", supabaseOrigin, supabaseWs].filter(Boolean).join(" ");
const imgSrc = ["'self'", "data:", "blob:", supabaseOrigin].filter(Boolean).join(" ");

// Inline scripts/styles are allowed because Next.js ships its bootstrap inline
// and the UI uses inline style props. Everything else is locked to self.
// No nonce: a static next.config header cannot vary per request.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src ${imgSrc}`,
  "font-src 'self' data:",
  `connect-src ${connectSrc}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "report-uri /api/csp-report",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  ...(isProd
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Covers the largest file a Server Action here accepts — payment claim
    // screenshots, up to MAX_SCREENSHOT_BYTES (10 MB) in lib/payment-methods.ts
    // — plus multipart overhead. The Next.js default is 1 MB.
    serverActions: {
      bodySizeLimit: "12mb",
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
