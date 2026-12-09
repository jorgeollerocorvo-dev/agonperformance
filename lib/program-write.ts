/**
 * Shared program-write helper.
 *
 * Persists a ParsedProgram into the Program → ProgramWeek → ProgramSession →
 * ProgramBlock → ProgramMovement tree. This is a faithful extraction of the
 * transaction already used by app/[lang]/coach/programs/ai-new/actions.ts, so
 * the new AI Head Coach can reuse the exact same, battle-tested write path
 * WITHOUT modifying the existing coach action (production flow left untouched).
 *
 * Movements are resolved against the Movement library so matched ones inherit
 * their curated (possibly locked) videoUrl and a real movementId; unmatched
 * ones keep the AI's free-text name + a YouTube search URL.
 */
import { prisma } from "@/lib/prisma";
import type { ParsedProgram } from "@/lib/ai-parse-program";
import { movementYoutubeSearchUrl } from "@/lib/ai-parse-program";
import { resolveLibraryMovements } from "@/lib/movement-resolver";
import { canonicalMovementName } from "@/lib/movement-normalize";

export type PersistArgs = {
  athleteId: string;
  parsed: ParsedProgram;
  startDate: Date;
  goalOverride?: string | null;
};

/** Write a ParsedProgram for an athlete and return the created Program id. */
export async function persistParsedProgram(args: PersistArgs): Promise<{ programId: string }> {
  const { athleteId, parsed, startDate, goalOverride = null } = args;

  if (!parsed.weeks || parsed.weeks.length === 0) {
    throw new Error("Cannot persist an empty program.");
  }

  // Resolve every movement name against the library (same lookup the manual
  // saveProgram and ai-new paths use).
  const allNames: string[] = [];
  for (const w of parsed.weeks) {
    for (const d of w.days) {
      for (const b of d.blocks ?? []) {
        for (const m of b.movements ?? []) {
          if (m.name) allNames.push(m.name);
        }
      }
    }
  }
  const libraryByName = await resolveLibraryMovements(allNames);
  const normalizeName = canonicalMovementName;

  const program = await prisma.$transaction(async (tx) => {
    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + parsed.durationWeeks * 7 - 1);

    const prog = await tx.program.create({
      data: {
        athleteId,
        title: parsed.title,
        goal: parsed.goal ?? goalOverride,
        startDate,
        endDate,
        durationWeeks: parsed.durationWeeks,
      },
    });

    for (let wi = 0; wi < parsed.weeks.length; wi++) {
      const w = parsed.weeks[wi];
      const weekNumber = (typeof w.weekNumber === "number" && w.weekNumber > 0) ? w.weekNumber : wi + 1;
      const createdWeek = await tx.programWeek.create({
        data: {
          programId: prog.id,
          weekNumber,
          weekLabel: w.weekLabel ?? null,
        },
      });

      for (let di = 0; di < w.days.length; di++) {
        const d = w.days[di];
        const dayDate = new Date(startDate);
        dayDate.setDate(dayDate.getDate() + (weekNumber - 1) * 7 + di);

        const createdDay = await tx.programSession.create({
          data: {
            programWeekId: createdWeek.id,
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
              programSessionId: createdDay.id,
              blockCode: b.blockCode || String.fromCharCode(65 + bi),
              label: b.label ?? null,
              format: b.format ?? null,
              restSec: b.restSec ?? null,
              notes: b.notes ?? null,
              order: bi,
              movements: {
                create: b.movements.map((m, mi) => {
                  const lib = m.name ? libraryByName.get(normalizeName(m.name)) : undefined;
                  const youtubeUrl = lib?.videoUrl ?? (m.name ? movementYoutubeSearchUrl(m.name) : undefined);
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
    }

    return prog;
  }, { timeout: 90_000, maxWait: 10_000 });

  return { programId: program.id };
}
