import { prisma } from "@/lib/prisma";

/**
 * How we locate the Nature Diet demo client. The original seed uses this
 * athleteKey, but the live demo client may have been created another way
 * (coach "create login"), so we fall back to the demo email and the linked
 * user — otherwise the admin "Fill the demo month" button can't find it.
 */
export const DEMO_ATHLETE_KEY = "nature_diet_demo";
export const DEMO_EMAIL = "demo@agonperformance.com";

export async function resolveDemoAthleteId(): Promise<string | null> {
  const byKey = await prisma.athlete.findUnique({
    where: { athleteKey: DEMO_ATHLETE_KEY },
    select: { id: true },
  });
  if (byKey) return byKey.id;

  const byEmail = await prisma.athlete.findFirst({
    where: { email: { equals: DEMO_EMAIL, mode: "insensitive" } },
    select: { id: true },
  });
  if (byEmail) return byEmail.id;

  const user = await prisma.user.findFirst({
    where: { email: { equals: DEMO_EMAIL, mode: "insensitive" } },
    select: { id: true },
  });
  if (!user) return null;

  const direct = await prisma.athlete.findUnique({
    where: { userId: user.id },
    select: { id: true },
  });
  if (direct) return direct.id;

  const link = await prisma.athleteLink.findFirst({
    where: { userId: user.id, active: true },
    select: { athleteId: true },
  });
  return link?.athleteId ?? null;
}
