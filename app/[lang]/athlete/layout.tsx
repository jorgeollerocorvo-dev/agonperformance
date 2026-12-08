// Every athlete-facing view must render fresh on every request — coaches edit
// programs from another tab and we can't afford to serve stale HTML from the
// Full Route Cache. Setting dynamic here propagates to every page under
// /[lang]/athlete/*.
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { auth, signOut } from "@/auth";
import { hasRole } from "@/lib/roles";
import { getDictionary, hasLocale } from "../dictionaries";
import HomeLink from "@/components/HomeLink";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import MobileMenu, { type MobileMenuItem } from "@/components/MobileMenu";
import { whatsappEnabled } from "@/lib/features";
import { ClipboardIcon, CalendarIcon, HeartIcon, SettingsIcon, PowerIcon } from "@/components/ui/icons";

export default async function AthleteLayout({
  children,
  params,
}: LayoutProps<"/[lang]/athlete">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();

  const session = await auth();
  if (!session?.user) redirect(`/${lang}/login`);
  if (!Array.isArray(session.user.roles) || session.user.roles.length === 0) {
    redirect(`/${lang}/login`);
  }
  if (!hasRole(session, "CLIENT")) redirect(`/${lang}/coach`);

  const dict = await getDictionary(lang);

  const navLink = "px-3 py-1.5 rounded-full text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]";

  // WhatsApp is shelved (hidden) for now — resolve the coach link only when the
  // feature is on, and leave the nav WhatsApp entries out otherwise.
  const showWhatsApp = whatsappEnabled();
  let whatsappHref: string | null = null;
  if (showWhatsApp && session?.user?.id) {
    const { prisma } = await import("@/lib/prisma");
    const { getCoachWhatsAppUrlForAthlete } = await import("@/lib/whatsapp-link");
    const direct = await prisma.athlete.findUnique({ where: { userId: session.user.id }, select: { id: true } });
    const athleteId = direct?.id ?? (await prisma.athleteLink.findFirst({ where: { userId: session.user.id, active: true }, select: { athleteId: true } }))?.athleteId ?? null;
    if (athleteId) whatsappHref = await getCoachWhatsAppUrlForAthlete(athleteId);
  }

  // Lean nav: Today + Calendar + (WhatsApp, when enabled) + Account.
  const items: MobileMenuItem[] = [
    { href: `/${lang}/athlete`, label: dict.nav.today, icon: <ClipboardIcon className="w-5 h-5" /> },
    { href: `/${lang}/athlete/calendar`, label: dict.nav.calendar ?? "Calendar", icon: <CalendarIcon className="w-5 h-5" /> },
    ...(showWhatsApp ? [{ href: whatsappHref ?? `/${lang}/athlete/talk`, label: "WhatsApp", icon: <HeartIcon className="w-5 h-5" /> }] : []),
    { href: `/${lang}/account`, label: dict.nav.account, icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  const logoutForm = (
    <form action={async () => { "use server"; await signOut({ redirect: false }); redirect(`/${lang}/login`); }}>
      <button className="w-full flex items-center gap-2 text-start text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] px-2 py-2">
        <PowerIcon className="w-5 h-5" />
        {dict.nav.logout}
      </button>
    </form>
  );

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--border)]">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 py-3 flex items-center gap-3">
          <HomeLink href={`/${lang}`} label="Home" />
          <Link href={`/${lang}/athlete`} className="font-semibold tracking-tight">{dict.brand}</Link>

          {/* Desktop nav */}
          <nav className="hidden sm:flex gap-1">
            <Link href={`/${lang}/athlete`} className={navLink}>{dict.nav.today}</Link>
            <Link href={`/${lang}/athlete/calendar`} className={navLink}>{dict.nav.calendar ?? "Calendar"}</Link>
            {showWhatsApp && (whatsappHref ? (
              <a href={whatsappHref} target="_blank" rel="noreferrer" className={navLink}>WhatsApp</a>
            ) : (
              <Link href={`/${lang}/athlete/talk`} className={navLink}>WhatsApp</Link>
            ))}
            <Link href={`/${lang}/account`} className={navLink}>{dict.nav.account}</Link>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <LanguageSwitcher current={lang} compact />
            <form action={async () => { "use server"; await signOut({ redirect: false }); redirect(`/${lang}/login`); }} className="hidden sm:block">
              <button className="inline-flex items-center gap-1.5 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] px-3 py-1.5"><PowerIcon className="w-4 h-4" />{dict.nav.logout}</button>
            </form>
            {/* Mobile hamburger */}
            <MobileMenu items={items} extraSlot={logoutForm} ariaLabel={dict.nav.menu ?? "Menu"} />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 sm:px-6 py-6 sm:py-10">{children}</main>
    </div>
  );
}
