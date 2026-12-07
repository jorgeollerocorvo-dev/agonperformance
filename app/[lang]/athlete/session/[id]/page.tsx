import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getDictionary, hasLocale } from "../../../dictionaries";
import { Pill, Button } from "@/components/ui/Card";
import IntensityReview from "@/components/IntensityReview";
import SessionWorkout, { type WorkoutBlock } from "@/components/SessionWorkout";
import VisibilityRefresh from "@/components/VisibilityRefresh";
import WorkoutTimer from "@/components/WorkoutTimer";
import OneRmCalculator from "@/components/OneRmCalculator";
import { ensureMovementVideoUrls } from "@/lib/youtube-search";
import { isYoutubeSearch } from "@/lib/youtube";
import { saveSessionFeedback } from "./actions";
import { loadAthleteEvolution } from "@/lib/athlete-evolution";
import { isRestDay } from "@/lib/rest-day";

export default async function SessionDetail({ params, searchParams }: PageProps<"/[lang]/athlete/session/[id]">) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = await getDictionary(lang);
  const session = await auth();
  const sp = await searchParams;
  const fromCalendar = sp?.from === "calendar";

  const link = await prisma.athleteLink.findFirst({
    where: { userId: session!.user.id, active: true },
  });
  if (!link) notFound();

  const s = await prisma.programSession.findFirst({
    where: { id, programWeek: { program: { athleteId: link.athleteId } } },
    include: {
      programWeek: { include: { program: true } },
      blocks: {
        orderBy: { order: "asc" },
        include: { movements: { orderBy: { order: "asc" }, include: { movement: true } } },
      },
      sessionLog: true,
    },
  });
  if (!s) notFound();

  // Rest day: nothing to log and no feedback to collect, so skip the video
  // resolution + prior-best queries entirely and render a compact badge below.
  const rest = isRestDay(s);

  // Resolve a real YouTube video URL for every movement on this session
  // (cached on the Movement row after first hit, parallelized).
  const resolvedVideoByMovement = new Map<string, string | null>();
  const priorBestByName = new Map<string, number>();
  if (!rest) {
    type MovementContext = { id: string; movementId: string | null; name: string };
    const targets: MovementContext[] = [];
    for (const b of s.blocks) {
      for (const m of b.movements) {
        const p = (m.prescription ?? {}) as Record<string, unknown>;
        const userUrl = typeof p.youtubeUrl === "string" ? p.youtubeUrl : null;
        if (userUrl && !isYoutubeSearch(userUrl)) continue;
        targets.push({ id: m.id, movementId: m.movementId, name: m.movement?.nameEn ?? m.customName ?? "exercise" });
      }
    }
    const resolvedMap = await ensureMovementVideoUrls(
      targets.map((t) => ({ key: t.id, movementId: t.movementId, fallbackName: t.name })),
    );
    for (const [id, url] of resolvedMap) resolvedVideoByMovement.set(id, url);

    // Standard #4-ish: pre-compute each movement's prior best so PR detection is
    // instant on save. We use the same evolution loader the charts read from,
    // so "PR" means what the chart would show — one source of truth.
    const prior = await loadAthleteEvolution(link.athleteId);
    for (const ps of prior) {
      if (ps.metric !== "weight" || ps.best?.weightKg == null) continue;
      // Index under the canonical English name AND the series label (benchmark
      // name) so renames or benchmark-matched movements still look up correctly.
      priorBestByName.set(ps.label.toLowerCase().trim(), ps.best.weightKg);
      priorBestByName.set(ps.key.toLowerCase().trim(), ps.best.weightKg);
    }
  }

  async function toggleComplete() {
    "use server";
    if (!s || !link) return;
    if (s.sessionLog) {
      await prisma.sessionLog.delete({ where: { id: s.sessionLog.id } });
      redirect(`/${lang}/athlete/session/${s.id}${fromCalendar ? "?from=calendar" : ""}`);
    } else {
      // Reload to show the form
      await prisma.sessionLog.create({
        data: { programSessionId: s.id, athleteId: link.athleteId },
      });
      redirect(`/${lang}/athlete/session/${s.id}${fromCalendar ? "?from=calendar" : ""}`);
    }
  }

  const backHref = fromCalendar
    ? `/${lang}/athlete/calendar?month=${s.date.getFullYear()}-${String(s.date.getMonth() + 1).padStart(2, "0")}`
    : `/${lang}/athlete/history`;
  const backLabel = fromCalendar ? (dict.athlete.calendarTitle ?? "Calendar") : dict.nav.history;

  // Find previous and next sessions for day navigation
  const prevSession = await prisma.programSession.findFirst({
    where: {
      programWeek: { program: { athleteId: link.athleteId } },
      date: { lt: s.date },
    },
    orderBy: { date: "desc" },
  });

  const nextSession = await prisma.programSession.findFirst({
    where: {
      programWeek: { program: { athleteId: link.athleteId } },
      date: { gt: s.date },
    },
    orderBy: { date: "asc" },
  });

  // Build the unified workout model: one entry per movement with its localized
  // name, prescription string, resolved demo video, prior best, and coach note.
  const localize = (m: (typeof s.blocks)[number]["movements"][number]) =>
    lang === "es"
      ? (m.movement?.nameEs ?? m.movement?.nameEn ?? m.customName ?? "—")
      : lang === "ar"
      ? (m.movement?.nameAr ?? m.movement?.nameEn ?? m.customName ?? "—")
      : (m.movement?.nameEn ?? m.customName ?? "—");

  const workoutBlocks: WorkoutBlock[] = s.blocks.map((b) => ({
    id: b.id,
    blockCode: b.blockCode ?? "",
    label: b.label ?? null,
    format: b.format ?? null,
    movements: b.movements.map((m, idx) => {
      const p = (m.prescription ?? {}) as Record<string, unknown>;
      const localName = localize(m);
      const prescription = [
        p.sets && `${p.sets}×`,
        p.reps ?? p.reps_range,
        p.load_kg && `${p.load_kg} kg`,
        p.load,
        p.duration_min && `${p.duration_min} min`,
        p.rest && `rest ${p.rest}`,
        p.rpe && `RPE ${p.rpe}`,
      ].filter(Boolean).join(" · ");
      const prescriptionUrl = typeof p.youtubeUrl === "string" ? p.youtubeUrl : null;
      const coachPinned = prescriptionUrl && !isYoutubeSearch(prescriptionUrl) ? prescriptionUrl : null;
      const videoUrl = coachPinned ?? resolvedVideoByMovement.get(m.id) ?? m.movement?.videoUrl ?? prescriptionUrl ?? null;
      const canonical = (m.movement?.nameEn ?? m.customName ?? localName).toLowerCase().trim();
      return {
        id: m.id,
        blockCode: b.blockCode ?? "",
        idx,
        name: localName,
        prescription,
        prescribedLoad: (p.load as string | undefined) ?? (p.load_kg != null ? `${p.load_kg} kg` : null),
        prescribedReps: (p.reps as string | undefined) ?? (p.reps_range as string | undefined) ?? null,
        previousBestKg: priorBestByName.get(canonical) ?? null,
        videoUrl,
        coachNotes: typeof p.notes === "string" && p.notes ? p.notes : null,
      };
    }),
  }));

  return (
    <div className="space-y-6">
      {/* When the athlete comes back to this tab/window, re-fetch so any
          coach edits (renamed movements, new videos, new blocks) show up
          without needing a hard refresh. Throttled to once every 30s. */}
      <VisibilityRefresh />
      <Link href={backHref} className="text-sm text-[var(--ink-muted)] hover:underline">← {backLabel}</Link>

      <header className="flex items-baseline justify-between gap-3 flex-wrap">
        <div>
          <p className="text-sm text-[var(--ink-muted)]">{s.programWeek.program.title}</p>
          <h1 className="text-3xl font-bold">{s.day} · {s.date.toISOString().slice(0, 10)}</h1>
          {s.focus && <p className="text-sm text-[var(--ink-muted)] mt-1">{s.focus}</p>}
        </div>
        <div className="flex items-center gap-2">
          {prevSession ? (
            <Link
              href={`/${lang}/athlete/session/${prevSession.id}${fromCalendar ? "?from=calendar" : ""}`}
              className="rounded-full border border-[var(--border)] bg-white px-3 py-1.5 text-sm hover:bg-[var(--surface-2)]"
              title={`← ${prevSession.date.toISOString().slice(0, 10)}`}
            >
              ←
            </Link>
          ) : (
            <div className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-sm text-[var(--ink-muted)]">
              ←
            </div>
          )}
          {nextSession ? (
            <Link
              href={`/${lang}/athlete/session/${nextSession.id}${fromCalendar ? "?from=calendar" : ""}`}
              className="rounded-full border border-[var(--border)] bg-white px-3 py-1.5 text-sm hover:bg-[var(--surface-2)]"
              title={`→ ${nextSession.date.toISOString().slice(0, 10)}`}
            >
              →
            </Link>
          ) : (
            <div className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-sm text-[var(--ink-muted)]">
              →
            </div>
          )}
          {s.sessionLog && <Pill color="success">{dict.athlete.completed}</Pill>}
        </div>
      </header>

      {rest ? (
        /* Rest day: no timer, no logging grid, no feedback — just a calm badge
           so the client knows today is recovery and moves on. */
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-8 text-center">
          <div className="text-4xl">😴</div>
          <div className="mt-2 text-lg font-bold">{dict.athlete.restDay ?? "Rest day"}</div>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">{dict.athlete.restDaySub}</p>
        </div>
      ) : (
        <>
          {/* Live workout tools: rest timer + 1RM calc, up top like TrueCoach/Hevy. */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <WorkoutTimer compact />
            <OneRmCalculator />
          </div>

          {sp?.saveErr && (
            <div className="rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm p-3">
              ✕ {String(sp.saveErr)}
            </div>
          )}

          {/* Unified workout: one card per exercise — small demo video, the coach's
              prescription, inline logging, and a "last time" reference. One scroll,
              log in place. Prior bests feed PR detection + the dopamine confetti. */}
          <SessionWorkout
            sessionId={s.id}
            lang={lang}
            blocks={workoutBlocks}
            initialActuals={((s.sessionLog?.actuals ?? {}) as Record<string, { load?: string; reps?: string; time?: string; notes?: string }>)}
          />

          {s.sessionLog && (
            <IntensityReview
              sessionId={s.id}
              lang={lang}
              initialFeedback={s.sessionLog.intensityFeedback}
              initialReview={s.sessionLog.intensityReview}
              dict={{}}
            />
          )}

          <form action={toggleComplete}>
            <Button size="lg" variant={s.sessionLog ? "outline" : "primary"}>
              {s.sessionLog
                ? `↺ ${dict.athlete.unmark ?? "Mark as not done"}`
                : `✓ ${dict.athlete.markDone}`}
            </Button>
          </form>
        </>
      )}
    </div>
  );
}
