/**
 * Idempotent seed for the Nature Diet partnership demo client.
 *
 * Usage:
 *   npx tsx scripts/seed_nature_diet_demo.ts <email> <password> [startDate YYYY-MM-DD]
 *
 * Example:
 *   npx tsx scripts/seed_nature_diet_demo.ts demo@agonperformance.com my-secret 2026-12-01
 *
 * Password is read from argv — never commit it. `.env.local` and other
 * secret locations are untouched by this script.
 *
 * What it does:
 *   1. Upsert a CLIENT User (role, timezone Asia/Qatar, EN preferred).
 *   2. Upsert an Athlete "Nature Diet Demo" under Jorge's CoachProfile.
 *   3. Link them (Athlete.userId + active AthleteLink) the same way the
 *      coach's "Create login" flow does.
 *   4. DELETE + recreate the program with programKey
 *      "nature_diet_demo_home_week1" so re-running the script resets
 *      dates and loads cleanly.
 *   5. Create 7 ProgramSession rows (one per day from startDate), with
 *      one block "A" per training day, movements configured per the brief.
 *   6. Point Athlete.activeProgramId at the new program.
 *
 * Respects STANDARDS.md:
 *   - One prisma.$transaction with { timeout: 30_000, maxWait: 5_000 }.
 *   - createManyAndReturn + createMany for sessions, blocks, movements —
 *     no per-item await loops inside the tx.
 */

import { PrismaClient, Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const COACH_EMAIL = "jorge.ollero.corvo@gmail.com";
const ATHLETE_KEY = "nature_diet_demo";
const PROGRAM_KEY = "nature_diet_demo_home_week1";

const WARMUP_NOTE =
  "5-min warm-up first: jumping jacks, arm circles, bodyweight squats. " +
  "Pick a dumbbell weight that leaves 2–3 reps in reserve.";

type Movement = {
  name: string;
  sets: string | null;
  reps: string;
  rest: string | null;
  videoId: string;
};

type Day = {
  dayName: string; // full weekday name
  focus: string | null;
  intensity: "Light" | "Moderate" | "Hard" | null;
  isRest: boolean;
  note: string | null;
  blockLabel: string | null;
  blockFormat: string | null;
  blockRestSec: number | null;
  movements: Movement[];
};

const DAYS: Day[] = [
  {
    dayName: "Monday",
    focus: "Full body strength",
    intensity: "Hard",
    isRest: false,
    note: WARMUP_NOTE,
    blockLabel: "Full body strength",
    blockFormat: null,
    blockRestSec: null,
    movements: [
      { name: "Dumbbell Goblet Squat",      sets: "4", reps: "10",   rest: "75s", videoId: "zsN2WvklwDk" },
      { name: "Dumbbell Floor Press",       sets: "4", reps: "10",   rest: "75s", videoId: "T0Y3OBF1bNI" },
      { name: "Dumbbell Bent-Over Row",     sets: "4", reps: "10",   rest: "75s", videoId: "DJfQN6xJL28" },
      { name: "Dumbbell Romanian Deadlift", sets: "3", reps: "10",   rest: "60s", videoId: "3USggQXRw_U" },
      { name: "Plank",                      sets: "3", reps: "30–40 s", rest: "45s", videoId: "mwlp75MS6Rg" },
    ],
  },
  {
    dayName: "Tuesday",
    focus: "Lower body + core",
    intensity: "Hard",
    isRest: false,
    note: WARMUP_NOTE,
    blockLabel: "Lower body + core",
    blockFormat: null,
    blockRestSec: null,
    movements: [
      { name: "Dumbbell Reverse Lunge",                     sets: "3", reps: "8 / leg",  rest: "60s", videoId: "GcYirgCLhnI" },
      { name: "Bulgarian Split Squat (back foot on a chair)", sets: "3", reps: "8 / leg", rest: "60s", videoId: "zFbhMqkvg6o" },
      { name: "Glute Bridge",                                sets: "3", reps: "15",       rest: "45s", videoId: "MD_-0I7LIiQ" },
      { name: "Dead Bug",                                    sets: "3", reps: "8 / side", rest: "45s", videoId: "bxn9FBrt4-A" },
    ],
  },
  {
    dayName: "Wednesday",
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
    dayName: "Thursday",
    focus: "Upper body",
    intensity: "Hard",
    isRest: false,
    note: WARMUP_NOTE,
    blockLabel: "Upper body",
    blockFormat: null,
    blockRestSec: null,
    movements: [
      { name: "Push-Up",                        sets: "4", reps: "8–12", rest: "60s", videoId: "WDIpL0pjun0" },
      { name: "Standing Dumbbell Shoulder Press", sets: "3", reps: "10",   rest: "60s", videoId: "0FuzhFsGgSI" },
      { name: "Dumbbell Bent-Over Row",          sets: "3", reps: "12",   rest: "60s", videoId: "DJfQN6xJL28" },
      { name: "Dumbbell Lateral Raise",          sets: "3", reps: "12",   rest: "45s", videoId: "XPPfnSEATJA" },
      { name: "Dumbbell Biceps Curl",            sets: "3", reps: "12",   rest: "45s", videoId: "d_TfENBv38s" },
    ],
  },
  {
    dayName: "Friday",
    focus: "Conditioning circuit",
    intensity: "Hard",
    isRest: false,
    note: WARMUP_NOTE,
    blockLabel: "Conditioning circuit",
    blockFormat: "4 rounds · 40s work / 20s rest · 90s between rounds",
    blockRestSec: 90,
    movements: [
      { name: "Dumbbell Thruster",             sets: null, reps: "40 s", rest: null, videoId: "tJP-fwf5ASA" },
      { name: "Mountain Climbers",             sets: null, reps: "40 s", rest: null, videoId: "hq_0YlyfqGM" },
      { name: "Dumbbell Goblet Squat",         sets: null, reps: "40 s", rest: null, videoId: "zsN2WvklwDk" },
      { name: "Burpee (step back if needed)",  sets: null, reps: "40 s", rest: null, videoId: "wGvBfVeCNko" },
      { name: "Plank",                         sets: null, reps: "40 s", rest: null, videoId: "mwlp75MS6Rg" },
    ],
  },
  {
    dayName: "Saturday",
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
    dayName: "Sunday",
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

function todayInQatarIso(): string {
  // Asia/Qatar is UTC+3 year-round (no DST). Use the locale with the Gregorian
  // calendar explicitly to get YYYY-MM-DD in Qatar time.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Qatar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "";
  const m = parts.find((p) => p.type === "month")?.value ?? "";
  const d = parts.find((p) => p.type === "day")?.value ?? "";
  return `${y}-${m}-${d}`;
}

function parseDateArg(arg: string | undefined): Date {
  if (!arg) return new Date(`${todayInQatarIso()}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(arg)) {
    throw new Error(`Invalid startDate "${arg}". Expected YYYY-MM-DD.`);
  }
  return new Date(`${arg}T00:00:00.000Z`);
}

function addDaysUtc(base: Date, days: number): Date {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

async function main() {
  const [, , email, password, startDateArg] = process.argv;
  if (!email) {
    console.error(
      "Usage: npx tsx scripts/seed_nature_diet_demo.ts <email> <password|-> [startDate YYYY-MM-DD]\n" +
        "  password   set the login password. Pass '-' to KEEP the existing password\n" +
        "             (re-seed the program/content without changing the login).",
    );
    process.exit(1);
  }

  // Password handling (Standard #1: never silently clobber a saved login).
  // - a real value  -> set/replace the password
  // - "-" or omitted -> keep the existing password; required for a brand-new user
  const keepPassword = !password || password === "-";
  const startDate = parseDateArg(startDateArg);
  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true },
  });
  if (keepPassword && (!existingUser || !existingUser.passwordHash)) {
    console.error(
      `User ${email} has no saved password yet — pass an explicit password to create the login ` +
        `(use '-' only to preserve an existing one).`,
    );
    process.exit(1);
  }
  // undefined => leave passwordHash untouched in the upsert update branch
  const passwordHash = keepPassword ? undefined : await bcrypt.hash(password, 10);

  // Resolve Jorge's coach profile first — the script is useless if the
  // target coach isn't there.
  const coach = await prisma.user.findUnique({
    where: { email: COACH_EMAIL },
    include: { coachProfile: { select: { id: true } } },
  });
  if (!coach?.coachProfile) {
    throw new Error(
      `Coach user ${COACH_EMAIL} has no CoachProfile row. Create it before running this seed.`,
    );
  }
  const coachProfileId = coach.coachProfile.id;

  // Upsert the User outside the big transaction so we don't hold the row
  // open while we rebuild the program — writes are independent.
  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      passwordHash,
      fullName: "Nature Diet Demo",
      displayName: "Demo",
      preferredLanguage: "EN",
      timezone: "Asia/Qatar",
      roles: { create: [{ role: "CLIENT" }] },
    },
    update: {
      passwordHash,
      fullName: "Nature Diet Demo",
      displayName: "Demo",
      preferredLanguage: "EN",
      timezone: "Asia/Qatar",
    },
  });

  // Ensure the CLIENT role exists even on re-run against a legacy user row.
  await prisma.userRole.upsert({
    where: { userId_role: { userId: user.id, role: "CLIENT" } },
    create: { userId: user.id, role: "CLIENT" },
    update: {},
  });

  // Build / rebuild the whole demo in a single transaction so a half-run
  // never leaves the athlete pointing at a program whose rows don't match.
  const result = await prisma.$transaction(
    async (tx) => {
      // 1) Ensure the Athlete row exists.
      let athlete = await tx.athlete.findUnique({ where: { athleteKey: ATHLETE_KEY } });
      if (!athlete) {
        const maxRow = await tx.athlete.findFirst({
          where: { coachProfileId, clientNumber: { not: null } },
          orderBy: { clientNumber: "desc" },
          select: { clientNumber: true },
        });
        const nextNumber = (maxRow?.clientNumber ?? 0) + 1;
        athlete = await tx.athlete.create({
          data: {
            athleteKey: ATHLETE_KEY,
            coachProfileId,
            clientNumber: nextNumber,
            userId: user.id,
            fullName: "Nature Diet Demo",
            displayName: "Demo",
            email,
          },
        });
      } else {
        // Make sure the ownership + link are current — a re-run can
        // happen after the coach profile moved or the User id changed.
        athlete = await tx.athlete.update({
          where: { id: athlete.id },
          data: {
            userId: user.id,
            coachProfileId,
            fullName: "Nature Diet Demo",
            displayName: "Demo",
            email,
          },
        });
      }

      await tx.athleteLink.upsert({
        where: { userId_athleteId: { userId: user.id, athleteId: athlete.id } },
        create: { userId: user.id, athleteId: athlete.id, active: true },
        update: { active: true },
      });

      // 2) Delete the old demo program if any (idempotent rebuild).
      const existingProgram = await tx.program.findUnique({
        where: { programKey: PROGRAM_KEY },
        select: { id: true },
      });
      if (existingProgram) {
        await tx.program.delete({ where: { id: existingProgram.id } });
      }

      // 3) Create the new program.
      const program = await tx.program.create({
        data: {
          programKey: PROGRAM_KEY,
          athleteId: athlete.id,
          title: "Home Training — Week 1",
          startDate,
          endDate: addDaysUtc(startDate, 6),
          durationWeeks: 1,
        },
      });

      const week = await tx.programWeek.create({
        data: {
          programId: program.id,
          weekNumber: 1,
          weekLabel: "Week 1",
          startDate,
          endDate: addDaysUtc(startDate, 6),
        },
      });

      // 4) Batch-create the 7 sessions with createManyAndReturn so we get
      // the ids back for the block + movement inserts.
      const createdSessions = await tx.programSession.createManyAndReturn({
        data: DAYS.map((d, i) => ({
          programWeekId: week.id,
          date: addDaysUtc(startDate, i),
          day: d.dayName,
          focus: d.focus,
          intensity: d.intensity,
          notes: d.note,
        })),
        select: { id: true, date: true },
      });

      // Sessions come back in the order we sent them, but map by day index
      // explicitly to stay robust against any future ORDER BY change.
      const sessionIdByIndex = new Map<number, string>();
      const sessionDateById = new Map<string, Date>();
      for (const s of createdSessions) {
        const idx = Math.round(
          (s.date.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000),
        );
        sessionIdByIndex.set(idx, s.id);
        sessionDateById.set(s.id, s.date);
      }

      // 5) Build block rows for training days.
      type BlockPlan = { sessionId: string; dayIndex: number };
      const blockPlans: BlockPlan[] = [];
      for (let i = 0; i < DAYS.length; i++) {
        const d = DAYS[i];
        if (d.isRest || d.movements.length === 0) continue;
        const sessionId = sessionIdByIndex.get(i);
        if (!sessionId) continue;
        blockPlans.push({ sessionId, dayIndex: i });
      }

      if (blockPlans.length > 0) {
        const createdBlocks = await tx.programBlock.createManyAndReturn({
          data: blockPlans.map((p) => {
            const d = DAYS[p.dayIndex];
            return {
              programSessionId: p.sessionId,
              blockCode: "A",
              label: d.blockLabel,
              format: d.blockFormat,
              restSec: d.blockRestSec,
              notes: null,
              order: 0,
            };
          }),
          select: { id: true, programSessionId: true },
        });

        // 6) Build movement rows. Match each back to its day via the
        // session id so a future re-order of blockPlans doesn't desync.
        const blockBySessionId = new Map(
          createdBlocks.map((b) => [b.programSessionId, b.id] as const),
        );
        const movementRows: Prisma.ProgramMovementCreateManyInput[] = [];
        for (const p of blockPlans) {
          const d = DAYS[p.dayIndex];
          const blockId = blockBySessionId.get(p.sessionId);
          if (!blockId) continue;
          d.movements.forEach((m, mi) => {
            movementRows.push({
              programBlockId: blockId,
              customName: m.name,
              prescription: {
                sets: m.sets ?? undefined,
                reps: m.reps,
                rest: m.rest ?? undefined,
                youtubeUrl: `https://www.youtube.com/watch?v=${m.videoId}`,
              } as Prisma.InputJsonValue,
              order: mi,
              isTest: false,
            });
          });
        }

        if (movementRows.length > 0) {
          await tx.programMovement.createMany({ data: movementRows });
        }
      }

      // 7) Point the athlete at the new program.
      await tx.athlete.update({
        where: { id: athlete.id },
        data: { activeProgramId: program.id },
      });

      return {
        userId: user.id,
        athleteId: athlete.id,
        clientNumber: athlete.clientNumber,
        programId: program.id,
      };
    },
    { timeout: 30_000, maxWait: 5_000 },
  );

  console.log("✓ Nature Diet demo seeded");
  console.log("  email:          ", email);
  console.log("  startDate (UTC):", startDate.toISOString().slice(0, 10));
  console.log("  startDate Qatar:", todayInQatarIso(), "(today)");
  console.log("  user id:        ", result.userId);
  console.log("  athlete id:     ", result.athleteId);
  console.log("  client number:  ", result.clientNumber);
  console.log("  program id:     ", result.programId);
  console.log("  login url:      ", "https://web-production-83d44.up.railway.app/en/login");
}

main()
  .catch((e) => {
    console.error("✗ Seed failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
