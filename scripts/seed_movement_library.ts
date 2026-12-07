import { PrismaClient } from "@prisma/client";
import { MOVEMENT_CATALOG } from "../lib/movement-catalog";

/**
 * Seed the expanded movement catalog. Purely additive: createMany with
 * skipDuplicates keyed on the unique `code`, so existing movements (and their
 * videoUrl / videoLocked) are never touched. New rows get videoUrl = null and
 * are filled later by the resolver (scripts/resolve_all_movement_videos.ts or
 * the admin "Video Library" page).
 *
 * Run a backup first: npx tsx scripts/backup_movement_library.ts
 *
 * Usage (DATABASE_URL must point at the live DB, e.g. on Railway):
 *   npx tsx scripts/seed_movement_library.ts
 */
const prisma = new PrismaClient();

(async () => {
  const seen = new Set<string>();
  const rows = MOVEMENT_CATALOG.filter((r) => {
    if (seen.has(r.code)) return false;
    seen.add(r.code);
    return true;
  }).map((r) => ({ code: r.code, nameEn: r.nameEn, nameEs: r.nameEs, category: r.category }));

  const res = await prisma.movement.createMany({ data: rows, skipDuplicates: true });
  const total = await prisma.movement.count();
  console.log(`✓ Added ${res.count} new movements (of ${rows.length} in catalog). Library total: ${total}.`);
  await prisma.$disconnect();
})();
