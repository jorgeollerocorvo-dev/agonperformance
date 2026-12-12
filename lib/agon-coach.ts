/**
 * AGON AI Head Coach — orchestration layer.
 *
 * An independent "department" that REUSES the existing AI stack rather than
 * duplicating it:
 *   - lib/ai-call.ts            provider-agnostic, free-first, cached LLM calls
 *   - lib/ai-generate-program   brief -> ParsedProgram generator (never throws)
 *   - lib/program-write.ts      ParsedProgram -> DB tree (shared write path)
 *   - lib/agon-coach-playbooks  evidence-based sport science as reviewable data
 *
 * Flow (owner-gated at the action layer): assess athlete -> build an
 * evidence-based brief from the chosen sport playbook -> generate a DRAFT
 * program (stored in AiCache, NOT written to the athlete) -> Jorge reviews /
 * edits / approves -> publish writes it to the athlete.
 *
 * Nothing here publishes a program on its own. Drafts live in AiCache under
 * `agon-coach:v1:draft:<athleteId>:<ts>` and only `publishCoachDraft` persists.
 */
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { generateProgramFromBrief, type ProgramBrief } from "@/lib/ai-generate-program";
import type { ParsedProgram } from "@/lib/ai-parse-program";
import { persistParsedProgram } from "@/lib/program-write";
import { getPlaybook, playbookBrief, type Playbook } from "@/lib/agon-coach-playbooks";

const KEY_PREFIX = "agon-coach:v1:draft:";
const PROVIDER = "agon-coach-draft";
const KEY_RE = /^agon-coach:v1:draft:[a-z0-9]+:\d+$/;

/* ---- stored draft schema (lenient ParsedProgram so hand-edits validate) ---- */
const movementSchema = z.object({
  name: z.string(),
  sets: z.string().nullish(),
  reps: z.string().nullish(),
  load: z.string().nullish(),
  rest: z.string().nullish(),
  notes: z.string().nullish(),
  isTest: z.boolean().optional(),
}).passthrough();
const blockSchema = z.object({
  blockCode: z.string(),
  label: z.string().nullish(),
  format: z.string().nullish(),
  restSec: z.number().nullish(),
  notes: z.string().nullish(),
  movements: z.array(movementSchema),
}).passthrough();
const daySchema = z.object({
  dayOfWeek: z.string().nullish(),
  date: z.string().nullish(),
  focus: z.string().nullish(),
  intensity: z.string().nullish(),
  isRest: z.boolean().optional(),
  notes: z.string().nullish(),
  blocks: z.array(blockSchema),
}).passthrough();
const weekSchema = z.object({
  weekNumber: z.number(),
  weekLabel: z.string().nullish(),
  days: z.array(daySchema),
}).passthrough();
const programSchema = z.object({
  title: z.string(),
  goal: z.string().nullish(),
  durationWeeks: z.number(),
  athleteName: z.string().nullish(),
  weeks: z.array(weekSchema),
}).passthrough();

const storedSchema = z.object({
  status: z.enum(["generating", "draft", "approved", "rejected", "published", "failed"]),
  athleteId: z.string(),
  athleteName: z.string(),
  playbookId: z.string(),
  playbookLabel: z.string(),
  createdAt: z.string(),
  brief: z.object({
    goalOverride: z.string().nullable(),
    needs: z.string(),
    weeks: z.number(),
    daysPerWeek: z.number().nullable(),
    style: z.string().nullable(),
    equipment: z.string().nullable(),
    startDate: z.string(), // YYYY-MM-DD
  }),
  readinessNote: z.string().nullable(),
  program: programSchema.nullable(),
  fallback: z.boolean().optional(),
  source: z.string().optional(),
  error: z.string().optional(),
  programId: z.string().optional(),
});
export type CoachDraft = z.infer<typeof storedSchema> & { key: string };

/* ---------------------------- assessment ---------------------------------- */

export type Assessment = {
  athleteId: string;
  athleteName: string;
  contextBlob: string;
  readinessNote: string | null;
};

function fmtAthlete(a: {
  sex: string | null; age: number | null; division: string | null;
  competitiveGoal: string | null; goals: string | null; notes: string | null;
  trainingFrequency: unknown; current1rms: unknown; currentBenchmarks: unknown;
  priorityGaps: unknown; programmingNotes: unknown; injuryHistory: unknown;
  weightKg: number | null; heightCm: number | null;
}): string {
  const lines: string[] = [];
  if (a.sex) lines.push(`Sex: ${a.sex}`);
  if (a.age) lines.push(`Age: ${a.age}`);
  if (a.heightCm) lines.push(`Height: ${a.heightCm} cm`);
  if (a.weightKg) lines.push(`Bodyweight: ${a.weightKg} kg`);
  if (a.division) lines.push(`Division/Category: ${a.division}`);
  if (a.competitiveGoal) lines.push(`Competitive goal: ${a.competitiveGoal}`);
  if (a.goals) lines.push(`Standing goals: ${a.goals}`);
  if (a.notes) lines.push(`Notes: ${a.notes}`);
  if (a.trainingFrequency && typeof a.trainingFrequency === "object") lines.push(`Training frequency: ${JSON.stringify(a.trainingFrequency)}`);
  if (a.current1rms && typeof a.current1rms === "object") lines.push(`Current 1RMs: ${JSON.stringify(a.current1rms)}`);
  if (a.currentBenchmarks && typeof a.currentBenchmarks === "object") lines.push(`Current benchmarks: ${JSON.stringify(a.currentBenchmarks)}`);
  if (a.priorityGaps && typeof a.priorityGaps === "object") lines.push(`Priority gaps: ${JSON.stringify(a.priorityGaps)}`);
  if (a.programmingNotes && typeof a.programmingNotes === "object") lines.push(`Programming notes: ${JSON.stringify(a.programmingNotes)}`);
  if (a.injuryHistory && Array.isArray(a.injuryHistory) && a.injuryHistory.length > 0) lines.push(`Injury history: ${JSON.stringify(a.injuryHistory)}`);
  return lines.join("\n");
}

/**
 * Pull the athlete's profile plus recent readiness signals (latest weekly
 * check-in energy/sleep/stress, and adherence/RPE from recent session logs)
 * into one assessment the Head Coach can reason over.
 */
export async function assembleAssessment(athleteId: string): Promise<Assessment | null> {
  const athlete = await prisma.athlete.findUnique({
    where: { id: athleteId },
    select: {
      id: true, fullName: true, sex: true, age: true, division: true,
      competitiveGoal: true, goals: true, notes: true, weightKg: true, heightCm: true,
      trainingFrequency: true, current1rms: true, currentBenchmarks: true,
      priorityGaps: true, programmingNotes: true, injuryHistory: true,
    },
  });
  if (!athlete) return null;

  const [latestCheckIn, recentLogs] = await Promise.all([
    prisma.checkIn.findFirst({ where: { athleteId }, orderBy: { weekOf: "desc" }, select: { energy: true, sleep: true, stress: true, motivation: true, weekOf: true } }),
    prisma.sessionLog.findMany({ where: { athleteId }, orderBy: { completedAt: "desc" }, take: 8, select: { rating: true, intensityFeedback: true } }),
  ]);

  const parts: string[] = [];
  const context = fmtAthlete(athlete);

  if (latestCheckIn) {
    const r: string[] = [];
    if (latestCheckIn.energy != null) r.push(`energy ${latestCheckIn.energy}/5`);
    if (latestCheckIn.sleep != null) r.push(`sleep ${latestCheckIn.sleep}/5`);
    if (latestCheckIn.stress != null) r.push(`stress ${latestCheckIn.stress}/5`);
    if (latestCheckIn.motivation != null) r.push(`motivation ${latestCheckIn.motivation}/5`);
    if (r.length) parts.push(`Latest check-in (${latestCheckIn.weekOf.toISOString().slice(0, 10)}): ${r.join(", ")}.`);
  }
  if (recentLogs.length) {
    const rpes = recentLogs.map((l) => l.rating).filter((x): x is number => x != null);
    const intens = recentLogs.map((l) => l.intensityFeedback).filter((x): x is number => x != null);
    const avg = (xs: number[]) => (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1);
    const bits: string[] = [`${recentLogs.length} recent sessions logged`];
    if (rpes.length) bits.push(`avg RPE ${avg(rpes)}/10`);
    if (intens.length) bits.push(`avg perceived intensity ${avg(intens)}/5`);
    parts.push(`Recent training: ${bits.join(", ")}.`);
  }

  const readinessNote = parts.length ? parts.join(" ") : null;
  const contextBlob = [context, readinessNote].filter(Boolean).join("\n");
  return { athleteId: athlete.id, athleteName: athlete.fullName, contextBlob, readinessNote };
}

/* ------------------------------ brief ------------------------------------- */

export type CoachBriefInput = {
  playbookId: string;
  goalOverride?: string | null;
  needs?: string | null;            // coach's extra focus notes (optional)
  weeks?: number | null;
  daysPerWeek?: number | null;
  style?: string | null;            // override playbook default
  equipment?: string | null;        // override playbook default
};

/** Merge the athlete assessment with the sport playbook into a ProgramBrief. */
export function buildCoachBrief(
  assessment: Assessment,
  playbook: Playbook,
  input: CoachBriefInput,
  libraryMovementNames?: string[],
): { brief: ProgramBrief; resolved: { weeks: number; daysPerWeek: number | null; style: string | null; equipment: string | null; goalOverride: string | null; needs: string } } {
  const weeks = Math.min(52, Math.max(1, input.weeks || playbook.defaults.weeks));
  const daysPerWeek = input.daysPerWeek ?? playbook.defaults.daysPerWeek ?? null;
  const style = (input.style?.trim() || playbook.defaults.style) ?? null;
  const equipment = input.equipment?.trim() || playbook.defaults.equipment || null;
  const goalOverride = input.goalOverride?.trim() || playbook.label;

  // The evidence-based science goes into `needs` as explicit, reviewable
  // directives (kept in the playbook data, not hidden in the model prompt).
  const science = playbookBrief(playbook, { readinessNote: assessment.readinessNote });
  const coachNotes = input.needs?.trim();
  const needs = [science, coachNotes ? `Coach's additional focus for this athlete: ${coachNotes}` : null]
    .filter(Boolean).join("\n\n");

  const brief: ProgramBrief = {
    athleteName: assessment.athleteName,
    athleteContext: assessment.contextBlob,
    goalOverride,
    needs,
    durationWeeks: weeks,
    daysPerWeek,
    style,
    equipment,
    referenceMaterials: null,
    libraryMovementNames,
  };
  return { brief, resolved: { weeks, daysPerWeek, style, equipment, goalOverride, needs } };
}

/* ------------------------------ drafts ------------------------------------ */

function draftKey(athleteId: string): string {
  return `${KEY_PREFIX}${athleteId}:${Date.now()}`;
}

/**
 * Generate a draft program and store it (status draft/failed). Never throws
 * from generation — a model failure is stored as a skeleton with fallback=true
 * so Jorge can still edit it manually. Returns the draft key.
 */
export async function generateCoachDraft(
  input: CoachBriefInput & { athleteId: string; startDate?: string },
): Promise<{ key: string; status: CoachDraft["status"]; fallback: boolean }> {
  const playbook = getPlaybook(input.playbookId);
  if (!playbook) throw new Error("Unknown playbook");
  const athleteId = input.athleteId;
  if (!athleteId) throw new Error("athleteId required");

  const assessment = await assembleAssessment(athleteId);
  if (!assessment) throw new Error("Athlete not found");

  const startDate = (input.startDate && /^\d{4}-\d{2}-\d{2}$/.test(input.startDate))
    ? input.startDate : new Date().toISOString().slice(0, 10);

  const { listLibraryMovementNames } = await import("@/lib/movement-resolver");
  const libraryMovementNames = await listLibraryMovementNames();

  const { brief, resolved } = buildCoachBrief(assessment, playbook, input, libraryMovementNames);

  const key = draftKey(athleteId);
  const base = {
    athleteId,
    athleteName: assessment.athleteName,
    playbookId: playbook.id,
    playbookLabel: playbook.label,
    createdAt: new Date().toISOString(),
    readinessNote: assessment.readinessNote,
    brief: {
      goalOverride: resolved.goalOverride,
      needs: resolved.needs,
      weeks: resolved.weeks,
      daysPerWeek: resolved.daysPerWeek,
      style: resolved.style,
      equipment: resolved.equipment,
      startDate,
    },
  };

  // Claim the slot before the model call (mirrors agon-hq's pattern).
  await prisma.aiCache.create({
    data: { promptHash: key, provider: PROVIDER, response: JSON.stringify({ ...base, status: "generating", program: null }) },
  });

  try {
    const parsed = await generateProgramFromBrief(brief);
    const fallback = !!(parsed as { _fallback?: boolean })._fallback;
    const program: ParsedProgram = {
      title: parsed.title,
      goal: parsed.goal ?? resolved.goalOverride,
      durationWeeks: parsed.durationWeeks,
      athleteName: parsed.athleteName ?? assessment.athleteName,
      weeks: parsed.weeks,
    };
    const status: CoachDraft["status"] = (!program.weeks || program.weeks.length === 0) ? "failed" : "draft";
    await prisma.aiCache.update({
      where: { promptHash: key },
      data: { response: JSON.stringify({ ...base, status, program: status === "draft" ? program : null, fallback, source: fallback ? "Skeleton fallback (no AI contribution)" : `AI (${playbook.label})`, ...(status === "failed" ? { error: "Model returned an empty program." } : {}) }) },
    });
    return { key, status, fallback };
  } catch (e) {
    await prisma.aiCache.update({
      where: { promptHash: key },
      data: { response: JSON.stringify({ ...base, status: "failed", program: null, error: (e as Error).message }) },
    });
    return { key, status: "failed", fallback: false };
  }
}

export async function listCoachDrafts(athleteId?: string): Promise<CoachDraft[]> {
  const startsWith = athleteId ? `${KEY_PREFIX}${athleteId}:` : KEY_PREFIX;
  const rows = await prisma.aiCache.findMany({ where: { promptHash: { startsWith } }, orderBy: { promptHash: "desc" }, take: 50 });
  return rows.flatMap((row) => {
    try {
      const p = storedSchema.safeParse(JSON.parse(row.response));
      return p.success ? [{ ...p.data, key: row.promptHash }] : [];
    } catch { return []; }
  });
}

export async function getCoachDraft(key: string): Promise<CoachDraft | null> {
  if (!KEY_RE.test(key)) return null;
  const row = await prisma.aiCache.findUnique({ where: { promptHash: key } });
  if (!row) return null;
  const p = storedSchema.safeParse(JSON.parse(row.response));
  return p.success ? { ...p.data, key } : null;
}

export async function reviewCoachDraft(key: string, status: "approved" | "rejected"): Promise<CoachDraft | null> {
  if (!KEY_RE.test(key)) throw new Error("Invalid draft key");
  const row = await prisma.aiCache.findUnique({ where: { promptHash: key } });
  if (!row) return null;
  const data = storedSchema.parse(JSON.parse(row.response));
  if (data.status === "published") return { ...data, key }; // never un-publish here
  const next = { ...data, status };
  // Optimistic concurrency: only write if the row hasn't changed under us.
  await prisma.aiCache.updateMany({ where: { promptHash: key, response: row.response }, data: { response: JSON.stringify(next) } });
  return { ...next, key };
}

/** Save coach edits to the draft's program (hand-tuning before approval). */
export async function updateCoachDraftProgram(key: string, program: unknown): Promise<CoachDraft | null> {
  if (!KEY_RE.test(key)) throw new Error("Invalid draft key");
  const parsedProgram = programSchema.parse(program);
  const row = await prisma.aiCache.findUnique({ where: { promptHash: key } });
  if (!row) return null;
  const data = storedSchema.parse(JSON.parse(row.response));
  if (data.status === "published") throw new Error("Program already published — edit it in the coach program editor.");
  const next = { ...data, program: parsedProgram, status: data.status === "generating" || data.status === "failed" ? "draft" as const : data.status };
  await prisma.aiCache.updateMany({ where: { promptHash: key, response: row.response }, data: { response: JSON.stringify(next) } });
  return { ...next, key };
}

/**
 * Publish an APPROVED draft: write the program to the athlete via the shared
 * write path, then mark the draft published with the created program id.
 * Requires the draft to be approved first (Jorge's explicit sign-off).
 */
export async function publishCoachDraft(key: string): Promise<{ programId: string; key: string }> {
  if (!KEY_RE.test(key)) throw new Error("Invalid draft key");
  const row = await prisma.aiCache.findUnique({ where: { promptHash: key } });
  if (!row) throw new Error("Draft not found");
  const data = storedSchema.parse(JSON.parse(row.response));
  if (data.status === "published" && data.programId) return { programId: data.programId, key };
  if (data.status !== "approved") throw new Error("Approve the draft before publishing.");
  if (!data.program || !data.program.weeks?.length) throw new Error("Draft has no program to publish.");

  // Confirm the athlete still exists before writing.
  const athlete = await prisma.athlete.findUnique({ where: { id: data.athleteId }, select: { id: true } });
  if (!athlete) throw new Error("Athlete no longer exists.");

  const { programId } = await persistParsedProgram({
    athleteId: data.athleteId,
    parsed: data.program as ParsedProgram,
    startDate: new Date(data.brief.startDate),
    goalOverride: data.brief.goalOverride,
  });

  await prisma.aiCache.updateMany({
    where: { promptHash: key, response: row.response },
    data: { response: JSON.stringify({ ...data, status: "published", programId }) },
  });
  return { programId, key };
}
