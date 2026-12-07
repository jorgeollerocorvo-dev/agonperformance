/**
 * A session is a "rest day" when the coach marked its focus as rest (the
 * builder/import paths store the focus as "Rest day") OR it simply has no
 * training blocks. This mirrors the detection already used coach-side in
 * `app/[lang]/coach/programs/[id]/actions.ts` so client and coach agree.
 *
 * Rest days render as a small badge on the client's day — no logging grid and
 * no "how did it feel?" feedback — because there is nothing to record and the
 * full workout UI would just eat space (owner decision).
 */
export function isRestDay(session: {
  focus?: string | null;
  blocks?: { length: number } | unknown[];
}): boolean {
  const focus = (session.focus ?? "").toLowerCase();
  const blockCount = Array.isArray(session.blocks) ? session.blocks.length : 0;
  return focus.includes("rest") || blockCount === 0;
}
