/**
 * Idempotent seed for the Nature Diet partnership demo client.
 *
 * Usage:
 *   npx tsx scripts/seed_nature_diet_demo.ts <email> <password|-> [startDate YYYY-MM-DD]
 *
 * Example:
 *   npx tsx scripts/seed_nature_diet_demo.ts demo@agonperformance.com my-secret 2026-12-01
 *
 * Password is read from argv — never commit it. Pass '-' to KEEP the existing
 * password (re-seed the program without changing the login).
 *
 * What it does:
 *   1. Upsert a CLIENT User (role, timezone Asia/Qatar, EN preferred).
 *   2. Upsert an Athlete "Nature Diet Demo" under Jorge's CoachProfile + link.
 *   3. Rebuild the demo program as a FULL, PROGRESSED MONTH starting at
 *      startDate (defaults to the 1st of the current Qatar month), via the
 *      shared writer in lib/demo-month-plan.ts. Past training days are
 *      completed with logged weights so the calendar shows ✓ and Evolution
 *      shows PRs. The in-app admin page (/[lang]/admin/demo) runs the exact
 *      same writer, so the two can never drift.
 *   4. Point Athlete.activeProgramId at the new program.
 *
 * Respects STANDARDS.md: one prisma.$transaction with { timeout, maxWait };
 * the writer uses createManyAndReturn / createMany, no per-row await loops.
 */

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import {
  writeDemoMonthProgram,
  firstOfThisQatarMonthUtc,
  todayQatarUtc,
} from "../lib/demo-month-plan";

const prisma = new PrismaClient();

const COACH_EMAIL = "jorge.ollero.corvo@gmail.com";
const ATHLETE_KEY = "nature_diet_demo";

function parseStartDate(arg: string | undefined): Date {
  if (!arg) return firstOfThisQatarMonthUtc();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(arg)) {
    throw new Error(`Invalid startDate "${arg}". Expected YYYY-MM-DD.`);
  }
  return new Date(`${arg}T00:00:00.000Z`);
}

async function main() {
  const [, , email, password, startDateArg] = process.argv;
  if (!email) {
    console.error(
      "Usage: npx tsx scripts/seed_nature_diet_demo.ts <email> <password|-> [startDate YYYY-MM-DD]\n" +
        "  password   set the login password. Pass '-' to KEEP the existing password.",
    );
    process.exit(1);
  }

  const keepPassword = !password || password === "-";
  const startDate = parseStartDate(startDateArg);
  const today = todayQatarUtc();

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
  const passwordHash = keepPassword ? undefined : await bcrypt.hash(password, 10);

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

  await prisma.userRole.upsert({
    where: { userId_role: { userId: user.id, role: "CLIENT" } },
    create: { userId: user.id, role: "CLIENT" },
    update: {},
  });

  const result = await prisma.$transaction(
    async (tx) => {
      // 1) Ensure the Athlete row exists and is owned/linked correctly.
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

      // 2) Rebuild the full progressed month (shared with the admin action).
      const write = await writeDemoMonthProgram(tx, athlete.id, { startDate, today });

      return {
        userId: user.id,
        athleteId: athlete.id,
        clientNumber: athlete.clientNumber,
        ...write,
      };
    },
    { timeout: 30_000, maxWait: 5_000 },
  );

  console.log("✓ Nature Diet demo seeded (full month)");
  console.log("  email:          ", email);
  console.log("  startDate (UTC):", startDate.toISOString().slice(0, 10));
  console.log("  today (Qatar):  ", today.toISOString().slice(0, 10));
  console.log("  program id:     ", result.programId);
  console.log("  days:           ", `${result.totalDays} (${result.trainingDays} training / ${result.restDays} rest)`);
  console.log("  weeks:          ", result.weeks);
  console.log("  completed:      ", result.completedDays, "past training days logged");
  console.log("  login url:      ", "https://web-production-83d44.up.railway.app/en/login");
}

main()
  .catch((e) => {
    console.error("✗ Seed failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
