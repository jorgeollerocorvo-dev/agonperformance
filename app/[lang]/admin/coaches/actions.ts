"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";

/**
 * Create a new coach account. Jorge-only.
 *
 * A coach is a User with the COACH role plus a CoachProfile. New coaches start
 * with an empty roster; Jorge assigns clients to them from each athlete's page
 * (reassignAthleteToCoach), and the coach can also create their own clients.
 */
export async function createCoach(formData: FormData) {
  const session = await auth();
  if (!session?.user || !isJorge(session)) {
    redirect(`/en/admin/coaches?coachError=${encodeURIComponent("Forbidden")}`);
  }

  const lang = String(formData.get("lang") ?? "en");
  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = String(formData.get("email") ?? "").toLowerCase().trim();
  const password = String(formData.get("password") ?? "");
  const handleRaw = String(formData.get("handle") ?? "").trim().toLowerCase();
  const handle = handleRaw ? handleRaw.replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "") || null : null;

  if (!fullName) redirect(`/${lang}/admin/coaches?coachError=${encodeURIComponent("Name is required")}`);
  if (!email) redirect(`/${lang}/admin/coaches?coachError=${encodeURIComponent("Email is required")}`);
  if (password.length < 6) redirect(`/${lang}/admin/coaches?coachError=${encodeURIComponent("Password must be at least 6 characters")}`);

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) redirect(`/${lang}/admin/coaches?coachError=${encodeURIComponent("A user with that email already exists")}`);

  if (handle) {
    const handleTaken = await prisma.coachProfile.findUnique({ where: { handle } });
    if (handleTaken) redirect(`/${lang}/admin/coaches?coachError=${encodeURIComponent("That handle is already taken")}`);
  }

  const hash = await bcrypt.hash(password, 10);

  // User (COACH role) + CoachProfile must both land, or neither — otherwise a
  // user could exist that can log in but has no coach workspace.
  const coachProfileId = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        passwordHash: hash,
        fullName,
        displayName: fullName,
        isEmailVerified: true, // Jorge created it
        preferredLanguage: lang === "es" ? "ES" : lang === "ar" ? "AR" : "EN",
        roles: { create: [{ role: "COACH" }] },
      },
    });
    const profile = await tx.coachProfile.create({
      data: { userId: user.id, handle },
    });
    return profile.id;
  }, { timeout: 15_000, maxWait: 5_000 });

  revalidatePath(`/${lang}/admin/coaches`, "layout");
  redirect(`/${lang}/admin/coaches/${coachProfileId}?coachCreated=1`);
}
