import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";
import { getDictionary, hasLocale } from "../../dictionaries";
import { Card, Button } from "@/components/ui/Card";
import { createCoach, createClientForCoach } from "./actions";

export default async function CoachesAreaPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();

  await getDictionary(lang);
  const session = await auth();

  // Only Jorge can access the Coaches Area
  if (!isJorge(session)) {
    notFound();
  }

  const sp = await searchParams;
  const coachError = typeof sp?.coachError === "string" ? sp.coachError : null;
  const clientError = typeof sp?.clientError === "string" ? sp.clientError : null;

  // Coaches for the "assign to" dropdown when creating a client.
  const coaches = await prisma.coachProfile.findMany({
    select: { id: true, handle: true, user: { select: { displayName: true, fullName: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  const coachName = (c: (typeof coaches)[number]) =>
    c.user?.displayName || c.user?.fullName || c.user?.email || c.handle || "Coach";

  const inputCls =
    "w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] focus:border-[var(--primary)]";

  return (
    <div className="space-y-6">
      <Card padded>
        <h2 className="text-lg font-semibold">Add a new coach</h2>
        <p className="text-sm text-[var(--ink-muted)] mt-1 mb-4">
          Creates a coach account. They can manage only the clients you assign to them (and any
          they create themselves). Assign existing clients from each athlete&apos;s page.
        </p>
        {coachError && (
          <div className="mb-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm p-3">✕ {coachError}</div>
        )}
        <form action={createCoach} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="lang" value={lang} />
          <label className="text-sm">
            <span className="block text-[var(--ink-muted)] mb-1">Full name</span>
            <input name="fullName" required className={inputCls} />
          </label>
          <label className="text-sm">
            <span className="block text-[var(--ink-muted)] mb-1">Email (login)</span>
            <input name="email" type="email" required className={inputCls} />
          </label>
          <label className="text-sm">
            <span className="block text-[var(--ink-muted)] mb-1">Password (min 6)</span>
            <input name="password" type="text" minLength={6} required className={inputCls} placeholder="give them this to log in" />
          </label>
          <label className="text-sm">
            <span className="block text-[var(--ink-muted)] mb-1">Handle (optional)</span>
            <input name="handle" className={inputCls} placeholder="e.g. sara" />
          </label>
          <div className="sm:col-span-2">
            <Button type="submit">Create coach</Button>
          </div>
        </form>
      </Card>

      <Card padded>
        <h2 className="text-lg font-semibold">Add a new client</h2>
        <p className="text-sm text-[var(--ink-muted)] mt-1 mb-4">
          Create a client and put them straight onto a coach&apos;s roster. Optionally give them a
          login so they can see their program from day one.
        </p>
        {clientError && (
          <div className="mb-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm p-3">✕ {clientError}</div>
        )}
        {coaches.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)]">Create a coach first — a client needs a coach to belong to.</p>
        ) : (
          <form action={createClientForCoach} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="lang" value={lang} />
            <label className="text-sm sm:col-span-2">
              <span className="block text-[var(--ink-muted)] mb-1">Assign to coach</span>
              <select name="coachProfileId" required defaultValue="" className={inputCls}>
                <option value="" disabled>Choose a coach…</option>
                {coaches.map((c) => (
                  <option key={c.id} value={c.id}>{coachName(c)}</option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="block text-[var(--ink-muted)] mb-1">Client full name</span>
              <input name="fullName" required className={inputCls} />
            </label>
            <label className="text-sm">
              <span className="block text-[var(--ink-muted)] mb-1">Division (optional)</span>
              <input name="division" className={inputCls} placeholder="e.g. RX, Scaled, Masters" />
            </label>
            <label className="text-sm">
              <span className="block text-[var(--ink-muted)] mb-1">Email (optional)</span>
              <input name="email" type="email" className={inputCls} placeholder="needed only for a login" />
            </label>
            <label className="text-sm">
              <span className="block text-[var(--ink-muted)] mb-1">Phone (optional)</span>
              <input name="phone" className={inputCls} />
            </label>
            <label className="text-sm sm:col-span-2">
              <span className="block text-[var(--ink-muted)] mb-1">Goals (optional)</span>
              <input name="goals" className={inputCls} placeholder="e.g. first muscle-up, +10kg back squat" />
            </label>
            <label className="text-sm sm:col-span-2 flex items-center gap-2">
              <input type="checkbox" name="createLogin" className="h-4 w-4 rounded border-[var(--border)]" />
              <span>Create a client login now (uses the email above)</span>
            </label>
            <label className="text-sm sm:col-span-2">
              <span className="block text-[var(--ink-muted)] mb-1">Login password (min 6, only if creating a login)</span>
              <input name="loginPassword" type="text" className={inputCls} placeholder="give them this to log in" />
            </label>
            <div className="sm:col-span-2">
              <Button type="submit">Create client</Button>
            </div>
          </form>
        )}
      </Card>

      <Card>
        <div className="text-center py-6">
          <p className="text-sm text-[var(--ink-muted)]">
            Select a coach from the sidebar to view their athletes, programs, and custom movements.
          </p>
        </div>
      </Card>
    </div>
  );
}
