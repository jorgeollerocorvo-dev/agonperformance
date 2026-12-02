import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";

/**
 * Multi-coach access model.
 *
 * - Jorge (the owner, JORGE_EMAIL) is a super-admin: he can see and act on
 *   EVERY coach's athletes, programs and the global movement library.
 * - Any other coach is scoped to their own CoachProfile: they only ever see
 *   or touch athletes whose `coachProfileId` is theirs. New clients they
 *   create are owned by them automatically.
 *
 * Every coach-facing query and every coach server action resolves the caller
 * through `getCoachContext` and applies `athleteScope` / `programScope` so a
 * coach can never reach another coach's data by guessing a URL or id.
 */

export type CoachContext = {
  /** The caller's own CoachProfile row (null if they aren't a coach). */
  coachProfile: { id: string } | null;
  /** True when the caller is Jorge — unrestricted access to all coaches' data. */
  isAdmin: boolean;
};

export async function getCoachContext(session: Session | null): Promise<CoachContext> {
  const coachProfile = session?.user?.id
    ? await prisma.coachProfile.findUnique({
        where: { userId: session.user.id },
        select: { id: true },
      })
    : null;
  return { coachProfile, isAdmin: isJorge(session) };
}

/**
 * Prisma `where` fragment that scopes an Athlete query to what the caller may
 * access. Admin → `{}` (all athletes). Coach → only their own roster. A coach
 * with no profile gets an impossible filter so the query returns nothing.
 */
export function athleteScope(ctx: CoachContext): { coachProfileId?: string } {
  if (ctx.isAdmin) return {};
  return { coachProfileId: ctx.coachProfile?.id ?? "__no_access__" };
}

/**
 * Prisma `where` fragment for a Program query (scoped via its athlete).
 * Spread into a `where` alongside the id/programKey match.
 */
export function programScope(ctx: CoachContext): { athlete?: { coachProfileId: string } } {
  if (ctx.isAdmin) return {};
  return { athlete: { coachProfileId: ctx.coachProfile?.id ?? "__no_access__" } };
}

/** Only Jorge may create/edit/delete rows in the shared (global) movement library. */
export function canEditGlobalLibrary(ctx: CoachContext): boolean {
  return ctx.isAdmin;
}
