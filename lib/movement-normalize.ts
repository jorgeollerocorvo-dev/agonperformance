/**
 * Canonical form of a movement name, used for MATCHING a coach's typed name to
 * a Movement-library row. This is the single source of truth: the typeahead,
 * the save-path resolver, the AI/import resolvers and the rename check all use
 * it, so the same movement written different ways resolves to the same library
 * row (and inherits its curated video) instead of creating an unlinked copy.
 *
 * It is deliberately forgiving:
 *   - case-insensitive            "Back Squat"  = "back squat"
 *   - whitespace-insensitive      "back  squat" = "back squat"
 *   - punctuation / hyphen-insensitive
 *                                 "Pull-up" = "Pull up" = "pull up"
 *                                 "Clean & Jerk" → "clean jerk"
 *
 * Unicode letters and numbers are kept (via \p{L}\p{N}), so Spanish accents and
 * Arabic names canonicalize sensibly rather than being stripped to nothing.
 */
export function canonicalMovementName(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
