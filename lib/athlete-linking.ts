import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Account ↔ roster linking.
 *
 * An Athlete (a coach's roster entry) and a User (a login account) are two
 * different rows joined by an AthleteLink. A client can end up with a login
 * account but no link — e.g. they self-register at /register, or a past
 * create attempt half-failed. Before this helper existed, the "create login"
 * flows would refuse any email that already had an account (error=email_taken
 * / loginErr=taken), which left the coach with no way to connect an existing
 * account to a roster entry. This resolves that: when the email already has a
 * safe-to-link client account, attach it instead of erroring.
 *
 * Safety guards (never hijack the wrong account):
 *  - never a coach account (has a CoachProfile or a COACH role)
 *  - never one already actively linked to a DIFFERENT athlete (another
 *    coach's client)
 */

export type LinkAssessment =
  | { ok: true; userId: string }
  | { ok: false; reason: "is_coach" | "linked_elsewhere" };

/**
 * Decide whether the User with this email may be linked as a client login for
 * `targetAthleteId`. Pass `targetAthleteId: null` when the athlete does not
 * exist yet (create flow) — then any active link at all blocks the reuse.
 * Returns `null` when no account exists for the email (caller should create
 * a fresh user as before).
 */
export async function assessEmailForClientLink(
  email: string,
  targetAthleteId: string | null,
): Promise<LinkAssessment | null> {
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      coachProfile: { select: { id: true } },
      roles: { select: { role: true } },
      athleteLinks: { where: { active: true }, select: { athleteId: true } },
    },
  });
  if (!user) return null;

  const isCoach = !!user.coachProfile || user.roles.some((r) => r.role === "COACH");
  if (isCoach) return { ok: false, reason: "is_coach" };

  const linkedElsewhere = user.athleteLinks.some(
    (l) => l.athleteId !== targetAthleteId,
  );
  if (linkedElsewhere) return { ok: false, reason: "linked_elsewhere" };

  return { ok: true, userId: user.id };
}

/**
 * Attach an existing User to an Athlete as its client login, inside a
 * transaction: set Athlete.userId, ensure an active AthleteLink, ensure the
 * CLIENT role, and (optionally) reset the account password to one the coach
 * just typed. Idempotent — safe to run on an already-linked pair.
 *
 * `tx` is a Prisma transaction client (so the caller can bundle this with
 * other writes). `passwordHash` is applied only when provided.
 */
export async function linkExistingUserToAthlete(
  tx: Prisma.TransactionClient,
  params: { userId: string; athleteId: string; email: string; passwordHash?: string },
): Promise<void> {
  const { userId, athleteId, email, passwordHash } = params;

  if (passwordHash) {
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
  }

  // Ensure the account carries the CLIENT role (self-registered clients
  // already do; this is a no-op safeguard for odd cases).
  await tx.userRole.upsert({
    where: { userId_role: { userId, role: "CLIENT" } },
    create: { userId, role: "CLIENT" },
    update: {},
  });

  await tx.athlete.update({
    where: { id: athleteId },
    data: { userId, ...(email ? { email } : {}) },
  });

  await tx.athleteLink.upsert({
    where: { userId_athleteId: { userId, athleteId } },
    create: { userId, athleteId, active: true },
    update: { active: true },
  });
}
