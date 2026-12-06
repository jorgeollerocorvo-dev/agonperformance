import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";
import { getDictionary, hasLocale } from "../dictionaries";
import { Card, StatCard } from "@/components/ui/Card";
import {
  UsersIcon,
  UserIcon,
  ShoppingBagIcon,
  SparklesIcon,
  StarIcon,
  GridIcon,
  CalendarIcon,
  InboxIcon,
  ClockIcon,
} from "@/components/ui/icons";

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
      icon: <ShoppingBagIcon />,
    },
    {
      href: `/${lang}/admin/ai-studio`,
      title: "AGON AI HQ",
      desc: "Marketing studio — generate and publish AI content.",
      icon: <SparklesIcon />,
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
