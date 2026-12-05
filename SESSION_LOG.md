# Session log — Agon Performance

A rolling summary of what was built and decided across the long Claude Code
sessions, so the state is portable: clone the repo on any device, read this
file, resume. Append new sessions at the top; keep older entries for context.

Last updated: 2026-12-05

## Where to look first

| Question | File |
|---|---|
| How is the app structured? | `README.md` |
| What invariants must never regress? | `STANDARDS.md` |
| How do I move hosting to Vercel? | `MIGRATION.md` |
| What's the competitor + design-tool audit? | `reports/Agon Performance app audit 2026.md` |
| What's the status of each marketing play? | `/en/coach/marketing` (Jorge-only in-app) |

## 2026-12-02 → 2026-12-05 · Multi-coach, notifications, WhatsApp shelved

> This entry reflects the CURRENT truth and supersedes older entries where they
> conflict (notably: WhatsApp is now hidden, and Railway deploys fine — it is
> NOT in degraded mode).

### Multi-coach access control (`lib/coach-access.ts`)
- Jorge (`jorge.ollero.corvo@gmail.com`) is admin → sees/edits EVERY coach's
  clients, programs and the global movement library.
- Any other coach is scoped to their own roster via `getCoachContext` +
  `athleteScope` / `programScope` where-fragments. Admin → `{}`, coach →
  `{ coachProfileId }`. Applied across ~11 athlete/program files + actions.
- Coaches create their own clients (email can be fake, password = phone),
  auto-numbered per roster. Movements: read-only global library + add their own
  `CoachMovement` (name + optional YouTube link) via `coach/movements/actions.ts`.
- Jorge-only nav: Coaches Area (create coaches — `admin/coaches`), Catalog,
  Marketing, AI HQ, Leads, Consultations.
- Reassign a client to another coach renumbers `clientNumber` in the target
  roster to avoid the `@@unique([coachProfileId, clientNumber])` collision.

### Athlete detail page — no more forced redirect
- Opening an athlete with an `activeProgramId` used to auto-redirect to the
  program builder, hiding the Perfil / Acceso cliente tabs. Fixed: lands on the
  profile; header has a one-click **Abrir programa** button instead.

### Coach notification center (NEW)
- Bell in the coach header (`components/NotificationBell.tsx`, line-style SVG
  using `--ink`/`--primary` tokens) + `/coach/notifications` page.
- **1 click → compact dropdown** (quick/reduced view, marks seen); **2nd click
  / "Ver todas" / a row → full page** with expanded per-movement detail.
- Engine `lib/coach-notifications.ts`: `loadNotificationSummaries` (light, for
  the dropdown/badge) + `loadCoachNotifications` (full, with blocks/movements).
  DERIVED from SessionLog (single source of truth), scoped per coach (admin sees
  all). Unread = per-device `localStorage` marker (`agon:notifs:lastSeen`).
- This also fixed "coach can't see client results": the program builder loads
  SessionLog but never renders actuals — the feed surfaces them directly.

### Durability (hard rule: never lose logged data)
- `saveActuals` (`app/[lang]/athlete/session/[id]/actions.ts`) now MERGES into
  `SessionLog.actuals` instead of replacing it, so a partial/stale/second-device
  submit can never wipe earlier entries. Reinforces STANDARDS #1.

### Client workout view (earlier this stretch)
- `components/SessionWorkout.tsx`: one card per exercise, inline weight/reps/time
  log, small tap-to-expand demo video, PR detection + confetti. Replaces the old
  split (big video cards + separate actuals form).
- Coach builder (`ProgramBuilder.tsx`) autosaves every 30s (interval, no
  `router.refresh()` per keystroke) + flush on unload — fixes keyboard lag and
  video reloads.

### WhatsApp SHELVED (hidden, no code deleted)
- `whatsappEnabled()` flag in `lib/features.ts`, **OFF by default**. Set
  `WHATSAPP_ENABLED=true` (or flip the default) to restore everything.
- Gates every WhatsApp UI entry: coach + athlete nav (desktop/mobile), coach
  dashboard stat/button, `/coach/whatsapp` (→ notFound), `/athlete/talk` +
  `/messages` (→ bounce to home), public coach-profile contact CTA.
- Untouched: pages, `lib/whatsapp*`, `/api/whatsapp/webhook`.

### Deploy / verify
- Railway auto-deploys from GitHub `main`. Working branch this stretch:
  `feat/nature-diet-demo` (fast-forwarded to main each push).
- No local dev server here (cloud-native: no `DATABASE_URL` locally). Verify a
  deploy by the asset-signature change on `/en/login`:
  `curl -s .../en/login | grep -oE '/_next/static/[^"]+\.(js|css)' | sort | md5`.

### Demo account (Nature Diet)
- Client `demo@agonperformance.com` is owned by Jorge's CoachProfile. Seed:
  `scripts/seed_nature_diet_demo.ts` (idempotent, resets the week's dates;
  password is passed via argv, never committed).
- Re-seed from any device:
  `railway run npx tsx scripts/seed_nature_diet_demo.ts <email> <password> <YYYY-MM-DD>`
  (needs `railway login` first).

### Pending / next-step punch list (this stretch)
1. **Records per movement** (bench, squat, 5×…) surfaced for coach AND client —
   `lib/athlete-evolution.ts` already computes per-movement bests; needs a
   clearer UI (TrueCoach's PR/history graphs are its weak point per reviews).
2. **Jorge-only hub** — "Coaches Area" already creates coaches; make it also
   create clients / a clearer admin home.
3. **Clarify "catalog"** the user mentioned (unify emoji icons → line style? the
   admin Catalog page? the movements catalog?) and decide whether clients/
   athletes also get a notification bell (for coach edits/comments).
4. **Demo re-seed** — needs `railway login`; refresh dates to today + set a
   known password for recording the promo video.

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
