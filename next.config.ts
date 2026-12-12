import type { NextConfig } from "next";

/**
 * Baseline HTTP security headers applied to every response.
 *
 * These are the high-value, low-risk hardening headers that do not depend on
 * the page's content:
 *  - HSTS: force HTTPS (Railway already serves HTTPS) and protect subdomains.
 *  - X-Frame-Options + frame-ancestors: block clickjacking (no one may frame us).
 *  - X-Content-Type-Options: stop MIME-sniffing.
 *  - Referrer-Policy: don't leak full URLs (which can contain ids) cross-site.
 *  - Permissions-Policy: switch off powerful features the app doesn't use.
 *
 * NOTE: a full Content-Security-Policy (script/style/connect allow-lists) is a
 * strong next step but must be tuned against the app's real inline scripts,
 * Stripe, YouTube embeds and image hosts, so it is intentionally NOT set here
 * automatically — adding a wrong CSP would break the UI. The frame-ancestors
 * directive below is the one CSP rule that is safe to ship unconditionally.
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "geolocation=(), microphone=(), payment=(self)" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
