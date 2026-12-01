# Session log — Agon Performance

A rolling summary of what was built and decided across the long Claude Code
sessions, so the state is portable: clone the repo on any device, read this
file, resume. Append new sessions at the top; keep older entries for context.

Last updated: 2026-12-01

## Where to look first

| Question | File |
|---|---|
| How is the app structured? | `README.md` |
| What invariants must never regress? | `STANDARDS.md` |
| How do I move hosting to Vercel? | `MIGRATION.md` |
| What's the competitor + design-tool audit? | `reports/Agon Performance app audit 2026.md` |
| What's the status of each marketing play? | `/en/coach/marketing` (Jorge-only in-app) |

## 2026-11 → 2026-12 · Work completed

### UI + navigation
- **Dark mode cancelled** — single light scheme now, but CSS variables
  stay so a palette swap is 10 lines in `globals.css`.
- **Tabbed sections** for `/account` (Resumen · Mi plan · Progreso ·
  Ajustes) and `/coach/athletes/[id]` (Perfil · Programas · Acceso cliente ·
  Admin Jorge-only). Component at `components/Tabs.tsx`.
- **Collapsible calendar** on the program builder — eats less vertical
  space; opens on click.
- **Theme-aware Branded header + wrappers** — fixed white-top / dark-cards
  split bug.
- **Messages removed** → everything routes to WhatsApp. `/messages`
  redirects based on role; `wa.me` deep links from the coach picker.
- **Doctoralia-style coach finder** at `/[lang]/coaches` with hero,
  advanced sidebar filters, Qatar quick-pick chips, sticky map, premium
  cards with featured/verified badges.

### AI
- **Progression week smarter**:
  - Sees actual logged loads (SessionLog.actuals), intensityFeedback,
    1RMs, benchmarks, last 3 check-ins
  - System prompt with coach heuristics: autoregulate from feedback,
    deload cadence, progression templates per category
  - 3-layer fallback: AI → AI retry → deterministic skeleton
  - **No-data rule**: if the athlete logged nothing, generate movement
    names only with sets/reps/load=null for the coach to fill
- **Program generator from brief** gets the same fallback chain + no-data
  rule; `buildSkeletonProgram()` is the last resort.
- **Loading indicator on AI gen submit** (`AiGenerateSubmit` with
  `useFormStatus` + elapsed counter + phase-based hints).
- **OpenAI provider added to the chain**: Gemini free → Groq free →
  OpenAI paid → Anthropic paid. Vision chain also supports gpt-4o.
  Clarified in docs: ChatGPT Plus ≠ OpenAI API.
- **Feature flags default ON** now (`AI_PROGRAM_GEN_ENABLED`,
  `AI_IMPORT_ENABLED`) — the chain handles missing keys cleanly, no
  reason for extra gating.
- **saveProgram rename detection** — when the coach renames a movement
  the old library FK + old prescription.youtubeUrl are dropped so the
  fresh library match (or YouTube bootstrap) wins. ProgramBuilder
  clears youtubeUrl in local state on name change + `router.refresh()`
  after save pulls the server-resolved URL back without reload.

### Features added
- **WhatsApp bot** at `/[lang]/coach/whatsapp` — Meta Cloud API (free
  tier 1000 convos/mo), AI responder with escalation keywords, coach
  manual override.
- **Testimonials section** on landing page — bilingual ar/en, 3
  cards, header count '20+ reviews' until actual count > 20.
- **Pricing page** `/[lang]/pricing` — 3 tiers (990 / 1490 / 2490 QAR),
  Stripe Checkout + webhook, graceful fallback when Stripe not configured.
- **Marketing tab** `/en/coach/marketing` (Jorge-only) — launch timeline,
  decks + assets, active campaigns with KPI targets, brand voice quotes.
- **Client numbers (#N)** per coach — `Athlete.clientNumber` auto-assigned
  on create, backfilled on existing 8 athletes, displayed in lists +
  headers + copy-day picker.
- **AI program never-fail fallback** — skeleton program with weeks ×
  daysPerWeek structure, W + A + B blocks, empty movement arrays.

### Data + ops
- **Neon schema verified** in sync with local prisma/schema.prisma.
  Latest additions: AiCache, ProgressPhoto, BodyMeasurement, CheckIn,
  Habit, HabitLog, MessageTemplate, PushSubscription, NutritionPlan,
  AppTestimonial, WhatsAppMessage, + columns Movement.updatedAt,
  ProgramMovement.createdAt, SubscriptionPlan.providerPriceId,
  Athlete.status, Athlete.clientNumber.
- **Vercel migration prep** — `vercel.json` with per-route maxDuration,
  3 page-level `maxDuration = 60` exports for AI routes, full
  `MIGRATION.md` with env-var checklist + rollback plan.
- **Instagram bot project** at `/Users/jorgeollero/Claude/instagram_bot/`
  — `@higgsfield/client` installed, `higgsfield-example.js` ready to
  run with Seedance 2.5 text-to-video. User needs to add
  `HF_CREDENTIALS` to `.env.local` locally.

## Open items / next-step punch list

1. **Deploy** — Railway in degraded mode; user should trigger Vercel
   import (`MIGRATION.md`) when access is possible.
2. **Set env vars on host**: `GEMINI_API_KEY` (free) at minimum. Optional:
   `GROQ_API_KEY`, `OPENAI_API_KEY`, `VAPID_*`, `STRIPE_*`,
   `WHATSAPP_*`.
3. **Batch copy-day** — half-built, reverted. The refactor needs
   extracting pure logic from the redirect-wrapped action so a loop
   doesn't terminate on the first redirect throw.
4. **Higgsfield smoke test** — `node --env-file=.env.local
   higgsfield-example.js` once the user adds the credential locally.
5. **Instagram auto-poster** — pending Higgsfield working + Meta IG
   Business account.
6. **Palette iteration** — user wanted another visual pass on the single
   light scheme. Edit `:root` in `globals.css` only, no component touches.
7. **Coach self-signup** — no marketplace flow for other coaches to
   onboard yet. Future feature when you want to expand beyond Jorge.

## Session portability: using this from another device

### On another computer
```bash
gh repo clone jorgeollerocorvo-dev/agonperformance
cd agonperformance
cat SESSION_LOG.md     # start here
cp .env.example .env.local
# paste DATABASE_URL + AUTH_SECRET + any AI key from Vercel/Railway
npm install
npm run dev
```

### On claude.ai (web) or another Claude Code instance
Copy this file's contents into the new chat so the model knows the
state, then point it at `README.md` + `STANDARDS.md` for ongoing rules.

## Standards reminder

Non-negotiable invariants (full text in `STANDARDS.md`):

1. **Saves are sacred** — no silent failures, no false errors, batched DB
   writes only.
2. **Program UI is fast; videos stay quiet** — no autoplay anywhere.
3. **Library-first for movements** — library match before any YouTube
   call.
4. **Auto-promote stable movements** — >24h in a client program with a
   demo URL → copy to the coach's library.
