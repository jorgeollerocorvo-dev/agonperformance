/**
 * Public origin of the app (no trailing slash). Set PUBLIC_URL when the
 * domain changes (Railway → Vercel, custom domain) so origin checks, Stripe
 * redirects and shared links follow without code edits.
 */
export const APP_ORIGIN = (process.env.PUBLIC_URL ?? "https://web-production-83d44.up.railway.app").trim().replace(/\/+$/, "");
