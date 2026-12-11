import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { isJorge } from "@/lib/jorge";

async function runMigrations(req: NextRequest) {
  // Owner-only: this runs DDL and a data-healing sweep on the production DB.
  // It used to be completely unauthenticated — anyone on the internet could
  // trigger repeated heavy writes. Gate it behind the owner session.
  const session = await auth();
  if (!session?.user || !isJorge(session)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    // Create the ConsultationSlot table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "ConsultationSlot" (
        "id" TEXT NOT NULL,
        "startTime" TIMESTAMP(3) NOT NULL,
        "endTime" TIMESTAMP(3) NOT NULL,
        "isAvailable" BOOLEAN NOT NULL DEFAULT true,
        "googleMeetUrl" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "ConsultationSlot_pkey" PRIMARY KEY ("id")
      );
    `);

    // Create the ConsultationBooking table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "ConsultationBooking" (
        "id" TEXT NOT NULL,
        "slotId" TEXT NOT NULL,
        "clientName" TEXT NOT NULL,
        "clientEmail" TEXT NOT NULL,
        "clientPhone" TEXT,
        "googleMeetUrl" TEXT,
        "confirmationSent" BOOLEAN NOT NULL DEFAULT false,
        "coachNotified" BOOLEAN NOT NULL DEFAULT false,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "startTime" TIMESTAMP(3) NOT NULL,
        "endTime" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "ConsultationBooking_pkey" PRIMARY KEY ("id")
      );
    `);

    // Create indexes if they don't exist
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ConsultationSlot_startTime_idx" ON "ConsultationSlot"("startTime");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ConsultationSlot_isAvailable_idx" ON "ConsultationSlot"("isAvailable");`);
    await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "ConsultationBooking_slotId_key" ON "ConsultationBooking"("slotId");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ConsultationBooking_slotId_idx" ON "ConsultationBooking"("slotId");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ConsultationBooking_clientEmail_idx" ON "ConsultationBooking"("clientEmail");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ConsultationBooking_createdAt_idx" ON "ConsultationBooking"("createdAt");`);

    // Add foreign key if it doesn't exist
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "ConsultationBooking"
      ADD CONSTRAINT "ConsultationBooking_slotId_fkey"
      FOREIGN KEY ("slotId") REFERENCES "ConsultationSlot"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
    `).catch(() => {
      // Constraint may already exist
    });

    // Co-joint training key on ProgramSession (migration 20260530220000).
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "ProgramSession" ADD COLUMN IF NOT EXISTS "coJointKey" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "ProgramSession_coJointKey_idx" ON "ProgramSession" ("coJointKey");
    `);

    // Week-trash table (migration 20260530170000 — also create here as a safety
    // net in case `prisma migrate deploy` didn't run during the Railway deploy).
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "DeletedProgramWeek" (
        "id"         TEXT NOT NULL,
        "programId"  TEXT NOT NULL,
        "weekNumber" INTEGER NOT NULL,
        "weekLabel"  TEXT,
        "snapshot"   JSONB NOT NULL,
        "deletedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "deletedBy"  TEXT,
        CONSTRAINT "DeletedProgramWeek_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "DeletedProgramWeek_programId_deletedAt_idx"
        ON "DeletedProgramWeek" ("programId", "deletedAt");
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "DeletedProgramWeek"
        ADD CONSTRAINT "DeletedProgramWeek_programId_fkey"
        FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    `).catch(() => {
      // Constraint may already exist
    });

    // Self-heal any athletes that have a userId set but no active AthleteLink.
    // Root-cause is now fixed (all creation paths are transactional) but this
    // sweep catches historical orphans and belt-and-suspenders any edge cases.
    // Safe & idempotent: only creates the missing link when one is missing.
    const athletesWithUser = await prisma.athlete.findMany({
      where: { userId: { not: null } },
      select: {
        id: true,
        userId: true,
        athleteLinks: { where: { active: true }, select: { userId: true } },
      },
    });
    let athleteLinksHealed = 0;
    for (const a of athletesWithUser) {
      if (!a.userId) continue;
      const alreadyLinked = a.athleteLinks.some((l) => l.userId === a.userId);
      if (alreadyLinked) continue;
      try {
        await prisma.athleteLink.upsert({
          where: { userId_athleteId: { userId: a.userId, athleteId: a.id } },
          create: { userId: a.userId, athleteId: a.id, active: true },
          update: { active: true },
        });
        athleteLinksHealed++;
      } catch {
        // ignore individual failures — don't block the migrate response
      }
    }

    return NextResponse.json({
      success: true,
      message: "Tables created successfully",
      athleteLinksHealed,
    });
  } catch (error) {
    // Log the full error server-side; return a generic message so we don't
    // disclose schema / driver internals to the caller.
    console.error("Migration error:", error);
    return NextResponse.json({ success: false, error: "Migration failed. Check server logs." }, { status: 500 });
  }
}

export const POST = runMigrations;
export const GET = runMigrations;
