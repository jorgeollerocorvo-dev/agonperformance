import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { isJorge } from "@/lib/jorge";
import { getDictionary, hasLocale } from "../../dictionaries";
import { Card, Button } from "@/components/ui/Card";
import { createCoach } from "./actions";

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
