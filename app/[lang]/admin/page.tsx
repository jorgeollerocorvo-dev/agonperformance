import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";
import { getDictionary, hasLocale } from "../dictionaries";
import { Card, StatCard } from "@/components/ui/Card";

export default async function AdminHomePage({ params }: PageProps<"/[lang]/admin">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();

  const session = await auth();
  if (!session?.user) redirect(`/${lang}/login`);
  if (!isJorge(session)) notFound();

  await getDictionary(lang);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // One round of lightweight counts for the dashboard. Read-only; fast.
  const [coaches, clients, activePrograms, newLeads, upcomingConsults] = await Promise.all([
    prisma.coachProfile.count(),
    prisma.athlete.count(),
    prisma.program.count({ where: { OR: [{ endDate: null }, { endDate: { gte: today } }] } }),
    prisma.inquiry.count({ where: { status: "NEW" } }),
    prisma.consultationBooking.count({ where: { startTime: { gte: new Date() } } }),
  ]);

  const tiles: { href: string; title: string; desc: string; icon: React.ReactNode }[] = [
    {
      href: `/${lang}/admin/coaches`,
      title: "Coaches Area",
      desc: "Create coaches, add clients and assign them to a coach, and inspect every roster, program and movement library.",
      icon: <UsersIcon />,
    },
    {
      href: `/${lang}/admin/catalog`,
      title: "Catalog",
      desc: "Manage shop products, variants and images.",
      icon: <TagIcon />,
    },
    {
      href: `/${lang}/admin/ai-studio`,
      title: "AGON AI HQ",
      desc: "Marketing studio — generate and publish AI content.",
      icon: <SparkIcon />,
    },
    {
      href: `/${lang}/admin/testimonials`,
      title: "Testimonials",
      desc: "Curate the reviews shown across the public site.",
      icon: <StarIcon />,
    },
    {
      href: `/${lang}/coach`,
      title: "Coach Dashboard",
      desc: "Switch to the day-to-day coaching view (your own roster).",
      icon: <GridIcon />,
    },
  ];

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-3xl font-bold">Admin</h1>
        <p className="text-sm text-[var(--ink-muted)] mt-1">
          Everything that belongs to you as the owner — in one place.
        </p>
      </header>

      {/* Live counts */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard label="Coaches" value={coaches} icon={<UsersIcon />} href={`/${lang}/admin/coaches`} />
        <StatCard label="Clients" value={clients} icon={<UserIcon />} href={`/${lang}/admin/coaches`} />
        <StatCard label="Active programs" value={activePrograms} icon={<CalendarIcon />} />
        <StatCard label="New leads" value={newLeads} icon={<InboxIcon />} href={`/${lang}/coach/leads`} />
        <StatCard label="Upcoming consults" value={upcomingConsults} icon={<ClockIcon />} href={`/${lang}/coach/consultations`} />
      </section>

      {/* Navigation cards */}
      <section>
        <h2 className="text-xs uppercase tracking-wider text-[var(--ink-muted)] mb-3">Manage</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {tiles.map((tile) => (
            <Link key={tile.href} href={tile.href} className="block">
              <Card hover className="h-full">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 shrink-0 rounded-xl bg-[var(--primary-soft)] text-[var(--primary)] grid place-items-center">
                    {tile.icon}
                  </div>
                  <div>
                    <div className="font-semibold">{tile.title}</div>
                    <p className="text-sm text-[var(--ink-muted)] mt-0.5">{tile.desc}</p>
                  </div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

/* Inline line-style icons (match the app's line-icon direction, token-colored). */
function iconProps() {
  return {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
}
function UsersIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" />
      <circle cx="9" cy="7" r="3" />
      <path d="M22 19v-1a4 4 0 0 0-3-3.87M16 4.13A4 4 0 0 1 16 11.5" />
    </svg>
  );
}
function UserIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M19 20v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1" />
      <circle cx="11.5" cy="7" r="3.5" />
    </svg>
  );
}
function TagIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M3 7v4.5a2 2 0 0 0 .6 1.4l7.5 7.5a2 2 0 0 0 2.8 0l4.1-4.1a2 2 0 0 0 0-2.8l-7.5-7.5A2 2 0 0 0 11.5 3H5a2 2 0 0 0-2 2Z" />
      <circle cx="7.5" cy="7.5" r="1.2" />
    </svg>
  );
}
function SparkIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />
    </svg>
  );
}
function StarIcon() {
  return (
    <svg {...iconProps()}>
      <path d="m12 3 2.6 5.5 6 .8-4.4 4.1 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.3l6-.8Z" />
    </svg>
  );
}
function GridIcon() {
  return (
    <svg {...iconProps()}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}
function CalendarIcon() {
  return (
    <svg {...iconProps()}>
      <rect x="3" y="4.5" width="18" height="16" rx="2" />
      <path d="M3 9h18M8 3v3M16 3v3" />
    </svg>
  );
}
function InboxIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M3 13h5l1.5 2.5h5L21 13M3 13l3-8h12l3 8M3 13v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5" />
    </svg>
  );
}
function ClockIcon() {
  return (
    <svg {...iconProps()}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
