import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { getDictionary, hasLocale } from "../../dictionaries";
import { getCoachContext } from "@/lib/coach-access";
import { loadCoachNotifications, type CoachNotification } from "@/lib/coach-notifications";
import { Card } from "@/components/ui/Card";
import MarkNotificationsSeen from "@/components/MarkNotificationsSeen";

export const dynamic = "force-dynamic";

function relativeTime(iso: string, es: boolean): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const diffMin = Math.round((Date.now() - then) / 60000);
  if (diffMin < 1) return es ? "ahora mismo" : "just now";
  if (diffMin < 60) return es ? `hace ${diffMin} min` : `${diffMin} min ago`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return es ? `hace ${diffH} h` : `${diffH} h ago`;
  const diffD = Math.round(diffH / 24);
  if (diffD === 1) return es ? "ayer" : "yesterday";
  if (diffD < 7) return es ? `hace ${diffD} días` : `${diffD} days ago`;
  return new Date(then).toISOString().slice(0, 10);
}

function movementLine(m: CoachNotification["loggedMovements"][number]): string {
  const bits: string[] = [];
  if (m.load) bits.push(`${m.load} kg`);
  if (m.reps) bits.push(`× ${m.reps}`);
  if (m.time) bits.push(m.time);
  return bits.join(" ");
}

export default async function CoachNotificationsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await getDictionary(lang);
  const es = lang === "es"; // English default; Spanish only for "es"

  const session = await auth();
  if (!session?.user?.id) {
    redirect(`/${lang}/login?next=${encodeURIComponent(`/${lang}/coach/notifications`)}`);
  }

  const ctx = await getCoachContext(session);
  if (!ctx.coachProfile && !ctx.isAdmin) notFound();

  const notifications = await loadCoachNotifications(ctx);

  return (
    <div className="space-y-6">
      {/* Clears the header bell's unread badge once this page is open. */}
      <MarkNotificationsSeen />

      <header className="flex items-baseline gap-3 flex-wrap">
        <h1 className="text-2xl font-semibold">🔔 {es ? "Notificaciones" : "Notifications"}</h1>
        <span className="text-sm text-[var(--ink-muted)]">
          {es ? "Actividad de tus clientes — entrenos completados y datos registrados" : "Your clients' activity — workouts completed and data logged"}
        </span>
      </header>

      {notifications.length === 0 ? (
        <Card>
          <p className="text-sm text-[var(--ink-muted)]">
            {es ? "Todavía no hay actividad. Cuando un cliente complete un entreno o registre sus pesos, aparecerá aquí." : "No activity yet. When a client completes a workout or logs their weights, it'll show up here."}
          </p>
        </Card>
      ) : (
        <ul className="space-y-3">
          {notifications.map((n) => (
            <li key={n.id}>
              <Card padded={false}>
                <div className="p-4 sm:p-5">
                  {/* Top row: who + when */}
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span className="text-lg" aria-hidden="true">{n.hasData ? "📥" : "✅"}</span>
                      <Link
                        href={`/${lang}/coach/athletes/${n.athleteId}`}
                        className="font-semibold hover:underline flex items-center gap-1.5"
                      >
                        {n.clientNumber != null && (
                          <span className="text-xs font-bold tabular-nums rounded-md bg-[var(--ink)] text-[var(--bg)] px-1.5 py-0.5">
                            #{n.clientNumber}
                          </span>
                        )}
                        {n.athleteName}
                      </Link>
                      {ctx.isAdmin && n.ownerCoachName && (
                        <span className="text-xs rounded-full bg-[var(--primary-soft)] text-[var(--primary)] px-2 py-0.5">
                          {n.ownerCoachName}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-[var(--ink-muted)] whitespace-nowrap shrink-0">
                      {relativeTime(n.completedAt, es)}
                    </span>
                  </div>

                  {/* What they did */}
                  <p className="text-sm text-[var(--ink-muted)] mt-1">
                    {n.hasData ? (es ? "Registró datos en" : "Logged data in") : (es ? "Completó" : "Completed")}{" "}
                    <Link href={`/${lang}/coach/programs/${n.programId}`} className="text-[var(--primary)] hover:underline">
                      {n.programTitle}
                    </Link>{" "}
                    · {n.day ?? ""} {n.date}
                  </p>

                  {/* Logged movements */}
                  {n.loggedMovements.length > 0 && (
                    <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                      {n.loggedMovements.map((m, i) => (
                        <li
                          key={`${n.id}-${i}`}
                          className="flex items-baseline justify-between gap-2 rounded-lg bg-[var(--surface-2)]/50 px-3 py-1.5 text-sm"
                        >
                          <span className="font-medium truncate">{m.name}</span>
                          <span className="text-[var(--ink)] font-semibold tabular-nums whitespace-nowrap">
                            {movementLine(m)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Movement-level notes */}
                  {n.loggedMovements.some((m) => m.notes) && (
                    <ul className="mt-2 space-y-0.5">
                      {n.loggedMovements
                        .filter((m) => m.notes)
                        .map((m, i) => (
                          <li key={`${n.id}-note-${i}`} className="text-xs text-[var(--ink-subtle)] italic">
                            {m.name}: “{m.notes}”
                          </li>
                        ))}
                    </ul>
                  )}

                  {/* Intensity feedback + review */}
                  {(n.intensityFeedback != null || n.intensityReview) && (
                    <div className="mt-3 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm">
                      {n.intensityFeedback != null && (
                        <span className="font-semibold text-amber-900">
                          {es ? "Intensidad" : "Intensity"} {n.intensityFeedback}/5
                        </span>
                      )}
                      {n.intensityReview && (
                        <span className="text-amber-900">
                          {n.intensityFeedback != null ? " · " : ""}“{n.intensityReview}”
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
