import { PrismaClient } from "@prisma/client";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Snapshot the whole Movement library (every field, including videoUrl and
 * videoLocked) to a timestamped JSON file under ./backups/.
 *
 * Run this BEFORE seeding new movements or bulk-resolving videos, so if the
 * new videos turn out worse we can roll the library back with
 * `restore_movement_library.ts <file>`. This is lighter and more targeted than
 * the full `backup_db.sh` pg_dump — it only touches the Movement table.
 *
 * Usage (where DATABASE_URL points at the live DB, e.g. on Railway):
 *   npx tsx scripts/backup_movement_library.ts
 */
const prisma = new PrismaClient();

(async () => {
  const movements = await prisma.movement.findMany({ orderBy: { code: "asc" } });
  const withVideo = movements.filter((m) => m.videoUrl).length;
  const locked = movements.filter((m) => m.videoLocked).length;

  const dir = join(process.cwd(), "backups");
  mkdirSync(dir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const out = join(dir, `movement-library_${ts}.json`);

  writeFileSync(
    out,
    JSON.stringify(
      { takenAt: new Date().toISOString(), count: movements.length, movements },
      null,
      2,
    ),
  );

  console.log(`✓ Backed up ${movements.length} movements → ${out}`);
  console.log(`  ${withVideo} have a videoUrl, ${locked} are videoLocked.`);
  console.log(`  Restore with: npx tsx scripts/restore_movement_library.ts ${out}`);
  await prisma.$disconnect();
})();
