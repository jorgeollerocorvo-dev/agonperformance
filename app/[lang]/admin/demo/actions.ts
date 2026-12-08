"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";
import {
  writeDemoMonthProgram,
  firstOfThisQatarMonthUtc,
  todayQatarUtc,
  type WriteResult,
} from "@/lib/demo-month-plan";

const DEMO_ATHLETE_KEY = "nature_diet_demo";

async function assertJorge() {
  const session = await auth();
  if (!isJorge(session)) throw new Error("forbidden");
}

export type DemoMonthResult = WriteResult & { startDate: string; endDate: string };

/**
 * Rebuild the Nature Diet demo client's program as a full, progressed month
 * (current Qatar month). Fills every day — training + rest — with week-over-week
 * progression, and marks the already-past training days complete with logged
 * weights so the calendar shows ✓ and the Evolution page shows PRs.
 *
 * Idempotent: it replaces the demo program by its fixed key, so clicking it
 * again just rewrites the same month cleanly (safe to re-run).
 */
export async function seedDemoMonth(): Promise<DemoMonthResult> {
  await assertJorge();

  const athlete = await prisma.athlete.findUnique({
    where: { athleteKey: DEMO_ATHLETE_KEY },
    select: { id: true },
  });
  if (!athlete) {
    throw new Error(
      "Demo athlete not found. Run the demo seed first (scripts/seed_nature_diet_demo.ts).",
    );
  }

  const startDate = firstOfThisQatarMonthUtc();
  const today = todayQatarUtc();

  const result = await prisma.$transaction(
    (tx) => writeDemoMonthProgram(tx, athlete.id, { startDate, today }),
    { timeout: 30_000, maxWait: 5_000 },
  );

  // Last calendar day of the month we just filled.
  const endOfMonth = new Date(
    Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + 1, 0),
  );

  revalidatePath(`/`, "layout");
  return {
    ...result,
    startDate: startDate.toISOString().slice(0, 10),
    endDate: endOfMonth.toISOString().slice(0, 10),
  };
}
