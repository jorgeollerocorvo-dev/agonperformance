/**
 * Full-month demo program for the Nature Diet partnership client.
 *
 * Builds a progressive, 5-week home-training block that fills an entire
 * calendar month (e.g. all of December) — training days + rest days — so the
 * demo account's calendar is never empty and visibly PROGRESSES week over week.
 *
 * This module is intentionally free of a live Prisma client: it exports pure
 * plan-building (`buildMonthPlan`) and a writer (`writeDemoMonthProgram`) that
 * takes a transaction client. That lets BOTH the standalone seed script
 * (`scripts/seed_nature_diet_demo.ts`, its own PrismaClient) and the in-app
 * admin action (`/[lang]/admin/demo`, the deployed app's prisma) share one
 * source of truth — they can never drift apart.
 *
 * Progression model (week 1 → 5):
 *   Foundation → Build → Build+ → Peak → Deload
 *   - strength: reps climb then sets bump at Peak, Deload pulls both back
 *   - core holds: hold time climbs each week, resets on Deload
 *   - conditioning: rounds climb (4 → 5), Deload drops to 3
 *
 * Past training days (date strictly before "today") are written as COMPLETED
 * SessionLogs with logged weights/reps/time, so the calendar shows ✓, the
 * month-summary bar fills, and the Evolution page shows real PRs.
 */
import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/** Keep the same program key as the original 1-week seed so this REPLACES it. */
export const DEMO_PROGRAM_KEY = "nature_diet_demo_home_week1";
export const DEMO_PROGRAM_TITLE = "Home Training — December";
export const DEMO_PROGRAM_GOAL = "Build strength and consistency at home";

const WARMUP_NOTE =
  "5-min warm-up first: jumping jacks, arm circles, bodyweight squats. " +
  "Pick a dumbbell weight that leaves 2–3 reps in reserve.";

const WEEK_THEME = ["Foundation", "Build", "Build +", "Peak", "Deload"] as const;

// How each week nudges the work. Index 0 == week 1.
const REP_ADD = [0, 1, 2, 2, -2]; // added to the leading rep count on strength / bodyweight moves
const SET_ADD = [0, 0, 0, 1, -1]; // added to prescribed sets
const HOLD_ADD = [0, 5, 10, 15, 0]; // seconds added to timed holds (plank etc.)
const COND_ROUNDS = [4, 4, 5, 5, 3]; // conditioning circuit rounds per week
const LOAD_STEP_KG = 2.5; // weekly load bump used for logged weights / targets

type Kind = "load" | "reps" | "time";

type MoveTpl = {
  name: string;
  videoId: string;
  kind: Kind;
  sets: string | null;
  reps: string;
  rest: string | null;
  /** Working weight (kg) for `load` moves — the number we log + progress. */
  baseLoadKg?: number;
};

type DayTpl = {
  focus: string | null;
  intensity: "Light" | "Moderate" | "Hard" | null;
  isRest: boolean;
  note: string | null;
  blockLabel: string | null;
  blockFormat: string | null;
  blockRestSec: number | null;
  movements: MoveTpl[];
};

/** The repeating 7-day cycle (same split the original demo used). */
const CYCLE: DayTpl[] = [
  {
    focus: "Full body strength",
    intensity: "Hard",
    isRest: false,
    note: WARMUP_NOTE,
    blockLabel: "Full body strength",
    blockFormat: null,
    blockRestSec: null,
    movements: [
      { name: "Dumbbell Goblet Squat", videoId: "zsN2WvklwDk", kind: "load", sets: "4", reps: "10", rest: "75s", baseLoadKg: 22 },
      { name: "Dumbbell Floor Press", videoId: "T0Y3OBF1bNI", kind: "load", sets: "4", reps: "10", rest: "75s", baseLoadKg: 14 },
      { name: "Dumbbell Bent-Over Row", videoId: "DJfQN6xJL28", kind: "load", sets: "4", reps: "10", rest: "75s", baseLoadKg: 16 },
      { name: "Dumbbell Romanian Deadlift", videoId: "3USggQXRw_U", kind: "load", sets: "3", reps: "10", rest: "60s", baseLoadKg: 18 },
      { name: "Plank", videoId: "mwlp75MS6Rg", kind: "time", sets: "3", reps: "40 s", rest: "45s" },
    ],
  },
  {
    focus: "Lower body + core",
    intensity: "Hard",
    isRest: false,
    note: WARMUP_NOTE,
    blockLabel: "Lower body + core",
    blockFormat: null,
    blockRestSec: null,
    movements: [
      { name: "Dumbbell Reverse Lunge", videoId: "GcYirgCLhnI", kind: "reps", sets: "3", reps: "8 / leg", rest: "60s" },
      { name: "Bulgarian Split Squat (back foot on a chair)", videoId: "zFbhMqkvg6o", kind: "reps", sets: "3", reps: "8 / leg", rest: "60s" },
      { name: "Glute Bridge", videoId: "MD_-0I7LIiQ", kind: "reps", sets: "3", reps: "15", rest: "45s" },
      { name: "Dead Bug", videoId: "bxn9FBrt4-A", kind: "reps", sets: "3", reps: "8 / side", rest: "45s" },
    ],
  },
  {
    focus: null,
    intensity: null,
    isRest: true,
    note: "Rest day, or a relaxed 30-min walk.",
    blockLabel: null,
    blockFormat: null,
    blockRestSec: null,
    movements: [],
  },
  {
    focus: "Upper body",
    intensity: "Hard",
    isRest: false,
    note: WARMUP_NOTE,
    blockLabel: "Upper body",
    blockFormat: null,
    blockRestSec: null,
    movements: [
      { name: "Push-Up", videoId: "WDIpL0pjun0", kind: "reps", sets: "4", reps: "10", rest: "60s" },
      { name: "Standing Dumbbell Shoulder Press", videoId: "0FuzhFsGgSI", kind: "load", sets: "3", reps: "10", rest: "60s", baseLoadKg: 12 },
      { name: "Dumbbell Bent-Over Row", videoId: "DJfQN6xJL28", kind: "load", sets: "3", reps: "12", rest: "60s", baseLoadKg: 16 },
      { name: "Dumbbell Lateral Raise", videoId: "XPPfnSEATJA", kind: "load", sets: "3", reps: "12", rest: "45s", baseLoadKg: 7 },
      { name: "Dumbbell Biceps Curl", videoId: "d_TfENBv38s", kind: "load", sets: "3", reps: "12", rest: "45s", baseLoadKg: 10 },
    ],
  },
  {
    focus: "Conditioning circuit",
    intensity: "Hard",
    isRest: false,
    note: WARMUP_NOTE,
    blockLabel: "Conditioning circuit",
    blockFormat: "4 rounds · 40s work / 20s rest · 90s between rounds",
    blockRestSec: 90,
    movements: [
      { name: "Dumbbell Thruster", videoId: "tJP-fwf5ASA", kind: "time", sets: null, reps: "40 s", rest: null },
      { name: "Mountain Climbers", videoId: "hq_0YlyfqGM", kind: "time", sets: null, reps: "40 s", rest: null },
      { name: "Dumbbell Goblet Squat", videoId: "zsN2WvklwDk", kind: "time", sets: null, reps: "40 s", rest: null },
      { name: "Burpee (step back if needed)", videoId: "wGvBfVeCNko", kind: "time", sets: null, reps: "40 s", rest: null },
      { name: "Plank", videoId: "mwlp75MS6Rg", kind: "time", sets: null, reps: "40 s", rest: null },
    ],
  },
  {
    focus: null,
    intensity: "Light",
    isRest: true,
    note: "30–45 min walk + 10 min stretching.",
    blockLabel: null,
    blockFormat: null,
    blockRestSec: null,
    movements: [],
  },
  {
    focus: null,
    intensity: null,
    isRest: true,
    note: "Full rest day.",
    blockLabel: null,
    blockFormat: null,
    blockRestSec: null,
    movements: [],
  },
];

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function addDaysUtc(base: Date, days: number): Date {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/** Midnight-UTC Date for today's calendar date in Asia/Qatar (UTC+3, no DST). */
export function todayQatarUtc(): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Qatar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return new Date(`${y}-${m}-${d}T00:00:00.000Z`);
}

/** First day of the current Qatar month, at midnight UTC. */
export function firstOfThisQatarMonthUtc(): Date {
  const t = todayQatarUtc();
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
}

function lastDayOfMonth(d: Date): number {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

function clampReps(reps: string, add: number): string {
  // "10" -> "11", "8 / leg" -> "9 / leg", "8 / side" -> "9 / side"
  const m = reps.match(/^(\d+)(.*)$/);
  if (!m) return reps;
  const n = Math.max(1, parseInt(m[1], 10) + add);
  return `${n}${m[2]}`;
}

function clampSets(sets: string | null, add: number): string | null {
  if (!sets) return sets;
  const base = parseInt(sets, 10);
  if (Number.isNaN(base)) return sets;
  return String(Math.max(1, base + add));
}

function bumpHold(reps: string, addSec: number): string {
  // "40 s" -> "45 s"
  const m = reps.match(/^(\d+)\s*s$/i);
  if (!m) return reps;
  return `${parseInt(m[1], 10) + addSec} s`;
}

function secToClock(reps: string): string {
  // "40 s" -> "0:40", "45 s" -> "0:45", "60 s" -> "1:00"
  const m = reps.match(/^(\d+)\s*s$/i);
  if (!m) return reps;
  const s = parseInt(m[1], 10);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export type PlanMove = {
  name: string;
  order: number;
  prescription: Prisma.InputJsonValue;
  /** What a client "did" — only persisted for past (completed) days. */
  log?: { load?: string; reps?: string; time?: string };
};

export type PlanDay = {
  globalIndex: number;
  date: Date;
  weekNumber: number; // 1-based
  weekdayName: string;
  focus: string | null;
  intensity: string | null;
  notes: string | null;
  isRest: boolean;
  block: { label: string | null; format: string | null; restSec: number | null } | null;
  movements: PlanMove[];
  intensityFeedback: number | null; // 1-5, used when the day is completed
};

export type MonthPlan = {
  startDate: Date;
  endDate: Date;
  weeks: { weekNumber: number; startDate: Date; endDate: Date }[];
  days: PlanDay[];
};

/**
 * Build the whole-month plan starting at `startDate` (a @db.Date midnight-UTC).
 * Fills every date from startDate through the last day of that month.
 */
export function buildMonthPlan(startDate: Date): MonthPlan {
  const startDay = startDate.getUTCDate();
  const totalDays = lastDayOfMonth(startDate) - startDay + 1;

  const days: PlanDay[] = [];
  const weekSet = new Map<number, { start: Date; end: Date }>();

  for (let i = 0; i < totalDays; i++) {
    const date = addDaysUtc(startDate, i);
    const weekNumber = Math.floor(i / 7) + 1;
    const tpl = CYCLE[i % 7];
    const weekdayName = WEEKDAY[date.getUTCDay()];

    // Track week start/end for ProgramWeek rows.
    const w = weekSet.get(weekNumber);
    if (!w) weekSet.set(weekNumber, { start: date, end: date });
    else w.end = date;

    if (tpl.isRest) {
      days.push({
        globalIndex: i,
        date,
        weekNumber,
        weekdayName,
        focus: tpl.focus,
        intensity: tpl.intensity,
        notes: tpl.note,
        isRest: true,
        block: null,
        movements: [],
        intensityFeedback: null,
      });
      continue;
    }

    const wIdx = Math.min(weekNumber - 1, 4);
    const theme = WEEK_THEME[wIdx];
    const rounds = COND_ROUNDS[wIdx];

    const movements: PlanMove[] = tpl.movements.map((m, order) => {
      // Prescription (what's programmed) — progresses each week.
      let reps = m.reps;
      let sets = m.sets;
      if (m.kind === "time") {
        reps = bumpHold(m.reps, HOLD_ADD[wIdx]);
      } else {
        reps = clampReps(m.reps, REP_ADD[wIdx]);
        sets = clampSets(m.sets, SET_ADD[wIdx]);
      }

      const prescription: Record<string, unknown> = {
        reps,
        youtubeUrl: `https://www.youtube.com/watch?v=${m.videoId}`,
      };
      if (sets) prescription.sets = sets;
      if (m.rest) prescription.rest = m.rest;
      if (m.kind === "load" && m.baseLoadKg) {
        const target = m.baseLoadKg + wIdx * LOAD_STEP_KG;
        prescription.load = `~${target} kg`;
      }

      // Logged "actuals" — what the client did (only used on past days).
      let log: PlanMove["log"];
      if (m.kind === "load" && m.baseLoadKg) {
        const used = m.baseLoadKg + wIdx * LOAD_STEP_KG;
        log = { load: `${used} kg`, reps: String(reps).replace(/\D.*$/, "") || reps };
      } else if (m.kind === "time") {
        log = { time: secToClock(reps) };
      } else {
        log = { reps };
      }

      return { name: m.name, order, prescription: prescription as Prisma.InputJsonValue, log };
    });

    // Conditioning format string reflects the week's round count.
    const blockFormat = tpl.blockFormat
      ? tpl.blockFormat.replace(/^\d+ rounds/, `${rounds} rounds`)
      : null;

    days.push({
      globalIndex: i,
      date,
      weekNumber,
      weekdayName,
      focus: tpl.focus ? `${tpl.focus} · Week ${weekNumber} (${theme})` : tpl.focus,
      intensity: tpl.intensity,
      notes: tpl.note,
      isRest: false,
      block: { label: tpl.blockLabel, format: blockFormat, restSec: tpl.blockRestSec },
      movements,
      intensityFeedback: tpl.intensity === "Hard" ? 4 : 3,
    });
  }

  const weeks = Array.from(weekSet.entries())
    .map(([weekNumber, { start, end }]) => ({ weekNumber, startDate: start, endDate: end }))
    .sort((a, b) => a.weekNumber - b.weekNumber);

  return {
    startDate,
    endDate: days[days.length - 1].date,
    weeks,
    days,
  };
}

export type WriteResult = {
  programId: string;
  totalDays: number;
  trainingDays: number;
  restDays: number;
  completedDays: number;
  weeks: number;
};

/**
 * Delete any existing demo program (by key) and write the full month in one
 * transaction. Past training days (date < `today`) are written as completed
 * SessionLogs with logged results. Caller owns the transaction.
 */
export async function writeDemoMonthProgram(
  tx: Tx,
  athleteId: string,
  opts: { startDate: Date; today: Date },
): Promise<WriteResult> {
  const plan = buildMonthPlan(opts.startDate);

  // 1) Idempotent replace — drop the old program (cascades sessions/logs).
  const existing = await tx.program.findUnique({
    where: { programKey: DEMO_PROGRAM_KEY },
    select: { id: true },
  });
  if (existing) await tx.program.delete({ where: { id: existing.id } });

  // 2) Program.
  const program = await tx.program.create({
    data: {
      programKey: DEMO_PROGRAM_KEY,
      athleteId,
      title: DEMO_PROGRAM_TITLE,
      goal: DEMO_PROGRAM_GOAL,
      startDate: plan.startDate,
      endDate: plan.endDate,
      durationWeeks: plan.weeks.length,
    },
  });

  // 3) Weeks.
  const createdWeeks = await tx.programWeek.createManyAndReturn({
    data: plan.weeks.map((w) => ({
      programId: program.id,
      weekNumber: w.weekNumber,
      weekLabel: `Week ${w.weekNumber}`,
      startDate: w.startDate,
      endDate: w.endDate,
    })),
    select: { id: true, weekNumber: true },
  });
  const weekIdByNumber = new Map(createdWeeks.map((w) => [w.weekNumber, w.id] as const));

  // 4) Sessions (every day).
  const createdSessions = await tx.programSession.createManyAndReturn({
    data: plan.days.map((d) => ({
      programWeekId: weekIdByNumber.get(d.weekNumber)!,
      date: d.date,
      day: d.weekdayName,
      focus: d.focus,
      intensity: d.intensity,
      notes: d.notes,
    })),
    select: { id: true, date: true },
  });
  const sessionIdByIndex = new Map<number, string>();
  for (const s of createdSessions) {
    const idx = Math.round((s.date.getTime() - plan.startDate.getTime()) / 86_400_000);
    sessionIdByIndex.set(idx, s.id);
  }

  // 5) Blocks (training days only).
  const trainingDays = plan.days.filter((d) => !d.isRest && d.movements.length > 0);
  const createdBlocks = await tx.programBlock.createManyAndReturn({
    data: trainingDays.map((d) => ({
      programSessionId: sessionIdByIndex.get(d.globalIndex)!,
      blockCode: "A",
      label: d.block?.label ?? null,
      format: d.block?.format ?? null,
      restSec: d.block?.restSec ?? null,
      order: 0,
    })),
    select: { id: true, programSessionId: true },
  });
  const blockBySessionId = new Map(createdBlocks.map((b) => [b.programSessionId, b.id] as const));

  // 6) Movements. Map each created row back by (blockId, order) so logging is robust.
  const movementData: Prisma.ProgramMovementCreateManyInput[] = [];
  for (const d of trainingDays) {
    const blockId = blockBySessionId.get(sessionIdByIndex.get(d.globalIndex)!);
    if (!blockId) continue;
    for (const m of d.movements) {
      movementData.push({
        programBlockId: blockId,
        customName: m.name,
        prescription: m.prescription,
        order: m.order,
        isTest: false,
      });
    }
  }
  const createdMovements = await tx.programMovement.createManyAndReturn({
    data: movementData,
    select: { id: true, programBlockId: true, order: true },
  });
  const movementIdByBlockOrder = new Map(
    createdMovements.map((m) => [`${m.programBlockId}:${m.order}`, m.id] as const),
  );

  // 7) Complete past training days with logged results.
  const todayMs = opts.today.getTime();
  const logRows: Prisma.SessionLogCreateManyInput[] = [];
  let completedDays = 0;
  for (const d of trainingDays) {
    if (d.date.getTime() >= todayMs) continue; // only past days are "done"
    const sessionId = sessionIdByIndex.get(d.globalIndex)!;
    const blockId = blockBySessionId.get(sessionId);
    if (!blockId) continue;
    const actuals: Record<string, { load?: string; reps?: string; time?: string }> = {};
    for (const m of d.movements) {
      if (!m.log) continue;
      const mid = movementIdByBlockOrder.get(`${blockId}:${m.order}`);
      if (!mid) continue;
      actuals[mid] = m.log;
    }
    // completedAt = that evening in Qatar (17:00 UTC == 20:00 local).
    const completedAt = new Date(d.date.getTime() + 17 * 3_600_000);
    logRows.push({
      programSessionId: sessionId,
      athleteId,
      completedAt,
      actuals: actuals as Prisma.InputJsonValue,
      intensityFeedback: d.intensityFeedback ?? undefined,
    });
    completedDays++;
  }
  if (logRows.length > 0) {
    await tx.sessionLog.createMany({ data: logRows });
  }

  // 8) Point the athlete at the new program.
  await tx.athlete.update({
    where: { id: athleteId },
    data: { activeProgramId: program.id },
  });

  return {
    programId: program.id,
    totalDays: plan.days.length,
    trainingDays: trainingDays.length,
    restDays: plan.days.length - trainingDays.length,
    completedDays,
    weeks: plan.weeks.length,
  };
}
