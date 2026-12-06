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

/**
 * Create a client and assign them to a chosen coach. Jorge-only.
 *
 * Mirrors the coach-side createAthlete flow (app/[lang]/coach/athletes/page.tsx)
 * but the owning coach is picked from a dropdown instead of being the caller,
 * so the owner can onboard a client straight onto any coach's roster.
 *
 * STANDARDS #1 (saves are sacred): all pre-flight validation redirects BEFORE
 * the transaction opens; the User + Athlete + AthleteLink are created atomically
 * so we never leave a login that has no athlete, or an athlete with a userId but
 * no bridge row.
 */
export async function createClientForCoach(formData: FormData) {
  const session = await auth();
  if (!session?.user || !isJorge(session)) {
    redirect(`/en/admin/coaches?clientError=${encodeURIComponent("Forbidden")}`);
  }

  const lang = String(formData.get("lang") ?? "en");
  const back = (msg: string) => redirect(`/${lang}/admin/coaches?clientError=${encodeURIComponent(msg)}`);

  const coachProfileId = String(formData.get("coachProfileId") ?? "").trim();
  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = String(formData.get("email") ?? "").toLowerCase().trim() || null;
  const phone = String(formData.get("phone") ?? "").trim() || null;
  const division = String(formData.get("division") ?? "").trim() || null;
  const goals = String(formData.get("goals") ?? "").trim() || null;
  const createLogin = formData.get("createLogin") === "on";
  const loginPassword = String(formData.get("loginPassword") ?? "");

  if (!coachProfileId) back("Choose a coach");
  if (!fullName) back("Client name is required");

  const coach = await prisma.coachProfile.findUnique({ where: { id: coachProfileId }, select: { id: true } });
  if (!coach) back("That coach no longer exists");

  if (createLogin) {
    if (!email) back("Email is required to create a login");
    if (loginPassword.length < 6) back("Login password must be at least 6 characters");
    const exists = await prisma.user.findUnique({ where: { email: email! } });
    if (exists) back("A user with that email already exists");
  }

  // Unique athleteKey slug.
  const base = fullName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "athlete";
  let athleteKey = base;
  let suffix = 0;
  while (await prisma.athlete.findUnique({ where: { athleteKey } })) {
    suffix += 1;
    athleteKey = `${base}_${suffix}`;
  }

  const athlete = await prisma.$transaction(
    async (tx) => {
      let userId: string | null = null;
      if (createLogin) {
        const hash = await bcrypt.hash(loginPassword, 10);
        const u = await tx.user.create({
          data: {
            email,
            passwordHash: hash,
            fullName,
            displayName: fullName,
            isEmailVerified: true, // Jorge created it
            preferredLanguage: lang === "es" ? "ES" : lang === "ar" ? "AR" : "EN",
            roles: { create: [{ role: "CLIENT" }] },
          },
        });
        userId = u.id;
      }

      // max+1 within the TARGET coach's roster (stable across deletions).
      const maxRow = await tx.athlete.findFirst({
        where: { coachProfileId: coach!.id, clientNumber: { not: null } },
        orderBy: { clientNumber: "desc" },
        select: { clientNumber: true },
      });
      const clientNumber = (maxRow?.clientNumber ?? 0) + 1;

      const created = await tx.athlete.create({
        data: {
          athleteKey,
          coachProfileId: coach!.id,
          clientNumber,
          userId,
          fullName,
          email,
          phone,
          division,
          goals,
        },
      });

      if (userId) {
        await tx.athleteLink.upsert({
          where: { userId_athleteId: { userId, athleteId: created.id } },
          create: { userId, athleteId: created.id, active: true },
          update: { active: true },
        });
      }

      return created;
    },
    { timeout: 15_000, maxWait: 5_000 },
  );

  revalidatePath(`/${lang}/admin/coaches`, "layout");
  redirect(`/${lang}/admin/coaches/${coach!.id}?clientCreated=${encodeURIComponent(athlete.fullName)}`);
}
