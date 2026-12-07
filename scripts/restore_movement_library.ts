import { Prisma, PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";

/**
 * Restore a Movement-library snapshot produced by
 * `backup_movement_library.ts`. Upserts every row by its unique `code`,
 * restoring the saved videoUrl, videoLocked, names, category, demoUrl,
 * attributes and isActive. Use this to roll back if newly-resolved videos
 * turn out worse than what was there before.
 *
 * By default it only restores fields on movements that exist in the snapshot;
 * it never deletes movements added since the snapshot. Pass --videos-only to
 * restore just videoUrl + videoLocked (leave names/category as they are now).
 *
 * Usage (where DATABASE_URL points at the live DB, e.g. on Railway):
 *   npx tsx scripts/restore_movement_library.ts backups/movement-library_<ts>.json
 *   npx tsx scripts/restore_movement_library.ts <file> --videos-only
 */
const prisma = new PrismaClient();

type Snapshot = {
  movements: Array<{
    code: string;
    nameEn: string;
    nameEs: string | null;
    nameAr: string | null;
    category: string | null;
    videoUrl: string | null;
    videoLocked: boolean;
    demoUrl: string | null;
    attributes: unknown;
    isActive: boolean;
  }>;
};

(async () => {
  const file = process.argv[2];
  const videosOnly = process.argv.includes("--videos-only");
  if (!file) {
    console.error("Pass a snapshot file: npx tsx scripts/restore_movement_library.ts <file> [--videos-only]");
    process.exit(1);
  }

  const snap = JSON.parse(readFileSync(file, "utf8")) as Snapshot;
  if (!Array.isArray(snap.movements)) {
    console.error("File is not a movement-library snapshot (no .movements array).");
    process.exit(1);
  }

  let restored = 0;
  let missing = 0;
  for (const m of snap.movements) {
    const attributes =
      m.attributes == null ? Prisma.JsonNull : (m.attributes as Prisma.InputJsonValue);
    const data = videosOnly
      ? { videoUrl: m.videoUrl, videoLocked: m.videoLocked }
      : {
          nameEn: m.nameEn,
          nameEs: m.nameEs,
          nameAr: m.nameAr,
          category: m.category,
          videoUrl: m.videoUrl,
          videoLocked: m.videoLocked,
          demoUrl: m.demoUrl,
          attributes,
          isActive: m.isActive,
        };
    const existing = await prisma.movement.findUnique({ where: { code: m.code }, select: { id: true } });
    if (!existing) {
      // Only recreate when doing a full restore — videos-only can't recreate a row.
      if (videosOnly) { missing++; continue; }
      await prisma.movement.create({ data: { code: m.code, ...data, nameEn: m.nameEn } });
      restored++;
      continue;
    }
    await prisma.movement.update({ where: { code: m.code }, data });
    restored++;
  }

  console.log(`✓ Restored ${restored} movements${videosOnly ? " (videos only)" : ""} from ${file}`);
  if (missing) console.log(`  ${missing} codes in the snapshot no longer exist and were skipped (videos-only can't recreate rows).`);
  await prisma.$disconnect();
})();
