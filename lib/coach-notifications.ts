import { prisma } from "@/lib/prisma";
import type { CoachContext } from "@/lib/coach-access";

/**
 * Coach notification feed.
 *
 * Durability-first design: notifications are DERIVED from SessionLog — the
 * single source of truth for everything a client logs — rather than written to
 * a separate events table that could drift or be lost. Every completed session
 * (the client marked it done, logged actuals, and/or left an intensity review)
 * surfaces as one notification showing exactly what was recorded.
 */

export type LoggedMovement = {
  name: string;
  load?: string;
  reps?: string;
  time?: string;
  notes?: string;
};

export type CoachNotification = {
  /** SessionLog id (stable key). */
  id: string;
  athleteId: string;
  athleteName: string;
  clientNumber: number | null;
  /** Owning coach's display name — only meaningful for the admin (Jorge) feed. */
  ownerCoachName: string | null;
  programId: string;
  programTitle: string;
  sessionId: string;
  day: string | null;
  /** ISO date (YYYY-MM-DD) of the session. */
  date: string;
  /** ISO datetime the client completed/last-logged the session. */
  completedAt: string;
  loggedMovements: LoggedMovement[];
  intensityFeedback: number | null;
  intensityReview: string | null;
  /** True when the client actually logged weights/reps/time (not just "done"). */
  hasData: boolean;
};

/**
 * Prisma `where` fragment scoping a SessionLog query to what the caller may
 * see: admin → every coach's clients, coach → only their own roster.
 */
function sessionLogScope(ctx: CoachContext): Record<string, unknown> {
  if (ctx.isAdmin) return {};
  return { athlete: { coachProfileId: ctx.coachProfile?.id ?? "__no_access__" } };
}

/**
 * Lightweight: just the timestamps of recent activity, for the bell's unread
 * badge. Cheap enough to run in the coach layout on every page load.
 */
export async function loadNotificationTimestamps(ctx: CoachContext, take = 50): Promise<string[]> {
  const rows = await prisma.sessionLog.findMany({
    where: sessionLogScope(ctx),
    orderBy: { completedAt: "desc" },
    take,
    select: { completedAt: true },
  });
  return rows.map((r) => r.completedAt.toISOString());
}

export type NotificationSummary = {
  id: string;
  athleteId: string;
  athleteName: string;
  clientNumber: number | null;
  ownerCoachName: string | null;
  programId: string;
  day: string | null;
  date: string;
  completedAt: string;
  /** How many movements had logged values (0 = just marked "done"). */
  loggedCount: number;
  intensityFeedback: number | null;
  hasReview: boolean;
};

/**
 * Reduced feed for the bell's dropdown — who / what / when, no per-movement
 * detail. Lighter than the full loader (no block/movement joins): it reads the
 * actuals JSON directly and just counts logged movements.
 */
export async function loadNotificationSummaries(ctx: CoachContext, take = 8): Promise<NotificationSummary[]> {
  const rows = await prisma.sessionLog.findMany({
    where: sessionLogScope(ctx),
    orderBy: { completedAt: "desc" },
    take,
    select: {
      id: true,
      completedAt: true,
      actuals: true,
      intensityFeedback: true,
      intensityReview: true,
      athlete: {
        select: {
          id: true,
          fullName: true,
          clientNumber: true,
          coachProfile: { select: { user: { select: { displayName: true, fullName: true } } } },
        },
      },
      programSession: {
        select: {
          day: true,
          date: true,
          programWeek: { select: { program: { select: { id: true } } } },
        },
      },
    },
  });

  return rows.map((r) => {
    const actuals = (r.actuals ?? {}) as Record<string, LoggedMovement>;
    let loggedCount = 0;
    for (const v of Object.values(actuals)) {
      if (v && (v.load || v.reps || v.time || v.notes)) loggedCount++;
    }
    const owner = r.athlete.coachProfile?.user;
    return {
      id: r.id,
      athleteId: r.athlete.id,
      athleteName: r.athlete.fullName,
      clientNumber: r.athlete.clientNumber,
      ownerCoachName: owner?.displayName ?? owner?.fullName ?? null,
      programId: r.programSession.programWeek.program.id,
      day: r.programSession.day,
      date: r.programSession.date.toISOString().slice(0, 10),
      completedAt: r.completedAt.toISOString(),
      loggedCount,
      intensityFeedback: r.intensityFeedback,
      hasReview: !!r.intensityReview,
    };
  });
}

/**
 * The full feed with per-movement logged values, for the notifications page.
 */
export async function loadCoachNotifications(ctx: CoachContext, take = 60): Promise<CoachNotification[]> {
  const logs = await prisma.sessionLog.findMany({
    where: sessionLogScope(ctx),
    orderBy: { completedAt: "desc" },
    take,
    include: {
      athlete: {
        select: {
          id: true,
          fullName: true,
          clientNumber: true,
          coachProfile: { select: { user: { select: { displayName: true, fullName: true } } } },
        },
      },
      programSession: {
        include: {
          programWeek: { include: { program: { select: { id: true, title: true } } } },
          blocks: {
            orderBy: { order: "asc" },
            include: { movements: { orderBy: { order: "asc" }, include: { movement: true } } },
          },
        },
      },
    },
  });

  return logs.map((log) => {
    const actuals = (log.actuals ?? {}) as Record<string, LoggedMovement>;
    const movements = log.programSession.blocks.flatMap((b) => b.movements);
    const loggedMovements: LoggedMovement[] = [];
    for (const m of movements) {
      const a = actuals[m.id];
      if (!a || (!a.load && !a.reps && !a.time && !a.notes)) continue;
      loggedMovements.push({
        name: m.customName ?? m.movement?.nameEn ?? "—",
        load: a.load,
        reps: a.reps,
        time: a.time,
        notes: a.notes,
      });
    }
    const owner = log.athlete.coachProfile?.user;
    return {
      id: log.id,
      athleteId: log.athlete.id,
      athleteName: log.athlete.fullName,
      clientNumber: log.athlete.clientNumber,
      ownerCoachName: owner?.displayName ?? owner?.fullName ?? null,
      programId: log.programSession.programWeek.program.id,
      programTitle: log.programSession.programWeek.program.title,
      sessionId: log.programSession.id,
      day: log.programSession.day,
      date: log.programSession.date.toISOString().slice(0, 10),
      completedAt: log.completedAt.toISOString(),
      loggedMovements,
      intensityFeedback: log.intensityFeedback,
      intensityReview: log.intensityReview,
      hasData: loggedMovements.length > 0,
    };
  });
}
