import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getCoachWhatsAppUrlForAthlete, waLink } from "@/lib/whatsapp-link";
import { whatsappEnabled } from "@/lib/features";

/**
 * In-app messaging was retired. We now redirect every /messages visit to
 * the right WhatsApp destination:
 *   - If the viewer is an athlete → wa.me of their coach
 *   - If the viewer is a coach    → /coach/whatsapp dashboard
 *   - Otherwise                   → the landing page
 */
export default async function MessagesRedirect({ params }: PageProps<"/[lang]/messages">) {
  const { lang } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect(`/${lang}`);

  // WhatsApp is shelved (hidden). When off, just send people to their own home
  // instead of any WhatsApp destination.
  const showWhatsApp = whatsappEnabled();

  // Coach? Send them to the WhatsApp control panel (or their dashboard if off).
  const coach = await prisma.coachProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
  if (coach) redirect(showWhatsApp ? `/${lang}/coach/whatsapp` : `/${lang}/coach`);

  // Athlete? Open their coach's WhatsApp directly (or their home if off).
  const direct = await prisma.athlete.findUnique({ where: { userId: session.user.id }, select: { id: true } });
  const athleteId = direct?.id ?? (await prisma.athleteLink.findFirst({ where: { userId: session.user.id, active: true }, select: { athleteId: true } }))?.athleteId ?? null;
  if (athleteId) {
    if (showWhatsApp) {
      const url = await getCoachWhatsAppUrlForAthlete(athleteId);
      if (url) redirect(url);
    }
    redirect(`/${lang}/athlete`);
  }

  // Fallback: platform WhatsApp number if configured (only when enabled).
  if (showWhatsApp) {
    const platform = waLink({ phone: process.env.WHATSAPP_COACH_PHONE ?? null });
    if (platform) redirect(platform);
  }
  redirect(`/${lang}`);
}
