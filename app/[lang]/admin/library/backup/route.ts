import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";
import { NextResponse } from "next/server";

/**
 * GET /{lang}/admin/library/backup
 *
 * Downloads the entire Movement library as a JSON file (every field, including
 * videoUrl and videoLocked). Click this BEFORE seeding / resolving so you keep
 * a copy you can roll back to if the new videos aren't good. The file matches
 * what `scripts/restore_movement_library.ts` expects.
 *
 * Jorge-only.
 */
export async function GET() {
  const session = await auth();
  if (!isJorge(session)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const movements = await prisma.movement.findMany({ orderBy: { code: "asc" } });
  const body = JSON.stringify(
    { takenAt: new Date().toISOString(), count: movements.length, movements },
    null,
    2,
  );
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="movement-library_${ts}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
