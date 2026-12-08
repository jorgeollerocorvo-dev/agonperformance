import { prisma } from "@/lib/prisma";
import { canonicalMovementName } from "@/lib/movement-normalize";

/**
 * Match a list of free-text movement names against the Movement library.
 *
 * Used by every code path that PERSISTS a program (manual save, AI new program,
 * AI progression week, document import) so a movement the coach typed
 * — "Back squat" — links to the library row and inherits its locked videoUrl.
 *
 * Matching is case-insensitive, ignores extra whitespace, and falls back to
 * trying without trailing punctuation. Movements that don't match return
 * undefined and the caller should keep them as customName + a search URL.
 */
export type LibraryMatch = {
  id: string;
  nameEn: string;
  /** The curated (possibly locked) video URL stored on the library row. */
  videoUrl: string | null;
};

// Shared canonical form — see lib/movement-normalize.ts. Every call site that
// looks up in the map this module returns MUST key with the same function.
const normalize = canonicalMovementName;

export async function resolveLibraryMovements(
  rawNames: Iterable<string>,
): Promise<Map<string, LibraryMatch>> {
  const uniqueNames = new Set<string>();
  for (const n of rawNames) {
    const norm = normalize(n);
    if (norm) uniqueNames.add(norm);
  }
  if (uniqueNames.size === 0) return new Map();

  // Case-insensitive `in` requires per-row OR'd `equals`. Prisma's `in` is
  // exact-match only, so we fetch a superset and filter in JS. We check all
  // three localized name columns so a coach typing "sentadilla" or "‫قرفصاء‬"
  // finds the same row an English-typing coach would — matters because
  // library hits are free (curated videos), and misses fall through to
  // YouTube scraping which costs Railway egress.
  const namesArray = Array.from(uniqueNames);
  // SQL `equals` is case-insensitive but not space/hyphen-insensitive, so a
  // library row like "Pull-up" wouldn't be fetched for a typed "pull up".
  // Movement.code is the snake-case canonical ("pull_up"), so we ALSO match on
  // it — "pull up", "Pull-up" and "back  squat" all map to a code we can hit.
  const codeKeys = namesArray.map((n) => n.replace(/ /g, "_"));
  const rows = await prisma.movement.findMany({
    where: {
      isActive: true,
      OR: [
        ...namesArray.flatMap((n) => [
          { nameEn: { equals: n, mode: "insensitive" as const } },
          { nameEs: { equals: n, mode: "insensitive" as const } },
          { nameAr: { equals: n, mode: "insensitive" as const } },
        ]),
        { code: { in: codeKeys } },
      ],
    },
    select: { id: true, code: true, nameEn: true, nameEs: true, nameAr: true, videoUrl: true },
  });

  const map = new Map<string, LibraryMatch>();
  for (const r of rows) {
    // Index by every localized name AND by the code (as spaces) so the caller's
    // canonical lookup key matches however the row was found.
    const match: LibraryMatch = { id: r.id, nameEn: r.nameEn, videoUrl: r.videoUrl };
    if (r.nameEn) map.set(normalize(r.nameEn), match);
    if (r.nameEs) map.set(normalize(r.nameEs), match);
    if (r.nameAr) map.set(normalize(r.nameAr), match);
    if (r.code) map.set(r.code.replace(/_/g, " "), match);
  }
  return map;
}

/**
 * Fetch a compact list of library movement names to inject into the AI prompt
 * as a hint, so the model tends to pick names that will resolve cleanly.
 *
 * Trimmed to ~300 names max to keep the prompt under ~6k tokens of overhead.
 */
export async function listLibraryMovementNames(limit = 300): Promise<string[]> {
  const rows = await prisma.movement.findMany({
    where: { isActive: true },
    select: { nameEn: true },
    orderBy: [{ category: "asc" }, { nameEn: "asc" }],
    take: limit,
  });
  return rows.map((r) => r.nameEn);
}
