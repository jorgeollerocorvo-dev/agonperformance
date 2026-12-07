"use server";

import bcrypt from "bcryptjs";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getCoachContext, athleteScope } from "@/lib/coach-access";

export type ResetPwState = {
  ok?: boolean;
  email?: string;
  password?: string;
  error?: string;
};

/**
 * Reset a client's login password from the coach/admin client area.
 *
 * Why this exists (vs. the old inline <details> form):
 *  - It resolves the login user via the direct athlete.userId OR an active
 *    AthleteLink, so link-only clients never silently fail to update.
 *  - It returns the exact saved password so the coach can copy it verbatim —
 *    this kills the "I set it but it won't log in" class of bug, which on
 *    mobile is usually the reset field auto-capitalizing/autocorrecting the
 *    typed value so what was saved != what they later type.
 *  - It reports real errors instead of returning silently.
 *
 * Passwords are stored as a one-way bcrypt hash; the OLD password can never be
 * read back or shown — by design (see auth.ts, which only ever bcrypt.compares).
 */
export async function resetClientPassword(
  athleteId: string,
  _prev: ResetPwState,
  formData: FormData,
): Promise<ResetPwState> {
  const s = await auth();
  if (!s?.user?.id) return { error: "You are not signed in." };

  const ctx = await getCoachContext(s);
  if (!ctx.coachProfile) return { error: "You are not allowed to do this." };

  // The athlete must be in this coach's roster (admins see all via athleteScope).
  const athlete = await prisma.athlete.findFirst({
    where: { id: athleteId, ...athleteScope(ctx) },
    select: { id: true, userId: true },
  });
  if (!athlete) return { error: "This client is not in your roster." };

  // Resolve the login user: direct relation first, then an active link.
  let userId = athlete.userId ?? null;
  if (!userId) {
    const link = await prisma.athleteLink.findFirst({
      where: { athleteId: athlete.id, active: true },
      select: { userId: true },
    });
    userId = link?.userId ?? null;
  }
  if (!userId) {
    return { error: "This client has no login yet — create one first." };
  }

  // Do NOT trim: a password may legitimately start/end with a space. We only
  // enforce the minimum length (matching auth + the self-service form).
  const password = String(formData.get("newPassword") ?? "");
  if (password.length < 6) {
    return { error: "Password must be at least 6 characters." };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await bcrypt.hash(password, 10) },
  });

  return { ok: true, email: user?.email ?? undefined, password };
}
