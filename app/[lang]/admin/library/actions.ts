"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";
import { MOVEMENT_CATALOG } from "@/lib/movement-catalog";

async function assertJorge() {
  const session = await auth();
  if (!isJorge(session)) throw new Error("forbidden");
}

export type SeedResult = { inserted: number; catalogSize: number; totalNow: number };

/**
 * Add the expanded movement catalog to the library.
 *
 * Purely additive: `createMany({ skipDuplicates: true })` keyed on the unique
 * `code` means any movement that already exists is left completely untouched
 * (its name, category, videoUrl and videoLocked are never changed). New rows
 * come in with videoUrl = null and get their video filled later by the
 * resolver. So this can never remove or downgrade an existing good video.
 */
export async function seedLibrary(): Promise<SeedResult> {
  await assertJorge();

  // De-dup the catalog itself by code so a stray repeat can't trip the insert.
  const seen = new Set<string>();
  const rows = MOVEMENT_CATALOG.filter((r) => {
    if (seen.has(r.code)) return false;
    seen.add(r.code);
    return true;
  }).map((r) => ({
    code: r.code,
    nameEn: r.nameEn,
    nameEs: r.nameEs,
    category: r.category,
  }));

  const res = await prisma.movement.createMany({ data: rows, skipDuplicates: true });
  const totalNow = await prisma.movement.count();

  revalidatePath(`/`, "layout");
  return { inserted: res.count, catalogSize: rows.length, totalNow };
}
