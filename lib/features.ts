/**
 * Feature flags. Default ON now — the AI chain (Gemini free → Groq free →
 * OpenAI paid → Anthropic paid) handles "no key configured" gracefully with a
 * clear error, so there's no reason to keep features gated behind an extra
 * opt-in. Set the env to "false" to force-disable.
 */

export function aiImportEnabled(): boolean {
  return process.env.AI_IMPORT_ENABLED !== "false";
}

/** AI program generation from a brief. Independent flag from import. */
export function aiProgramGenEnabled(): boolean {
  return process.env.AI_PROGRAM_GEN_ENABLED !== "false";
}

/**
 * WhatsApp integration (coach control panel, "talk to coach" hand-offs, nav
 * links, public contact CTA). HIDDEN by default — product decision to shelve
 * it for now without deleting any code. The pages, lib helpers and webhook all
 * stay intact; only the UI entry points are gated on this flag, so flipping it
 * back on (set WHATSAPP_ENABLED=true, or change this default) restores
 * everything. Defaults OFF unless explicitly enabled.
 */
export function whatsappEnabled(): boolean {
  return process.env.WHATSAPP_ENABLED === "true";
}

/**
 * Paywall for the athlete area. OFF by default so existing clients who pay
 * by bank transfer or through a partner gym keep access. Before turning it
 * on (SUBSCRIPTION_REQUIRED=true), give those clients a manual Subscription
 * row (paymentProvider "manual" or "partner:<name>") — see lib/access.ts.
 */
export function subscriptionRequired(): boolean {
  return process.env.SUBSCRIPTION_REQUIRED === "true";
}
