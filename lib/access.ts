import { prisma } from "@/lib/prisma";

/**
 * Does this user currently have paid (or granted) access to the athlete area?
 *
 * Any Subscription row counts, whoever collects the money:
 *   - paymentProvider "stripe"            → created by the Stripe webhook
 *   - paymentProvider "manual"            → bank transfer / cash, set by Jorge
 *   - paymentProvider "partner:spotlight" → a partner gym pays (e.g. Spotlight)
 * It must be ACTIVE (Stripe "trialing" maps to ACTIVE) and its period must not
 * have ended. A null currentPeriodEnd means open-ended access.
 */
export async function hasActiveAccess(userId: string): Promise<boolean> {
  const sub = await prisma.subscription.findFirst({
    where: {
      userId,
      status: "ACTIVE",
      OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: new Date() } }],
    },
    select: { id: true },
  });
  return sub !== null;
}
