"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { generateProgressionWeek, type PriorWeek } from "@/lib/ai-progression-week";
import { movementYoutubeSearchUrl } from "@/lib/ai-parse-program";
import { aiProgramGenEnabled } from "@/lib/features";
import { resolveLibraryMovements, listLibraryMovementNames } from "@/lib/movement-resolver";
import { canonicalMovementName } from "@/lib/movement-normalize";
import { isYoutubeSearch } from "@/lib/youtube";
import { getCoachContext, programScope, athleteScope } from "@/lib/coach-access";

/**
 * Bust cached HTML for every surface that shows this program — both the coach
 * builder AND every athlete view — across every locale prefix. Coach changes
 * must land instantly on the athlete's Today / Calendar / History / Session
 * pages regardless of which language they're on.
 */
function revalidateProgramSurfaces(programId: string) {
  const LANGS = ["en", "es", "ar"] as const;
  for (const lang of LANGS) {
    // Coach builder view
    revalidatePath(`/${lang}/coach/programs/${programId}`, "layout");
    revalidatePath(`/${lang}/coach/programs/${programId}`, "page");
    // Athlete views — every path an athlete might have open
    revalidatePath(`/${lang}/athlete`, "layout");
    revalidatePath(`/${lang}/athlete`, "page");
    revalidatePath(`/${lang}/athlete/calendar`, "page");
    revalidatePath(`/${lang}/athlete/history`, "page");
    // Session detail — dynamic segment; layout revalidation covers all IDs.
    revalidatePath(`/${lang}/athlete/session/[id]`, "page");
  }
  // Root layout as a belt-and-suspenders sweep for anything we missed.
  revalidatePath(`/`, "layout");
}

async function assertOwnsProgram(programId: string) {
  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  // Jorge (admin) may act on any coach's program; others only on their own.
  const ctx = await getCoachContext(session);
  if (!ctx.coachProfile) throw new Error("no coach profile");
  const program = await prisma.program.findFirst({
    where: { id: programId, ...programScope(ctx) },
  });
  if (!program) throw new Error("forbidden");
  return { program, coach: ctx.coachProfile, ctx };
}

// ────────────────────────────────────────────────────────────
// Save an entire program from the editor's state blob
// ────────────────────────────────────────────────────────────

export type EditorProgram = {
  id: string;
  title: string;
  goal: string | null;
  startDate: string;
  endDate: string | null;
  durationWeeks: number | null;
  weeks: EditorWeek[];
};

export type EditorWeek = {
  id: string | null;
  weekNumber: number;
  weekLabel: string | null;
  days: EditorDay[];
};

export type EditorDay = {
  id: string | null; // ProgramSession id if exists
  date: string;      // YYYY-MM-DD
  day: string | null;
  focus: string | null;
  intensity: string | null;
  notes: string | null;
  blocks: EditorBlock[];
  /** Set when this session is co-joint with another athlete. Server-managed; the editor never mutates it. */
  coJointKey?: string | null;
  /** Display-only: the partner athlete's name, if linked. */
  coJointWithName?: string | null;
};

export type EditorBlock = {
  id: string | null;
  blockCode: string;
  label: string | null;
  format: string | null;
  restSec: number | null;
  notes: string | null;
  movements: EditorMovement[];
};

export type EditorMovement = {
  id: string | null;
  name: string;
  sets: string | null;
  reps: string | null;
  load: string | null;
  rest: string | null;
  notes: string | null;
  youtubeUrl: string | null;
  isTest: boolean;
  movementId: string | null;  // Reference to Movement library
};

export async function saveProgram(input: EditorProgram) {
  const { program } = await assertOwnsProgram(input.id);

  // Collect all unique movement IDs and names referenced in the program
  const movementIds = new Set<string>();
  const movementNames = new Set<string>();

  for (const wk of input.weeks) {
    for (const day of wk.days) {
      for (const block of day.blocks) {
        for (const movement of block.movements) {
          if (movement.movementId) {
            movementIds.add(movement.movementId);
          }
          if (movement.name) {
            // Canonical key so "Back Squat", "back  squat" and "back-squat"
            // all resolve to the same library row (and video) at save time.
            movementNames.add(canonicalMovementName(movement.name));
          }
        }
      }
    }
  }

  // Fetch all movements from library - both by ID and by name
  const movementMap = new Map<string, any>();

  // First fetch by IDs
  if (movementIds.size > 0) {
    const movements = await prisma.movement.findMany({
      where: { id: { in: Array.from(movementIds) } },
      select: { id: true, videoUrl: true, nameEn: true },
    });
    movements.forEach(m => movementMap.set(m.id, m));
  }

  // Also fetch by name. Prisma's `in` does NOT honor `mode: insensitive`, so
  // this used to silently miss every library row that wasn't stored lowercase.
  // resolveLibraryMovements uses OR + equals + insensitive correctly.
  if (movementNames.size > 0) {
    const byName = await resolveLibraryMovements(movementNames);
    byName.forEach((m, key) => {
      movementMap.set(key, { id: m.id, videoUrl: m.videoUrl, nameEn: m.nameEn });
    });
  }

  // NOTE: we deliberately do NOT hit YouTube from the save path. It was
  // adding up to 5 × 8s = 40s of serial network latency before the tx even
  // started, which hung the save and timed out the HTTP response. Unresolved
  // names fall through with movementId=null + customName + a search-URL
  // fallback. The athlete-side page resolver (ensureMovementVideoUrls)
  // already handles YouTube bootstrap lazily — on first view — with its own
  // 5-cap and 7-day negative cache, so renames still get a real video; just
  // not inside the save round-trip.
  //
  // Kick off a fire-and-forget sweep AFTER the response is sent, so a few
  // common renames get videos warmed before anyone opens the page. Promise
  // intentionally not awaited.
  const unresolvedNames = Array.from(movementNames).filter((n) => !movementMap.has(n));
  if (unresolvedNames.length > 0) {
    const programIdForBackfill = program.id;
    void (async () => {
      try {
        const { resolveOrCreateMovementByName } = await import("@/lib/youtube-search");
        const results = await Promise.allSettled(
          unresolvedNames.slice(0, 3).map(async (name) => {
            const r = await resolveOrCreateMovementByName(name);
            return r ? { name, id: r.id, videoUrl: r.videoUrl } : null;
          }),
        );
        // Back-fill the ProgramMovement rows we just wrote so the coach
        // sees the real video on refresh without having to re-save. We
        // scope strictly to THIS program's movements and match by
        // customName (case-insensitive, trimmed).
        for (const r of results) {
          if (r.status !== "fulfilled" || !r.value) continue;
          const { name, id: libId, videoUrl } = r.value;
          await prisma.programMovement
            .updateMany({
              where: {
                movementId: null,
                customName: { equals: name, mode: "insensitive" },
                programBlock: { programSession: { programWeek: { programId: programIdForBackfill } } },
              },
              data: { movementId: libId },
            })
            .catch(() => {});
          // Also stamp the resolved real URL into each prescription so
          // the thumbnail renders immediately (the join fallback covers
          // the FK case too, but updating the prescription means the
          // coach's own program builder picks it up at next load).
          if (videoUrl) {
            const rows = await prisma.programMovement.findMany({
              where: {
                movementId: libId,
                programBlock: { programSession: { programWeek: { programId: programIdForBackfill } } },
              },
              select: { id: true, prescription: true },
            });
            for (const row of rows) {
              const p = (row.prescription ?? {}) as Record<string, unknown>;
              const current = typeof p.youtubeUrl === "string" ? p.youtubeUrl : null;
              // Only overwrite auto-generated search URLs — never clobber a
              // real URL the coach pinned manually.
              if (!current || /youtube\.com\/results\?/.test(current)) {
                await prisma.programMovement.update({
                  where: { id: row.id },
                  data: { prescription: { ...p, youtubeUrl: videoUrl } },
                }).catch(() => {});
              }
            }
          }
        }
      } catch {
        /* fire-and-forget */
      }
    })();
  }

  // Bump the Prisma transaction timeout — the default 5s is too tight now that
  // we hit Neon (us-east-2) from Railway. A 12-week program with ~1400
  // ProgramMovement rows makes ~60 round trips; each ~50ms of latency adds up
  // to well over the default budget. maxWait guards against pool exhaustion.
  await prisma.$transaction(async (tx) => {
    // CRITICAL: Save all existing SessionLog data before deleting sessions
    // This preserves athlete feedback (intensityFeedback, intensityReview) across program edits
    const existingSessions = await tx.programSession.findMany({
      where: { programWeek: { programId: program.id } },
      include: { sessionLog: true },
    });

    // Create a map of programSessionId -> sessionLog for restoration
    const sessionLogMap = new Map();
    for (const session of existingSessions) {
      if (session.sessionLog) {
        sessionLogMap.set(session.id, session.sessionLog);
      }
    }

    await tx.program.update({
      where: { id: program.id },
      data: {
        title: input.title,
        goal: input.goal,
        startDate: new Date(input.startDate),
        endDate: input.endDate ? new Date(input.endDate) : null,
        durationWeeks: input.durationWeeks ?? input.weeks.length,
      },
    });

    // Destroy and rebuild the week tree (simpler than diffing).
    await tx.programWeek.deleteMany({ where: { programId: program.id } });

    // Previous implementation ran one Prisma round-trip per week + per
    // session + per block (~400+ for a 12-week program). On Neon's us-east-2
    // latency that's 20-30s per save and the main cause of the "hang on
    // save" bug. We now batch each level into a single createManyAndReturn
    // and wire the resulting ids back via maps — same shape, 5 round-trips
    // total regardless of program size.

    // Step 1: all weeks in one shot.
    const createdWeeks = await tx.programWeek.createManyAndReturn({
      data: input.weeks.map((wk) => ({
        programId: program.id,
        weekNumber: wk.weekNumber,
        weekLabel: wk.weekLabel,
      })),
      select: { id: true, weekNumber: true },
    });
    const weekIdByNumber = new Map(createdWeeks.map((w) => [w.weekNumber, w.id]));

    // Step 2: collect every non-empty day across every week, each tagged
    // with its parent weekId. We also carry over coJointKey from the matching
    // old-session (same date) so the two-athletes link survives rebuilds.
    const oldSessionByDate = new Map(
      existingSessions.map((s) => [s.date.toISOString().slice(0, 10), s] as const),
    );
    type DayPlan = {
      weekId: string;
      day: typeof input.weeks[number]["days"][number];
      oldSession: typeof existingSessions[number] | undefined;
    };
    const dayPlans: DayPlan[] = [];
    for (const wk of input.weeks) {
      const weekId = weekIdByNumber.get(wk.weekNumber);
      if (!weekId) continue;
      for (const day of wk.days) {
        if (day.blocks.length === 0 && !day.focus && !day.notes) continue;
        const dateStr = new Date(day.date).toISOString().slice(0, 10);
        dayPlans.push({ weekId, day, oldSession: oldSessionByDate.get(dateStr) });
      }
    }

    // Step 2b: create all sessions in one shot.
    const createdSessions = dayPlans.length
      ? await tx.programSession.createManyAndReturn({
          data: dayPlans.map((p) => ({
            programWeekId: p.weekId,
            date: new Date(p.day.date),
            day: p.day.day,
            focus: p.day.focus,
            intensity: p.day.intensity,
            notes: p.day.notes,
            coJointKey: p.oldSession?.coJointKey ?? null,
          })),
          select: { id: true, date: true, programWeekId: true },
        })
      : [];
    // Index new sessions by (weekId, YYYY-MM-DD) so we can map back to each
    // plan — two plans never share both since sessions are unique by date.
    const newSessionIdByKey = new Map<string, string>(
      createdSessions.map((s) => [`${s.programWeekId}:${s.date.toISOString().slice(0, 10)}`, s.id]),
    );

    // Step 3: restore sessionLogs for the days whose old session had one.
    const sessionLogRows = dayPlans.flatMap((p) => {
      if (!p.oldSession?.sessionLog) return [];
      const key = `${p.weekId}:${new Date(p.day.date).toISOString().slice(0, 10)}`;
      const newId = newSessionIdByKey.get(key);
      if (!newId) return [];
      const log = p.oldSession.sessionLog;
      return [{
        programSessionId: newId,
        athleteId: log.athleteId,
        intensityFeedback: log.intensityFeedback,
        intensityReview: log.intensityReview ?? undefined,
        completedAt: log.completedAt,
        rating: log.rating,
        notes: log.notes,
        actuals: (log.actuals ?? undefined) as object | undefined,
        mediaData: (log.mediaData ?? undefined) as object | undefined,
      }];
    });
    if (sessionLogRows.length) {
      await tx.sessionLog.createMany({ data: sessionLogRows });
    }

    // Step 4: collect every block across every day, tagged with its parent
    // sessionId. We stash the movement rows alongside so we can batch-insert
    // them in step 5 once block ids are back.
    type BlockPlan = {
      sessionId: string;
      block: typeof dayPlans[number]["day"]["blocks"][number];
      order: number;
    };
    const blockPlans: BlockPlan[] = [];
    for (const p of dayPlans) {
      const key = `${p.weekId}:${new Date(p.day.date).toISOString().slice(0, 10)}`;
      const sessionId = newSessionIdByKey.get(key);
      if (!sessionId) continue;
      p.day.blocks.forEach((b, bi) => blockPlans.push({ sessionId, block: b, order: bi }));
    }

    // We generate stable cuids client-side (via the Prisma schema's cuid
    // default) by having Prisma do it per-row inside createManyAndReturn's
    // RETURNING — so after this call we know each block's id and can map
    // movements to them without another round-trip.
    const createdBlocks = blockPlans.length
      ? await tx.programBlock.createManyAndReturn({
          data: blockPlans.map((p) => ({
            programSessionId: p.sessionId,
            blockCode: p.block.blockCode || String.fromCharCode(65 + p.order),
            label: p.block.label,
            format: p.block.format,
            restSec: p.block.restSec,
            notes: p.block.notes,
            order: p.order,
          })),
          select: { id: true },
        })
      : [];

    // Step 5: build all movement rows, mapped to their block id by position.
    const movementRows = blockPlans.flatMap((p, idx) => {
      const blockId = createdBlocks[idx]?.id;
      if (!blockId) return [];
      return p.block.movements.map((m, mi) => {
        const movementId = m.movementId || undefined;
        const nameKey = m.name ? canonicalMovementName(m.name) : undefined;

        const byId = movementId ? movementMap.get(movementId) : null;
        const byName = nameKey ? movementMap.get(nameKey) : null;

        // Detect a rename: the stored FK points to a library entry whose
        // name no longer matches what the coach has in the input. When
        // that's true we MUST NOT inherit anything from the old entry —
        // not the FK, not the library's videoUrl, not the coach's
        // prescription.youtubeUrl (which was the old name's video). The
        // whole movement starts fresh with the new name.
        const renamed =
          !!byId?.nameEn && !!nameKey && canonicalMovementName(byId.nameEn) !== nameKey;

        // Pick the library row to associate with: if renamed, ONLY accept
        // a brand-new library match on the new name. If not renamed,
        // either the by-id row (keep stable FK) or an upgrade when the
        // library now has a better-matching row for the current name.
        const libraryMovement = renamed
          ? (byName ?? null)
          : (byName ?? byId ?? null);

        const libraryVideoUrl = libraryMovement?.videoUrl ?? null;

        // Coach's URL: trust it only when NOT renamed. On rename, the old
        // URL is stale by definition — the resolver (fire-and-forget) will
        // bootstrap a fresh real video from YouTube for the new name, and
        // the search URL fallback renders a clickable placeholder in the
        // meantime. Never carry the old video across a rename.
        const coachUrl = renamed ? null : ((m.youtubeUrl ?? "").trim() || null);
        const coachPinnedRealVideo = coachUrl && !isYoutubeSearch(coachUrl);

        const youtubeUrl =
          libraryVideoUrl ||
          (coachPinnedRealVideo ? coachUrl : null) ||
          (m.name ? movementYoutubeSearchUrl(m.name) : undefined);

        // On rename with no new library match → drop the FK entirely so a
        // future bootstrap can write a fresh one. Otherwise keep the
        // library's id if we matched by name, else the original FK.
        const finalMovementId = renamed && !byName ? undefined : (libraryMovement?.id ?? movementId);

        return {
          programBlockId: blockId,
          movementId: finalMovementId,
          customName: m.name || null,
          prescription: {
            sets: m.sets || undefined,
            reps: m.reps || undefined,
            load: m.load || undefined,
            rest: m.rest || undefined,
            notes: m.notes || undefined,
            youtubeUrl,
          },
          order: mi,
          isTest: m.isTest,
        };
      });
    });
    if (movementRows.length) {
      await tx.programMovement.createMany({ data: movementRows });
    }
  }, { timeout: 60_000, maxWait: 10_000 });

  revalidateProgramSurfaces(program.id);
}

export async function createProgram(formData: FormData) {
  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  const ctx = await getCoachContext(session);
  if (!ctx.coachProfile) throw new Error("no coach");

  const athleteId = String(formData.get("athleteId") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const goal = String(formData.get("goal") ?? "").trim() || null;
  const startDateRaw = String(formData.get("startDate") ?? "");
  const weeksRaw = String(formData.get("durationWeeks") ?? "4").trim();

  if (!athleteId || !title || !startDateRaw) throw new Error("missing fields");

  // Confirm the caller may program this athlete (own roster, or Jorge/admin).
  const athlete = await prisma.athlete.findFirst({ where: { id: athleteId, ...athleteScope(ctx) } });
  if (!athlete) throw new Error("forbidden athlete");

  const durationWeeks = parseInt(weeksRaw, 10) || 4;
  const startDate = new Date(startDateRaw);
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + durationWeeks * 7 - 1);

  const program = await prisma.program.create({
    data: {
      athleteId,
      title,
      goal,
      startDate,
      endDate,
      durationWeeks,
    },
  });

  // Pre-create empty weeks with 7 days each
  for (let w = 0; w < durationWeeks; w++) {
    const week = await prisma.programWeek.create({
      data: {
        programId: program.id,
        weekNumber: w + 1,
        weekLabel: `Week ${w + 1}`,
      },
    });
    for (let d = 0; d < 7; d++) {
      const dayDate = new Date(startDate);
      dayDate.setDate(dayDate.getDate() + w * 7 + d);

      // Calculate correct day of week from date (timezone-safe)
      const year = dayDate.getFullYear();
      const month = dayDate.getMonth();
      const day = dayDate.getDate();
      const calculatedDate = new Date(year, month, day);
      const dayOfWeekIndex = calculatedDate.getDay();
      const daysOfWeek = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      const dayName = daysOfWeek[dayOfWeekIndex];

      await prisma.programSession.create({
        data: {
          programWeekId: week.id,
          date: dayDate,
          day: dayName,
        },
      });
    }
  }

  redirect(`/${String(formData.get("lang") ?? "en")}/coach/programs/${program.id}`);
}

export async function deleteProgram(programId: string) {
  const { program } = await assertOwnsProgram(programId);
  await prisma.program.delete({ where: { id: program.id } });
  revalidateProgramSurfaces(program.id);
}

// ────────────────────────────────────────────────────────────
// Delete a specific session/workout from a program
// ────────────────────────────────────────────────────────────

export async function deleteSession(sessionId: string, programId: string, lang: string) {
  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  const ctx = await getCoachContext(session);
  if (!ctx.coachProfile) throw new Error("no coach profile");

  // Verify the session belongs to a program the caller may edit.
  const programSession = await prisma.programSession.findFirst({
    where: {
      id: sessionId,
      programWeek: {
        program: { id: programId, ...programScope(ctx) },
      },
    },
  });
  if (!programSession) throw new Error("forbidden");

  // Delete the session (cascades to blocks and movements)
  await prisma.programSession.delete({ where: { id: sessionId } });
  revalidateProgramSurfaces(programId);
}

// ────────────────────────────────────────────────────────────
// Create a new session/workout on a specific date
// ────────────────────────────────────────────────────────────

export async function createSession(formData: FormData) {
  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  const ctx = await getCoachContext(session);
  if (!ctx.coachProfile) throw new Error("no coach profile");

  const programId = String(formData.get("programId") ?? "");
  const dateStr = String(formData.get("date") ?? "");
  const day = String(formData.get("day") ?? "");
  const focus = String(formData.get("focus") ?? "").trim() || null;
  const intensity = String(formData.get("intensity") ?? "").trim() || null;
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const lang = String(formData.get("lang") ?? "en");

  if (!programId || !dateStr) throw new Error("missing fields");

  // Verify the caller may edit this program
  const program = await prisma.program.findFirst({
    where: { id: programId, ...programScope(ctx) },
  });
  if (!program) throw new Error("forbidden program");

  // Find or create the week for this date
  const sessionDate = new Date(dateStr);
  sessionDate.setHours(0, 0, 0, 0);

  // Calculate which week this date belongs to
  const programStart = new Date(program.startDate);
  programStart.setHours(0, 0, 0, 0);
  const daysDiff = Math.floor((sessionDate.getTime() - programStart.getTime()) / (1000 * 60 * 60 * 24));
  const weekNumber = Math.floor(daysDiff / 7) + 1;

  // Find or create the week
  let programWeek = await prisma.programWeek.findFirst({
    where: { programId, weekNumber },
  });
  if (!programWeek) {
    programWeek = await prisma.programWeek.create({
      data: {
        programId,
        weekNumber,
        weekLabel: `Week ${weekNumber}`,
      },
    });
  }

  // Calculate correct day of week from date string (timezone-safe)
  const dateOnlyStr = dateStr; // YYYY-MM-DD
  const [year, month, dayNum] = dateOnlyStr.split('-').map(Number);
  const calculatedDate = new Date(year, month - 1, dayNum);
  const dayOfWeekIndex = calculatedDate.getDay();
  const daysOfWeek = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const calculatedDay = daysOfWeek[dayOfWeekIndex];

  // Create the session
  await prisma.programSession.create({
    data: {
      programWeekId: programWeek.id,
      date: sessionDate,
      day: day || calculatedDay,
      focus,
      intensity,
      notes,
    },
  });

  revalidateProgramSurfaces(programId);
}

// ────────────────────────────────────────────────────────────
// Update an existing session/workout
// ────────────────────────────────────────────────────────────

export async function updateSession(formData: FormData) {
  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  const ctx = await getCoachContext(session);
  if (!ctx.coachProfile) throw new Error("no coach profile");

  const sessionId = String(formData.get("sessionId") ?? "");
  const programId = String(formData.get("programId") ?? "");
  const focus = String(formData.get("focus") ?? "").trim() || null;
  const intensity = String(formData.get("intensity") ?? "").trim() || null;
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const lang = String(formData.get("lang") ?? "en");

  if (!sessionId || !programId) throw new Error("missing fields");

  // Verify the caller may edit this program
  const programSession = await prisma.programSession.findFirst({
    where: {
      id: sessionId,
      programWeek: {
        program: { id: programId, ...programScope(ctx) },
      },
    },
  });
  if (!programSession) throw new Error("forbidden");

  // Update the session
  await prisma.programSession.update({
    where: { id: sessionId },
    data: {
      focus,
      intensity,
      notes,
    },
  });

  revalidateProgramSurfaces(programId);
}

// ────────────────────────────────────────────────────────────
// AI: append ONE new progression week to an existing program
// ────────────────────────────────────────────────────────────

function formatAthleteContext(a: {
  sex: string | null;
  age: number | null;
  division: string | null;
  goals: string | null;
  notes: string | null;
  current1rms: unknown;
}): string {
  const lines: string[] = [];
  if (a.sex) lines.push(`Sex: ${a.sex}`);
  if (a.age) lines.push(`Age: ${a.age}`);
  if (a.division) lines.push(`Division: ${a.division}`);
  if (a.goals) lines.push(`Goals: ${a.goals}`);
  if (a.notes) lines.push(`Notes: ${a.notes}`);
  if (a.current1rms && typeof a.current1rms === "object") {
    lines.push(`Current 1RMs: ${JSON.stringify(a.current1rms)}`);
  }
  return lines.join("\n");
}

export async function generateAIProgressionWeek(formData: FormData) {
  const programId = String(formData.get("programId") ?? "");
  const lang = String(formData.get("lang") ?? "en");
  const coachHint = String(formData.get("coachHint") ?? "").trim() || null;

  if (!programId) redirect(`/${lang}/coach/programs?error=missing_program`);

  if (!aiProgramGenEnabled()) {
    redirect(
      `/${lang}/coach/programs/${programId}?aiWeekError=${encodeURIComponent(
        "AI is disabled. Enable AI_PROGRAM_GEN_ENABLED on Railway.",
      )}`,
    );
  }

  const { program: prog } = await assertOwnsProgram(programId);

  const full = await prisma.program.findUnique({
    where: { id: prog.id },
    include: {
      athlete: true,
      weeks: {
        orderBy: { weekNumber: "asc" },
        include: {
          sessions: {
            orderBy: { date: "asc" },
            include: {
              blocks: {
                orderBy: { order: "asc" },
                include: {
                  movements: {
                    orderBy: { order: "asc" },
                    include: { movement: true },
                  },
                },
              },
              sessionLog: true,
            },
          },
        },
      },
    },
  });
  if (!full) {
    redirect(`/${lang}/coach/programs?error=not_found`);
  }

  const priorWeeks: PriorWeek[] = full.weeks.map((w) => ({
    weekNumber: w.weekNumber,
    weekLabel: w.weekLabel,
    days: w.sessions.map((s) => {
      const isRest = (s.focus ?? "").toLowerCase().includes("rest") || s.blocks.length === 0;
      // Pull the athlete's logged actuals for this session from SessionLog —
      // this is what makes the AI progress from REALITY not the prescription.
      const actuals = (s.sessionLog?.actuals ?? null) as Record<string, { load?: string; reps?: string; time?: string }> | null;
      return {
        dayOfWeek: s.day,
        focus: s.focus,
        isRest,
        intensityFeedback: s.sessionLog?.intensityFeedback ?? null,
        blocks: s.blocks.map((b) => ({
          blockCode: b.blockCode,
          label: b.label,
          format: b.format,
          movements: b.movements.map((m) => {
            const p = (m.prescription ?? {}) as Record<string, unknown>;
            const actual = actuals?.[m.id] ?? null;
            return {
              name: m.movement?.nameEn ?? m.customName ?? "(unnamed)",
              sets: typeof p.sets === "string" || typeof p.sets === "number" ? String(p.sets) : null,
              reps: typeof p.reps === "string" || typeof p.reps === "number" ? String(p.reps) : null,
              load:
                typeof p.load === "string" ? p.load :
                typeof p.load_kg === "number" ? `${p.load_kg} kg` :
                null,
              rest: typeof p.rest === "string" ? p.rest : null,
              notes: typeof p.notes === "string" ? p.notes : null,
              actualLoad: actual?.load ?? null,
              actualReps: actual?.reps ?? null,
              actualTime: actual?.time ?? null,
            };
          }),
        })),
      };
    }),
  }));

  // Pull the last 3 check-ins + the athlete's own 1RMs/benchmarks so the AI
  // can autoregulate (deload when stressed, anchor loads to real strength).
  const recentCheckIns = await prisma.checkIn.findMany({
    where: { athleteId: full.athleteId },
    orderBy: { weekOf: "desc" },
    take: 3,
    select: { weekOf: true, energy: true, sleep: true, stress: true, motivation: true, weekSummary: true },
  });

  if (priorWeeks.length === 0) {
    redirect(
      `/${lang}/coach/programs/${programId}?aiWeekError=${encodeURIComponent(
        "This program has no weeks yet — add at least one week of content first, then ask the AI to progress it.",
      )}`,
    );
  }

  const newWeekNumber = (full.weeks.at(-1)?.weekNumber ?? 0) + 1;

  const lastSession = full.weeks.at(-1)?.sessions.at(-1);
  const lastDate = lastSession?.date ?? full.endDate ?? full.startDate;
  const newWeekStart = new Date(lastDate);
  newWeekStart.setDate(newWeekStart.getDate() + 1);

  // Bias the AI toward curated library names so matched movements inherit
  // their locked demo videos.
  const libraryMovementNames = await listLibraryMovementNames();

  // generateProgressionWeek now never throws — it falls back to a
  // deterministic generator on AI failure and tags the result with
  // _fallback=true so we can warn the coach.
  const nextWeek = await generateProgressionWeek({
    programTitle: full.title,
    programGoal: full.goal,
    athleteName: full.athlete.fullName,
    athleteContext: formatAthleteContext(full.athlete),
    priorWeeks,
    newWeekNumber,
    coachHint,
    libraryMovementNames,
    current1rms: (full.athlete.current1rms ?? null) as Record<string, unknown> | null,
    currentBenchmarks: (full.athlete.currentBenchmarks ?? null) as Record<string, unknown> | null,
    recentCheckIns: recentCheckIns.map((c) => ({
      weekOf: c.weekOf.toISOString().slice(0, 10),
      energy: c.energy,
      sleep: c.sleep,
      stress: c.stress,
      motivation: c.motivation,
      weekSummary: c.weekSummary,
    })),
  });
  const usedFallback = !!(nextWeek as unknown as { _fallback?: boolean })._fallback;

  // Resolve every AI-invented movement name against the Movement library so
  // matched ones inherit their curated (possibly locked) videoUrl and movementId.
  const aiNames: string[] = [];
  for (const d of nextWeek.days) {
    for (const b of d.blocks ?? []) {
      for (const m of b.movements ?? []) {
        if (m.name) aiNames.push(m.name);
      }
    }
  }
  const libraryByName = await resolveLibraryMovements(aiNames);
  const normalizeName = canonicalMovementName;

  await prisma.$transaction(
    async (tx) => {
      const week = await tx.programWeek.create({
        data: {
          programId: full.id,
          weekNumber: nextWeek.weekNumber,
          weekLabel: nextWeek.weekLabel ?? `Week ${nextWeek.weekNumber}`,
        },
      });

      for (let di = 0; di < nextWeek.days.length; di++) {
        const d = nextWeek.days[di];
        const dayDate = new Date(newWeekStart);
        dayDate.setDate(dayDate.getDate() + di);

        const day = await tx.programSession.create({
          data: {
            programWeekId: week.id,
            date: dayDate,
            day: d.dayOfWeek ?? dayDate.toLocaleDateString("en-US", { weekday: "long" }),
            focus: d.isRest ? "Rest day" : (d.focus ?? null),
            intensity: d.isRest ? null : (d.intensity ?? null),
            notes: d.notes ?? null,
          },
        });

        for (let bi = 0; bi < (d.blocks ?? []).length; bi++) {
          const b = d.blocks[bi];
          await tx.programBlock.create({
            data: {
              programSessionId: day.id,
              blockCode: b.blockCode || String.fromCharCode(65 + bi),
              label: b.label ?? null,
              format: b.format ?? null,
              restSec: b.restSec ?? null,
              notes: b.notes ?? null,
              order: bi,
              movements: {
                create: b.movements.map((m, mi) => {
                  const lib = m.name ? libraryByName.get(normalizeName(m.name)) : undefined;
                  const youtubeUrl = lib?.videoUrl ?? movementYoutubeSearchUrl(m.name);
                  return {
                    movementId: lib?.id,
                    customName: lib ? null : m.name,
                    prescription: {
                      sets: m.sets ?? undefined,
                      reps: m.reps ?? undefined,
                      load: m.load ?? undefined,
                      rest: m.rest ?? undefined,
                      notes: m.notes ?? undefined,
                      youtubeUrl,
                    },
                    order: mi,
                    isTest: !!m.isTest,
                  };
                }),
              },
            },
          });
        }
      }

      const newEnd = new Date(newWeekStart);
      newEnd.setDate(newEnd.getDate() + nextWeek.days.length - 1);
      await tx.program.update({
        where: { id: full.id },
        data: {
          durationWeeks: nextWeek.weekNumber,
          endDate: newEnd,
        },
      });
    },
    { timeout: 90_000, maxWait: 10_000 },
  );

  revalidateProgramSurfaces(programId);
  redirect(`/${lang}/coach/programs/${programId}?aiWeekAdded=${nextWeek.weekNumber}${usedFallback ? "&fallback=1" : ""}`);
}

// ────────────────────────────────────────────────────────────
// Week trash: soft-delete + restore
// ────────────────────────────────────────────────────────────

/** Shape of the snapshot we stash in DeletedProgramWeek.snapshot */
type WeekSnapshot = {
  weekNumber: number;
  weekLabel: string | null;
  startDate: string | null;
  endDate: string | null;
  sessions: Array<{
    date: string;
    day: string | null;
    focus: string | null;
    intensity: string | null;
    notes: string | null;
    blocks: Array<{
      blockCode: string;
      label: string | null;
      format: string | null;
      restSec: number | null;
      notes: string | null;
      order: number;
      movements: Array<{
        movementId: string | null;
        customName: string | null;
        prescription: unknown;
        order: number;
        isTest: boolean;
      }>;
    }>;
  }>;
};

/**
 * Delete a single week. Snapshots the entire tree to DeletedProgramWeek first
 * so the coach can restore via the Trash section if it was a mistake.
 * Renumbers any later weeks down by 1 to keep weekNumber contiguous.
 */
export async function deleteProgramWeek(formData: FormData) {
  "use server";
  const weekId = String(formData.get("weekId") ?? "");
  const programId = String(formData.get("programId") ?? "");
  const lang = String(formData.get("lang") ?? "en");
  if (!weekId || !programId) redirect(`/${lang}/coach/programs?error=missing_fields`);

  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  // Authorizes the caller (coach-owned, or Jorge/admin) before touching data.
  await assertOwnsProgram(programId);

  // Pull the entire week tree for the snapshot. Ownership already verified, so
  // scope to the (authorized) program id only.
  const week = await prisma.programWeek.findFirst({
    where: { id: weekId, programId },
    include: {
      sessions: {
        orderBy: { date: "asc" },
        include: {
          blocks: {
            orderBy: { order: "asc" },
            include: { movements: { orderBy: { order: "asc" } } },
          },
        },
      },
    },
  });
  if (!week) {
    redirect(`/${lang}/coach/programs/${programId}?weekDeleteError=${encodeURIComponent("Week not found")}`);
  }

  const snapshot: WeekSnapshot = {
    weekNumber: week.weekNumber,
    weekLabel: week.weekLabel,
    startDate: week.startDate ? week.startDate.toISOString().slice(0, 10) : null,
    endDate: week.endDate ? week.endDate.toISOString().slice(0, 10) : null,
    sessions: week.sessions.map((s) => ({
      date: s.date.toISOString().slice(0, 10),
      day: s.day,
      focus: s.focus,
      intensity: s.intensity,
      notes: s.notes,
      blocks: s.blocks.map((b) => ({
        blockCode: b.blockCode,
        label: b.label,
        format: b.format,
        restSec: b.restSec,
        notes: b.notes,
        order: b.order,
        movements: b.movements.map((m) => ({
          movementId: m.movementId,
          customName: m.customName,
          prescription: m.prescription,
          order: m.order,
          isTest: m.isTest,
        })),
      })),
    })),
  };

  const deletedRow = await prisma.$transaction(async (tx) => {
    const deleted = await tx.deletedProgramWeek.create({
      data: {
        programId,
        weekNumber: week.weekNumber,
        weekLabel: week.weekLabel,
        snapshot: snapshot as unknown as object,
        deletedBy: session.user.id ?? null,
      },
    });

    // Hard-delete the live row — cascades to sessions/blocks/movements.
    await tx.programWeek.delete({ where: { id: week.id } });

    // Renumber later weeks down by 1 to keep the sequence contiguous.
    // Use a temporary offset to avoid colliding with the unique [programId, weekNumber] index.
    const later = await tx.programWeek.findMany({
      where: { programId, weekNumber: { gt: week.weekNumber } },
      orderBy: { weekNumber: "asc" },
      select: { id: true, weekNumber: true },
    });
    // Bump them into a high range, then back down. Avoids unique-index conflicts.
    for (const w of later) {
      await tx.programWeek.update({
        where: { id: w.id },
        data: { weekNumber: w.weekNumber + 10_000 },
      });
    }
    for (const w of later) {
      await tx.programWeek.update({
        where: { id: w.id },
        data: { weekNumber: w.weekNumber - 1 },
      });
    }

    return deleted;
  }, { timeout: 30_000 });

  revalidateProgramSurfaces(programId);
  redirect(`/${lang}/coach/programs/${programId}?weekDeleted=${deletedRow.id}`);
}

/**
 * Restore a previously-deleted week from its snapshot. Inserts the week at the
 * end of the program (new weekNumber = max existing + 1) and recreates every
 * session/block/movement. Removes the snapshot row on success.
 */
export async function restoreProgramWeek(formData: FormData) {
  "use server";
  const deletedId = String(formData.get("deletedId") ?? "");
  const programId = String(formData.get("programId") ?? "");
  const lang = String(formData.get("lang") ?? "en");
  if (!deletedId || !programId) redirect(`/${lang}/coach/programs?error=missing_fields`);

  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  await assertOwnsProgram(programId);

  const stash = await prisma.deletedProgramWeek.findFirst({
    where: { id: deletedId, programId },
  });
  if (!stash) {
    redirect(`/${lang}/coach/programs/${programId}?weekRestoreError=${encodeURIComponent("Deleted week not found or already restored")}`);
  }

  const snap = stash.snapshot as unknown as WeekSnapshot;

  // Pick a weekNumber that doesn't collide: max + 1.
  const maxRow = await prisma.programWeek.findFirst({
    where: { programId },
    orderBy: { weekNumber: "desc" },
    select: { weekNumber: true },
  });
  const newWeekNumber = (maxRow?.weekNumber ?? 0) + 1;

  await prisma.$transaction(async (tx) => {
    const week = await tx.programWeek.create({
      data: {
        programId,
        weekNumber: newWeekNumber,
        weekLabel: snap.weekLabel ?? `Week ${newWeekNumber} (restored)`,
        startDate: snap.startDate ? new Date(snap.startDate) : null,
        endDate: snap.endDate ? new Date(snap.endDate) : null,
      },
    });

    for (const s of snap.sessions) {
      const day = await tx.programSession.create({
        data: {
          programWeekId: week.id,
          date: new Date(s.date),
          day: s.day,
          focus: s.focus,
          intensity: s.intensity,
          notes: s.notes,
        },
      });
      for (const b of s.blocks) {
        await tx.programBlock.create({
          data: {
            programSessionId: day.id,
            blockCode: b.blockCode,
            label: b.label,
            format: b.format,
            restSec: b.restSec,
            notes: b.notes,
            order: b.order,
            movements: {
              create: b.movements.map((m) => ({
                movementId: m.movementId,
                customName: m.customName,
                prescription: (m.prescription ?? undefined) as object | undefined,
                order: m.order,
                isTest: m.isTest,
              })),
            },
          },
        });
      }
    }

    await tx.deletedProgramWeek.delete({ where: { id: stash.id } });
  }, { timeout: 60_000 });

  revalidateProgramSurfaces(programId);
  redirect(`/${lang}/coach/programs/${programId}?weekRestored=${newWeekNumber}`);
}

/** Permanently purge a snapshot (no longer restorable). */
export async function purgeDeletedWeek(formData: FormData) {
  "use server";
  const deletedId = String(formData.get("deletedId") ?? "");
  const programId = String(formData.get("programId") ?? "");
  const lang = String(formData.get("lang") ?? "en");
  if (!deletedId || !programId) return;

  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  await assertOwnsProgram(programId);

  await prisma.deletedProgramWeek.deleteMany({ where: { id: deletedId, programId } });
  revalidateProgramSurfaces(programId);
  redirect(`/${lang}/coach/programs/${programId}`);
}

// ────────────────────────────────────────────────────────────
// Co-joint sessions: link two athletes' workouts on the same date
// ────────────────────────────────────────────────────────────

/**
 * For a given session date, list the coach's OTHER athletes whose program
 * covers that date (so the coach can pick one to link the workout to).
 * Each entry includes the candidate target sessionId (if one exists on
 * that date) and whether they're already linked to this source.
 */
/**
 * Look up a source session by (programId, date) — the client's session id
 * can be stale after a save (saveProgram deletes+recreates rows with new
 * ids), but the date it renders from is stable, so we resolve here.
 */
export async function listCoJointCandidates(
  sourceSessionIdOrDate: string,
  programId: string,
): Promise<Array<{
  athleteId: string;
  athleteName: string;
  /** Short human number (#N) per coach — null if this athlete hasn't been
   * assigned one yet (legacy row). Shown in the picker so the coach can
   * reference clients by number. */
  clientNumber: number | null;
  targetSessionId: string | null;
  isLinked: boolean;
}>> {
  // Note: we intentionally DON'T check session.user.roles.includes("COACH")
  // here — that array is baked into the JWT at login and can be stale (e.g.
  // if the User was recreated or the roles table was updated after login,
  // the JWT still reflects the old state). The presence of a CoachProfile
  // linked to this user is the authoritative signal that they can coach,
  // and the source-session query below is scoped to that coach anyway, so
  // there's no privilege escalation risk.
  const session = await auth();
  if (!session?.user?.id) return [];
  const ctx = await getCoachContext(session);
  const coach = ctx.coachProfile;
  if (!coach) return [];

  // Accept either a session id OR a YYYY-MM-DD date string. We try id first
  // (fast, uses the unique index) then fall back to (programId, date).
  const isDate = /^\d{4}-\d{2}-\d{2}$/.test(sourceSessionIdOrDate);
  let source = null as null | { date: Date; coJointKey: string | null; programWeek: { program: { athleteId: string } } };
  if (!isDate) {
    source = await prisma.programSession.findFirst({
      where: {
        id: sourceSessionIdOrDate,
        programWeek: { program: { id: programId, athlete: { ...athleteScope(ctx) } } },
      },
      select: { date: true, coJointKey: true, programWeek: { select: { program: { select: { athleteId: true } } } } },
    });
  }
  if (!source) {
    // Fall back to (programId, date). The date string might be the second arg
    // or embedded in sourceSessionIdOrDate.
    const dateStr = isDate ? sourceSessionIdOrDate : null;
    if (dateStr) {
      source = await prisma.programSession.findFirst({
        where: {
          date: new Date(dateStr),
          programWeek: { program: { id: programId, athlete: { ...athleteScope(ctx) } } },
        },
        select: { date: true, coJointKey: true, programWeek: { select: { program: { select: { athleteId: true } } } } },
      });
    }
  }
  if (!source) {
    // No session exists yet on that date. Return all athletes anyway so the
    // coach can still copy — copyDayToAthlete will create the source session
    // on-the-fly. We need the date + sourceAthleteId though; derive from the
    // program.
    const prog = await prisma.program.findFirst({
      where: { id: programId, athlete: { ...athleteScope(ctx) } },
      select: { athleteId: true },
    });
    if (!prog) return [];
    const athletes = await prisma.athlete.findMany({
      where: { ...athleteScope(ctx), id: { not: prog.athleteId } },
      orderBy: [{ clientNumber: "asc" }, { fullName: "asc" }],
      select: { id: true, fullName: true, clientNumber: true },
    });
    return athletes.map((a) => ({
      athleteId: a.id,
      athleteName: a.fullName,
      clientNumber: a.clientNumber,
      targetSessionId: null,
      isLinked: false,
    }));
  }

  const sourceAthleteId = source.programWeek.program.athleteId;

  // All other athletes owned by this coach.
  const athletes = await prisma.athlete.findMany({
    where: { ...athleteScope(ctx), id: { not: sourceAthleteId } },
    orderBy: [{ clientNumber: "asc" }, { fullName: "asc" }],
    select: { id: true, fullName: true, clientNumber: true },
  });

  // For each, find a session on the same date in any of their programs.
  const candidates = await Promise.all(
    athletes.map(async (a) => {
      const target = await prisma.programSession.findFirst({
        where: {
          date: source.date,
          programWeek: { program: { athleteId: a.id } },
        },
        select: { id: true, coJointKey: true },
      });
      return {
        athleteId: a.id,
        athleteName: a.fullName,
        clientNumber: a.clientNumber,
        targetSessionId: target?.id ?? null,
        isLinked:
          !!source.coJointKey &&
          !!target?.coJointKey &&
          source.coJointKey === target.coJointKey,
      };
    }),
  );

  return candidates;
}

/**
 * Link a source ProgramSession to a target athlete's same-date session.
 * Copies the source session's blocks (with movements + prescription) into
 * the target's session, replacing whatever was there. Tags BOTH sessions
 * with the same coJointKey so they appear as linked.
 *
 * If the target athlete has no session on that date, returns an error —
 * we don't silently create new dates outside the target's existing program.
 */
export async function linkCoJointSession(formData: FormData) {
  "use server";
  const sourceSessionId = String(formData.get("sourceSessionId") ?? "");
  const targetAthleteId = String(formData.get("targetAthleteId") ?? "");
  const programId = String(formData.get("programId") ?? "");
  const lang = String(formData.get("lang") ?? "en");
  if (!sourceSessionId || !targetAthleteId || !programId) {
    redirect(`/${lang}/coach/programs/${programId}?coJointError=${encodeURIComponent("Missing fields")}`);
  }

  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  const ctx = await getCoachContext(session);
  const coach = ctx.coachProfile;
  if (!coach) throw new Error("no coach profile");

  // Verify the coach owns the source program and the target athlete.
  const source = await prisma.programSession.findFirst({
    where: {
      id: sourceSessionId,
      programWeek: { program: { id: programId, athlete: { ...athleteScope(ctx) } } },
    },
    include: {
      blocks: {
        orderBy: { order: "asc" },
        include: { movements: { orderBy: { order: "asc" } } },
      },
    },
  });
  if (!source) {
    redirect(`/${lang}/coach/programs/${programId}?coJointError=${encodeURIComponent("Source session not found")}`);
  }

  const targetAthlete = await prisma.athlete.findFirst({
    where: { id: targetAthleteId, ...athleteScope(ctx) },
  });
  if (!targetAthlete) {
    redirect(`/${lang}/coach/programs/${programId}?coJointError=${encodeURIComponent("Target athlete not found")}`);
  }

  const target = await prisma.programSession.findFirst({
    where: {
      date: source.date,
      programWeek: { program: { athleteId: targetAthleteId } },
    },
  });
  if (!target) {
    redirect(
      `/${lang}/coach/programs/${programId}?coJointError=${encodeURIComponent(
        `${targetAthlete.fullName} has no session on ${source.date.toISOString().slice(0, 10)} — create their program covering this date first.`,
      )}`,
    );
  }

  // Reuse existing coJointKey if either side already has one (so additional
  // athletes can be added to an already-linked group), otherwise mint a new.
  const coJointKey = source.coJointKey || target.coJointKey || crypto.randomUUID();

  await prisma.$transaction(async (tx) => {
    // Replace the target's blocks with a deep copy of the source's.
    await tx.programBlock.deleteMany({ where: { programSessionId: target.id } });

    for (const b of source.blocks) {
      await tx.programBlock.create({
        data: {
          programSessionId: target.id,
          blockCode: b.blockCode,
          label: b.label,
          format: b.format,
          restSec: b.restSec,
          notes: b.notes,
          order: b.order,
          movements: {
            create: b.movements.map((m) => ({
              movementId: m.movementId,
              customName: m.customName,
              prescription: (m.prescription ?? undefined) as object | undefined,
              order: m.order,
              isTest: m.isTest,
            })),
          },
        },
      });
    }

    // Mirror focus/intensity/notes from source for clarity.
    await tx.programSession.update({
      where: { id: target.id },
      data: {
        focus: source.focus,
        intensity: source.intensity,
        notes: source.notes,
        coJointKey,
      },
    });

    // Tag the source.
    await tx.programSession.update({
      where: { id: source.id },
      data: { coJointKey },
    });
  }, { timeout: 30_000 });

  revalidateProgramSurfaces(programId);
  redirect(
    `/${lang}/coach/programs/${programId}?coJointLinked=${encodeURIComponent(targetAthlete.fullName)}`,
  );
}

/**
 * Remove the co-joint link from a session. Only clears this side — other
 * linked athletes stay linked to each other unless they unlink too.
 */
export async function unlinkCoJointSession(formData: FormData) {
  "use server";
  const sessionId = String(formData.get("sessionId") ?? "");
  const programId = String(formData.get("programId") ?? "");
  const lang = String(formData.get("lang") ?? "en");
  if (!sessionId || !programId) return;

  const session = await auth();
  if (!session?.user || !session.user.roles?.includes("COACH")) throw new Error("unauthorized");
  const ctx = await getCoachContext(session);
  const coach = ctx.coachProfile;
  if (!coach) throw new Error("no coach profile");

  const owned = await prisma.programSession.findFirst({
    where: {
      id: sessionId,
      programWeek: { program: { id: programId, athlete: { ...athleteScope(ctx) } } },
    },
  });
  if (!owned) return;

  await prisma.programSession.update({
    where: { id: sessionId },
    data: { coJointKey: null },
  });

  revalidateProgramSurfaces(programId);
  redirect(`/${lang}/coach/programs/${programId}?coJointUnlinked=1`);
}

// ────────────────────────────────────────────────────────────
// Copy a day's workout to another athlete (one-shot, no link)
// ────────────────────────────────────────────────────────────

/**
 * One-way copy of a single day's workout from this program's session to another
 * athlete's session on the same date. Different from linkCoJointSession:
 *   - No coJointKey assigned — the two sessions are independent going forward.
 *   - The source session's coJointKey (if any) is NOT propagated to the target.
 *   - Used when a coach wants to reuse programming without pairing athletes.
 *
 * Requires the target athlete to already have a session on the same date.
 * (We don't create days here — the coach adds a program covering that date
 * first, then copies onto it.)
 */
export async function copyDayToAthlete(formData: FormData) {
  "use server";
  const sourceSessionId = String(formData.get("sourceSessionId") ?? "");
  const targetAthleteId = String(formData.get("targetAthleteId") ?? "");
  const programId = String(formData.get("programId") ?? "");
  const lang = String(formData.get("lang") ?? "en");
  if (!sourceSessionId || !targetAthleteId || !programId) {
    redirect(`/${lang}/coach/programs/${programId}?copyDayError=${encodeURIComponent("Missing fields")}`);
  }

  const session = await auth();
  if (!session?.user?.id) throw new Error("unauthorized");
  const ctx = await getCoachContext(session);
  const coach = ctx.coachProfile;
  if (!coach) throw new Error("no coach profile");

  // Also accept a YYYY-MM-DD date in the sourceSessionId slot — the client's
  // session id can be stale after a save.
  const sourceIsDate = /^\d{4}-\d{2}-\d{2}$/.test(sourceSessionId);
  let source = sourceIsDate
    ? null
    : await prisma.programSession.findFirst({
        where: {
          id: sourceSessionId,
          programWeek: { program: { id: programId, athlete: { ...athleteScope(ctx) } } },
        },
        include: {
          blocks: {
            orderBy: { order: "asc" },
            include: { movements: { orderBy: { order: "asc" } } },
          },
        },
      });
  if (!source) {
    const sourceDate = sourceIsDate ? String(formData.get("sourceSessionId")) : String(formData.get("sourceDate") ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sourceDate)) {
      redirect(`/${lang}/coach/programs/${programId}?copyDayError=${encodeURIComponent("Source session not found")}`);
    }
    source = await prisma.programSession.findFirst({
      where: {
        date: new Date(sourceDate),
        programWeek: { program: { id: programId, athlete: { ...athleteScope(ctx) } } },
      },
      include: {
        blocks: {
          orderBy: { order: "asc" },
          include: { movements: { orderBy: { order: "asc" } } },
        },
      },
    });
    if (!source) {
      // Nothing to copy — source day is empty/unsaved. Silently redirect.
      redirect(`/${lang}/coach/programs/${programId}?copyDayError=${encodeURIComponent("This day is empty — save the workout first before copying.")}`);
    }
  }

  const targetAthlete = await prisma.athlete.findFirst({
    where: { id: targetAthleteId, ...athleteScope(ctx) },
  });
  if (!targetAthlete) {
    redirect(`/${lang}/coach/programs/${programId}?copyDayError=${encodeURIComponent("Target athlete not found")}`);
  }

  let target = await prisma.programSession.findFirst({
    where: {
      date: source.date,
      programWeek: { program: { athleteId: targetAthleteId } },
    },
  });

  if (!target) {
    // Auto-provision a session on the target date. We must attach it to the
    // RIGHT week — the UI computes each week's calendar as startDate + wi*7
    // and only renders sessions whose date falls in that range. Attaching to
    // an arbitrary "most recent" week means the row exists in the DB but
    // never appears in the target athlete's program view.
    let targetProgram = await prisma.program.findFirst({
      where: { athleteId: targetAthleteId },
      orderBy: { createdAt: "desc" },
      include: { weeks: true },
    });

    if (!targetProgram) {
      // Athlete has no program yet — create one starting on the source date.
      targetProgram = await prisma.program.create({
        data: {
          athleteId: targetAthleteId,
          title: "Daily workouts",
          startDate: source.date,
          weeks: { create: [{ weekNumber: 1, weekLabel: "W1" }] },
        },
        include: { weeks: true },
      });
    }

    // Which week number should own source.date? floor((date - startDate)/7)+1.
    const startMs = new Date(targetProgram.startDate).getTime();
    const dateMs = new Date(source.date).getTime();
    const daysDiff = Math.floor((dateMs - startMs) / (24 * 60 * 60 * 1000));
    const weekNumber = Math.max(1, Math.floor(daysDiff / 7) + 1);

    let targetWeek = targetProgram.weeks.find((w) => w.weekNumber === weekNumber);
    if (!targetWeek) {
      targetWeek = await prisma.programWeek.create({
        data: {
          programId: targetProgram.id,
          weekNumber,
          weekLabel: `W${weekNumber}`,
        },
      });
    }

    target = await prisma.programSession.create({
      data: {
        programWeekId: targetWeek.id,
        date: source.date,
      },
    });
  }

  // Verify every movementId in the source still exists in the Movement
  // library. If one was deleted, we can't copy the FK (Prisma would reject),
  // so we drop the movementId and preserve the name as customName — the
  // exercise still appears on the target, just without its video.
  const referencedMovementIds = Array.from(
    new Set(
      source.blocks.flatMap((b) => b.movements.map((m) => m.movementId).filter((id): id is string => !!id)),
    ),
  );
  const liveMovements = referencedMovementIds.length
    ? await prisma.movement.findMany({
        where: { id: { in: referencedMovementIds } },
        select: { id: true, nameEn: true, videoUrl: true },
      })
    : [];
  const liveMovementIds = new Set(liveMovements.map((m) => m.id));
  const liveMovementNameById = new Map(liveMovements.map((m) => [m.id, m.nameEn]));
  const droppedRefs = referencedMovementIds.filter((id) => !liveMovementIds.has(id));
  if (droppedRefs.length) {
    console.warn("[copyDayToAthlete] dropped stale movementIds:", droppedRefs);
  }

  await prisma.$transaction(async (tx) => {
    // Wipe target's existing blocks first (cascades to movements).
    await tx.programBlock.deleteMany({ where: { programSessionId: target.id } });

    // Two round-trips instead of one-per-block:
    //   1. createManyAndReturn all blocks (Postgres RETURNING gets ids back)
    //   2. createMany all movements at once, mapped to their block ids by
    //      the block's `order` (unique per session).
    const createdBlocks = await tx.programBlock.createManyAndReturn({
      data: source.blocks.map((b) => ({
        programSessionId: target.id,
        blockCode: b.blockCode,
        label: b.label,
        format: b.format,
        restSec: b.restSec,
        notes: b.notes,
        order: b.order,
      })),
      select: { id: true, order: true },
    });
    const blockIdByOrder = new Map(createdBlocks.map((b) => [b.order, b.id]));

    const movementRows = source.blocks.flatMap((b) => {
      const blockId = blockIdByOrder.get(b.order);
      if (!blockId) return [];
      return b.movements.map((m) => {
        const movementIdIsLive = !!m.movementId && liveMovementIds.has(m.movementId);
        return {
          programBlockId: blockId,
          movementId: movementIdIsLive ? m.movementId : null,
          customName:
            m.customName ??
            (m.movementId ? liveMovementNameById.get(m.movementId) ?? null : null),
          prescription: (m.prescription ?? undefined) as object | undefined,
          order: m.order,
          isTest: m.isTest,
        };
      });
    });
    if (movementRows.length > 0) {
      await tx.programMovement.createMany({ data: movementRows });
    }

    // Mirror day-level metadata; do NOT touch coJointKey (copy is independent).
    await tx.programSession.update({
      where: { id: target.id },
      data: {
        focus: source.focus,
        intensity: source.intensity,
        notes: source.notes,
      },
    });
  }, { timeout: 30_000, maxWait: 5_000 });

  // Revalidate BOTH sides: the coach's source program page (for the flash
  // message) and the target athlete's own program page (so a follow-up
  // navigation there shows the freshly copied day).
  revalidateProgramSurfaces(programId);
  const targetProgramId = (await prisma.programSession.findUnique({
    where: { id: target.id },
    select: { programWeek: { select: { programId: true } } },
  }))?.programWeek.programId;
  if (targetProgramId && targetProgramId !== programId) {
    revalidateProgramSurfaces(targetProgramId);
  }

  redirect(
    `/${lang}/coach/programs/${programId}?copyDayDone=${encodeURIComponent(targetAthlete.fullName)}`,
  );
}
