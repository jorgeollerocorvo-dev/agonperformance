import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { auth, signOut } from "@/auth";
import { hasRole } from "@/lib/roles";
import { getDictionary, hasLocale } from "../dictionaries";
import HomeLink from "@/components/HomeLink";
import { isJorge } from "@/lib/jorge";
import { aiImportEnabled, whatsappEnabled } from "@/lib/features";
import { getCoachContext } from "@/lib/coach-access";
import { loadNotificationSummaries, type NotificationSummary } from "@/lib/coach-notifications";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import MobileMenu, { type MobileMenuItem } from "@/components/MobileMenu";
import AccountLogoutButton from "@/components/AccountLogoutButton";
import NotificationBell from "@/components/NotificationBell";
import {
  GridIcon,
  BellIcon,
  UsersIcon,
  CalendarIcon,
  UploadIcon,
  DumbbellIcon,
  InboxIcon,
  ClockIcon,
  ShoppingBagIcon,
  MegaphoneIcon,
  SparklesIcon,
  HeartIcon,
  UserIcon,
  SettingsIcon,
} from "@/components/ui/icons";

export default async function CoachLayout({
  children,
  params,
}: LayoutProps<"/[lang]/coach">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();

  const session = await auth();
  if (!session?.user) redirect(`/${lang}/login`);
  if (!Array.isArray(session.user.roles) || session.user.roles.length === 0) {
    redirect(`/${lang}/login`);
  }
  if (!hasRole(session, "COACH")) redirect(`/${lang}/athlete`);

  const dict = await getDictionary(lang);
  const showLeads = isJorge(session);
  const showImport = aiImportEnabled();
  const showWhatsApp = whatsappEnabled();

  // Notification bell: recent client-activity timestamps for the unread badge.
  // Scoped to the caller (admin sees all, coach sees their own roster). Guarded
  // so a feed error can never take down the whole coach layout.
  const notifCtx = await getCoachContext(session);
  let notifSummaries: NotificationSummary[] = [];
  try {
    notifSummaries = await loadNotificationSummaries(notifCtx);
  } catch {
    notifSummaries = [];
  }

  const navLink = "px-3 py-1.5 rounded-full text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]";

  const items: MobileMenuItem[] = [
    { href: `/${lang}/coach`, label: dict.coach.dashboard, icon: <GridIcon className="w-5 h-5" /> },
    { href: `/${lang}/coach/notifications`, label: lang === "es" ? "Notificaciones" : "Notifications", icon: <BellIcon className="w-5 h-5" /> },
    { href: `/${lang}/coach/athletes`, label: dict.nav.athletes, icon: <UsersIcon className="w-5 h-5" /> },
    { href: `/${lang}/coach/programs`, label: dict.nav.programs, icon: <CalendarIcon className="w-5 h-5" /> },
    ...(showImport ? [{ href: `/${lang}/coach/import`, label: dict.nav.import ?? "Import", icon: <UploadIcon className="w-5 h-5" /> }] : []),
    { href: `/${lang}/coach/movements`, label: dict.nav.movements ?? "Movements", icon: <DumbbellIcon className="w-5 h-5" /> },
    ...(showLeads ? [{ href: `/${lang}/coach/leads`, label: dict.nav.leads ?? "Leads", highlight: true, icon: <InboxIcon className="w-5 h-5" /> }] : []),
    ...(showLeads ? [{ href: `/${lang}/coach/consultations`, label: "Consultations", highlight: true, icon: <ClockIcon className="w-5 h-5" /> }] : []),
    ...(showLeads ? [{ href: `/${lang}/admin/coaches`, label: "Coaches Area", highlight: true, icon: <UsersIcon className="w-5 h-5" /> }] : []),
    ...(showLeads ? [{ href: `/${lang}/admin/catalog`, label: "Catalog", highlight: true, icon: <ShoppingBagIcon className="w-5 h-5" /> }] : []),
    ...(showLeads ? [{ href: `/${lang}/coach/marketing`, label: "Marketing", highlight: true, icon: <MegaphoneIcon className="w-5 h-5" /> }, { href: `/${lang}/admin/ai-studio`, label: "AGON AI HQ", highlight: true, icon: <SparklesIcon className="w-5 h-5" /> }] : []),
    ...(showWhatsApp ? [{ href: `/${lang}/coach/whatsapp`, label: "WhatsApp", icon: <HeartIcon className="w-5 h-5" /> }] : []),
    { href: `/${lang}/coach/profile`, label: dict.nav.profile, icon: <UserIcon className="w-5 h-5" /> },
    { href: `/${lang}/account`, label: dict.nav.account, icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  const logoutForm = (
    <div className="px-2 py-2">
      <AccountLogoutButton lang={lang} />
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--border)] isolate">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-3 flex items-center gap-3">
          <HomeLink href={`/${lang}`} label="Home" />
          <Link href={`/${lang}/coach`} className="font-semibold tracking-tight">{dict.brand}</Link>

          {/* Desktop nav */}
          <nav className="hidden sm:flex gap-1 ml-2">
            <Link href={`/${lang}/coach/athletes`} className={navLink}>{dict.nav.athletes}</Link>
            <Link href={`/${lang}/coach/programs`} className={navLink}>{dict.nav.programs}</Link>
            {showImport && <Link href={`/${lang}/coach/import`} className={navLink}>{dict.nav.import ?? "Import"}</Link>}
            <Link href={`/${lang}/coach/movements`} className={navLink}>
              {dict.nav.movements ?? "Movements"}
            </Link>
            {showLeads && (
              <Link href={`/${lang}/coach/leads`} className={`${navLink} text-[var(--primary)]`}>
                {dict.nav.leads ?? "Leads"}
              </Link>
            )}
            {showLeads && (
              <Link href={`/${lang}/coach/consultations`} className={`${navLink} text-[var(--primary)]`}>
                Consultations
              </Link>
            )}
            {showLeads && (
              <Link href={`/${lang}/admin/coaches`} className={`${navLink} text-[var(--primary)]`}>
                Coaches Area
              </Link>
            )}
            {showLeads && (
              <Link href={`/${lang}/admin/catalog`} className={`${navLink} text-[var(--primary)]`}>
                Catalog
              </Link>
            )}
            {showLeads && (
              <Link href={`/${lang}/coach/marketing`} className={`${navLink} text-[var(--primary)]`}>
                Marketing
              </Link>
            )}
            {showWhatsApp && <Link href={`/${lang}/coach/whatsapp`} className={navLink}>WhatsApp</Link>}
            <Link href={`/${lang}/coach/profile`} className={navLink}>{dict.nav.profile}</Link>
            <Link href={`/${lang}/account`} className={navLink}>{dict.nav.account}</Link>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <NotificationBell lang={lang} fullHref={`/${lang}/coach/notifications`} summaries={notifSummaries} />
            <LanguageSwitcher current={lang} compact />
            <div className="hidden sm:block">
              <AccountLogoutButton lang={lang} compact />
            </div>
            {/* Mobile hamburger button */}
            <div className="sm:hidden">
              <MobileMenu items={items} extraSlot={logoutForm} ariaLabel={dict.nav.menu ?? "Menu"} />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 sm:py-10">
        {showLeads && <Link href={`/${lang}/admin/ai-studio`} className="mb-4 inline-flex items-center gap-2 rounded-xl bg-[#1F3A5F] px-4 py-2.5 text-sm font-semibold text-white">AGON AI HQ <span aria-hidden="true">↗</span></Link>}
        {children}
      </main>
    </div>
  );
}
