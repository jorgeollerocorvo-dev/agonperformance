import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hasLocale } from "../../dictionaries";
import { Card } from "@/components/ui/Card";
import SeedMonthButton from "./SeedMonthButton";
import { resolveDemoAthleteId } from "@/lib/demo-athlete";

export const dynamic = "force-dynamic";

/**
 * Admin "Demo month" page — fill the Nature Diet demo client's calendar with a
 * full, progressed month of training in one click. Used to keep the partnership
 * demo account looking complete (training + rest days, week-over-week
 * progression, past days completed with logged weights → calendar ✓ + PRs).
 *
 * Guarded by the admin layout (Jorge only).
 */
export default async function DemoAdmin({ params }: PageProps<"/[lang]/admin/demo">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();

  const athleteId = await resolveDemoAthleteId();
  const athlete = athleteId
    ? await prisma.athlete.findUnique({
        where: { id: athleteId },
        select: { id: true, fullName: true, activeProgramId: true },
      })
    : null;

  const activeProgram = athlete?.activeProgramId
    ? await prisma.program.findUnique({
        where: { id: athlete.activeProgramId },
        select: { title: true },
      })
    : null;

  const sessionCount = athlete
    ? await prisma.programSession.count({
        where: { programWeek: { program: { athleteId: athlete.id } } },
      })
    : 0;
  const completedCount = athlete
    ? await prisma.sessionLog.count({ where: { athleteId: athlete.id } })
    : 0;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold">Demo month</h1>
        <p className="text-sm text-[var(--ink-muted)] mt-1">
          Fill the Nature&nbsp;Diet demo client&apos;s calendar with a complete, progressing month of
          training — training days and rest days, with the past week already completed and logged so
          the calendar shows ✓ and the Evolution page shows PRs. Used for screenshots and the
          partnership brochure.
        </p>
      </div>

      {!athlete ? (
        <Card className="space-y-2">
          <p className="text-sm text-[var(--danger)]">
            The demo client (<code>demo@agonperformance.com</code>) couldn&apos;t be found. Run the
            demo seed script first, then come back here.
          </p>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Card className="text-center py-4">
              <div className="text-2xl font-bold">{sessionCount}</div>
              <div className="text-xs text-[var(--ink-muted)]">days scheduled</div>
            </Card>
            <Card className="text-center py-4">
              <div className="text-2xl font-bold text-emerald-600">{completedCount}</div>
              <div className="text-xs text-[var(--ink-muted)]">days completed</div>
            </Card>
            <Card className="text-center py-4">
              <div className="text-sm font-semibold">{activeProgram?.title ?? "—"}</div>
              <div className="text-xs text-[var(--ink-muted)]">active program</div>
            </Card>
          </div>

          <Card className="space-y-2">
            <h2 className="font-bold">Fill this month</h2>
            <p className="text-sm text-[var(--ink-muted)]">
              Rebuilds the demo program for the current month as five progressing weeks
              (Foundation → Build → Peak → Deload). Every day is filled; the already-past training
              days are marked complete with logged weights and reps. Safe to click again — it just
              rewrites the same month.
            </p>
            <SeedMonthButton />
          </Card>

          <div className="text-sm">
            <Link
              href={`/${lang}/athlete/calendar`}
              className="text-[var(--primary)] hover:underline font-semibold"
            >
              → Open the athlete calendar to see the result
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
