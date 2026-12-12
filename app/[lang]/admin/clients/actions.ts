"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge, JORGE_EMAIL } from "@/lib/jorge";
import { assessEmailForClientLink, linkExistingUserToAthlete } from "@/lib/athlete-linking";

/** Unique athleteKey slug from a display name (same scheme as coach-side create). */
async function uniqueAthleteKey(displayName: string): Promise<string> {
  const base =
    displayName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "athlete";
  let athleteKey = base;
  let suffix = 0;
  while (await prisma.athlete.findUnique({ where: { athleteKey } })) {
    suffix += 1;
    athleteKey = `${base}_${suffix}`;
  }
  return athleteKey;
}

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
  const athleteKey = await uniqueAthleteKey(displayName);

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

/**
 * Recover a client who accidentally signed up as a coach.
 *
 * The public signup form used to default to "Coach", so a client who didn't
 * flip the toggle got an empty DRAFT coach profile instead of a roster entry.
 * This converts such an account into a client of the chosen coach: it deletes
 * the empty draft coach profile (strictly guarded — DRAFT + zero athletes),
 * drops the COACH role, adds CLIENT, and creates + links the athlete.
 */
export async function convertCoachSignupToClient(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user || !isJorge(session)) return;

  const lang = String(formData.get("lang") ?? "en");
  const userId = String(formData.get("userId") ?? "").trim();
  const coachProfileId = String(formData.get("coachProfileId") ?? "").trim();
  if (!userId || !coachProfileId) redirect(`/${lang}/admin/clients?error=missing`);

  const target = await prisma.coachProfile.findUnique({ where: { id: coachProfileId }, select: { id: true } });
  if (!target) redirect(`/${lang}/admin/clients?error=coach`);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      displayName: true,
      coachProfile: { select: { id: true, listingStatus: true, _count: { select: { athletes: true } } } },
    },
  });
  if (!user) redirect(`/${lang}/admin/clients?error=user`);

  // Never convert the owner, and only convert an EMPTY DRAFT coach profile —
  // never a real coach with athletes or a published listing.
  if (user.email === JORGE_EMAIL) redirect(`/${lang}/admin/clients?error=is_owner`);
  const cp = user.coachProfile;
  if (!cp || cp.listingStatus !== "DRAFT" || cp._count.athletes > 0) {
    redirect(`/${lang}/admin/clients?error=not_empty_coach`);
  }

  const displayName = user.fullName || user.displayName || user.email || "Client";
  const athleteKey = await uniqueAthleteKey(displayName);

  await prisma.$transaction(
    async (tx) => {
      // Remove coach access: delete the empty draft profile (guarded above)
      // and drop the COACH role so they route as a client.
      await tx.coachProfile.delete({ where: { id: cp.id } });
      await tx.userRole.deleteMany({ where: { userId: user.id, role: "COACH" } });

      const maxRow = await tx.athlete.findFirst({
        where: { coachProfileId, clientNumber: { not: null } },
        orderBy: { clientNumber: "desc" },
        select: { clientNumber: true },
      });
      const clientNumber = (maxRow?.clientNumber ?? 0) + 1;

      const athlete = await tx.athlete.create({
        data: { athleteKey, coachProfileId, clientNumber, fullName: displayName, email: user.email },
      });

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
