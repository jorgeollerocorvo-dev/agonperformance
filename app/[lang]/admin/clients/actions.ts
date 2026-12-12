"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";
import { assessEmailForClientLink, linkExistingUserToAthlete } from "@/lib/athlete-linking";

/**
 * Assign a self-registered (orphan) client account to a coach's roster.
 *
 * Owner-only. Creates an Athlete row under the chosen coach, keeps the
 * client's existing login (no password change), and links the two so the
 * client immediately sees whatever that coach programs for them.
 */
export async function assignClientToCoach(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user || !isJorge(session)) return;

  const lang = String(formData.get("lang") ?? "en");
  const userId = String(formData.get("userId") ?? "").trim();
  const coachProfileId = String(formData.get("coachProfileId") ?? "").trim();
  if (!userId || !coachProfileId) {
    redirect(`/${lang}/admin/clients?error=missing`);
  }

  const coach = await prisma.coachProfile.findUnique({ where: { id: coachProfileId }, select: { id: true } });
  if (!coach) redirect(`/${lang}/admin/clients?error=coach`);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, fullName: true, displayName: true },
  });
  if (!user) redirect(`/${lang}/admin/clients?error=user`);

  // Reuse the same safety checks as the coach-side linking: never a coach
  // account, never one already linked to another athlete.
  if (user.email) {
    const assessment = await assessEmailForClientLink(user.email, null);
    if (assessment && !assessment.ok) {
      redirect(`/${lang}/admin/clients?error=${assessment.reason}`);
    }
  }

  const displayName = user.fullName || user.displayName || user.email || "Client";

  // Unique athleteKey slug (same scheme as coach-side createAthlete).
  const base =
    displayName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "athlete";
  let athleteKey = base;
  let suffix = 0;
  while (await prisma.athlete.findUnique({ where: { athleteKey } })) {
    suffix += 1;
    athleteKey = `${base}_${suffix}`;
  }

  await prisma.$transaction(
    async (tx) => {
      // Next human-readable number within this coach's roster (max+1, stable).
      const maxRow = await tx.athlete.findFirst({
        where: { coachProfileId, clientNumber: { not: null } },
        orderBy: { clientNumber: "desc" },
        select: { clientNumber: true },
      });
      const clientNumber = (maxRow?.clientNumber ?? 0) + 1;

      const athlete = await tx.athlete.create({
        data: {
          athleteKey,
          coachProfileId,
          clientNumber,
          fullName: displayName,
          email: user.email,
        },
      });

      // Link the existing account (no password change — they set their own at
      // signup), ensure CLIENT role, wire up the AthleteLink.
      await linkExistingUserToAthlete(tx, {
        userId: user.id,
        athleteId: athlete.id,
        email: user.email ?? "",
      });
    },
    { timeout: 15_000, maxWait: 5_000 },
  );

  revalidatePath(`/${lang}/admin/clients`);
  redirect(`/${lang}/admin/clients?assigned=1`);
}
