import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { hasLocale } from "../../dictionaries";
import { Card, Button, Pill } from "@/components/ui/Card";
import { isJorge, findJorgeCoachProfileId } from "@/lib/jorge";
import { prisma } from "@/lib/prisma";
import { hasGenKey } from "@/lib/ai-generate-program";
import { PLAYBOOKS, getPlaybook } from "@/lib/agon-coach-playbooks";
import { listCoachDrafts, getCoachDraft, type CoachDraft } from "@/lib/agon-coach";
import { generateDraftAction, reviewDraftAction, publishDraftAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS_COLOR: Record<CoachDraft["status"], "soft" | "primary" | "success" | "danger" | "ink"> = {
  generating: "soft",
  draft: "primary",
  approved: "ink",
  rejected: "danger",
  published: "success",
  failed: "danger",
};

function fmtWhen(iso: string): string {
  try { return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }); }
  catch { return iso; }
}

function ProgramPreview({ program }: { program: NonNullable<CoachDraft["program"]> }) {
  return (
    <div className="flex flex-col gap-4">
      {program.weeks.map((w, wi) => (
        <div key={wi} className="rounded-xl border border-[var(--border)] overflow-hidden">
          <div className="bg-[var(--surface-2)] px-4 py-2 text-sm font-semibold">
            {w.weekLabel || `Week ${w.weekNumber}`}
          </div>
          <div className="divide-y divide-[var(--border)]">
            {w.days.map((d, di) => (
              <div key={di} className="px-4 py-3">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium">{d.dayOfWeek || `Day ${di + 1}`}</span>
                  {d.isRest ? (
                    <Pill color="soft">Rest</Pill>
                  ) : (
                    <>
                      {d.focus && <span className="text-[var(--ink-muted)]">— {d.focus}</span>}
                      {d.intensity && <Pill color="soft">{d.intensity}</Pill>}
                    </>
                  )}
                </div>
                {!d.isRest && (d.blocks ?? []).map((b, bi) => (
                  <div key={bi} className="mt-2 pl-3 border-l-2 border-[var(--border)]">
                    <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">
                      {b.blockCode}{b.label ? ` · ${b.label}` : ""}{b.format ? ` · ${b.format}` : ""}
                    </div>
                    <ul className="mt-1 text-sm">
                      {b.movements.map((m, mi) => (
                        <li key={mi} className="flex flex-wrap gap-x-2">
                          <span className="font-medium">{m.name}</span>
                          <span className="text-[var(--ink-muted)]">
                            {[m.sets && `${m.sets} sets`, m.reps && `${m.reps} reps`, m.load, m.rest && `rest ${m.rest}`]
                              .filter(Boolean).join(" · ")}
                          </span>
                          {m.isTest && <Pill color="primary">Test</Pill>}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {d.notes && <p className="mt-1 text-xs text-[var(--ink-muted)] italic">{d.notes}</p>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function DraftDetail({ lang, draft }: { lang: string; draft: CoachDraft }) {
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold">{draft.program?.title || draft.playbookLabel}</h2>
            <Pill color={STATUS_COLOR[draft.status]}>{draft.status}</Pill>
            {draft.fallback && <Pill color="danger">AI fallback</Pill>}
          </div>
          <p className="text-sm text-[var(--ink-muted)] mt-0.5">
            {draft.athleteName} · {draft.playbookLabel} · {draft.brief.weeks} weeks
            {draft.brief.daysPerWeek ? ` · ${draft.brief.daysPerWeek} days/wk` : ""} · starts {draft.brief.startDate}
          </p>
          <p className="text-xs text-[var(--ink-muted)]">Generated {fmtWhen(draft.createdAt)}{draft.source ? ` · ${draft.source}` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(draft.status === "draft" || draft.status === "rejected") && draft.program && (
            <form action={reviewDraftAction}>
              <input type="hidden" name="lang" value={lang} />
              <input type="hidden" name="key" value={draft.key} />
              <input type="hidden" name="status" value="approved" />
              <Button type="submit" size="sm">Approve</Button>
            </form>
          )}
          {(draft.status === "draft" || draft.status === "approved") && (
            <form action={reviewDraftAction}>
              <input type="hidden" name="lang" value={lang} />
              <input type="hidden" name="key" value={draft.key} />
              <input type="hidden" name="status" value="rejected" />
              <Button type="submit" size="sm" variant="outline">Reject</Button>
            </form>
          )}
          {draft.status === "approved" && draft.program && (
            <form action={publishDraftAction}>
              <input type="hidden" name="lang" value={lang} />
              <input type="hidden" name="key" value={draft.key} />
              <Button type="submit" size="sm" variant="ink">Publish to athlete</Button>
            </form>
          )}
          {draft.status === "published" && draft.programId && (
            <Link href={`/${lang}/coach/programs/${draft.programId}`} className="text-sm underline underline-offset-2 self-center">
              Open published program →
            </Link>
          )}
        </div>
      </div>

      {draft.readinessNote && (
        <div className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm">
          <span className="font-medium">Athlete readiness: </span>{draft.readinessNote}
        </div>
      )}

      {draft.error && (
        <div className="rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] px-3 py-2 text-sm">{draft.error}</div>
      )}

      {draft.program
        ? <ProgramPreview program={draft.program} />
        : <p className="text-sm text-[var(--ink-muted)]">No program generated yet.</p>}

      <p className="text-xs text-[var(--ink-muted)] border-t border-[var(--border)] pt-3">
        Nothing is written to the athlete until you approve and publish. Publishing creates a real program you can
        then fine-tune in the coach program editor.
      </p>
    </Card>
  );
}

export default async function HeadCoachPage({ params, searchParams }: PageProps<"/[lang]/admin/head-coach">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const session = await auth();
  if (!session?.user) redirect(`/${lang}/login`);
  if (!isJorge(session)) notFound();

  const sp = await searchParams;
  const draftKey = typeof sp.draft === "string" ? sp.draft : undefined;
  const error = typeof sp.error === "string" ? sp.error : undefined;

  const coachProfileId = await findJorgeCoachProfileId();
  const athletes = coachProfileId
    ? await prisma.athlete.findMany({
        where: { coachProfileId, status: { not: "ARCHIVED" } },
        orderBy: [{ clientNumber: "asc" }, { fullName: "asc" }],
        select: { id: true, fullName: true, clientNumber: true, competitiveGoal: true },
      })
    : [];

  const [drafts, activeDraft] = await Promise.all([
    listCoachDrafts(),
    draftKey ? getCoachDraft(draftKey) : Promise.resolve(null),
  ]);

  const genReady = hasGenKey();
  const defaultStart = new Date().toISOString().slice(0, 10);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">AI Head Coach</h1>
          <Pill color="primary">Beta</Pill>
        </div>
        <p className="text-[var(--ink-muted)] mt-1 max-w-2xl">
          An evidence-based programming department. Pick an athlete and a sport/goal; the Head Coach reads their
          assessment and recent readiness, applies the matching sport-science playbook (periodization, progressive
          overload, recovery), and drafts a full program for you to review, edit, approve, and publish. It never
          publishes on its own.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] px-4 py-3 text-sm">{error}</div>
      )}

      {!genReady && (
        <div className="rounded-lg bg-amber-100 text-amber-900 px-4 py-3 text-sm">
          No AI provider key is configured, so drafts will fall back to an editable skeleton. Set a free
          <code className="mx-1">GEMINI_API_KEY</code> (or another provider) to let the Head Coach generate full programs.
        </div>
      )}

      <div className="grid lg:grid-cols-[360px_1fr] gap-6 items-start">
        {/* Generator */}
        <Card className="flex flex-col gap-4">
          <h2 className="font-semibold">New program draft</h2>
          {athletes.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">No athletes found on your roster yet.</p>
          ) : (
            <form action={generateDraftAction} className="flex flex-col gap-3">
              <input type="hidden" name="lang" value={lang} />

              <label className="text-sm font-medium">Athlete
                <select name="athleteId" required className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm">
                  <option value="">Select…</option>
                  {athletes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.clientNumber ? `#${a.clientNumber} · ` : ""}{a.fullName}{a.competitiveGoal ? ` — ${a.competitiveGoal}` : ""}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-sm font-medium">Sport / goal
                <select name="playbookId" required className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm">
                  <option value="">Select…</option>
                  {PLAYBOOKS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm font-medium">Weeks
                  <input type="number" name="weeks" min={1} max={52} placeholder="playbook default"
                    className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
                </label>
                <label className="text-sm font-medium">Days/week
                  <input type="number" name="daysPerWeek" min={1} max={7} placeholder="default"
                    className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
                </label>
              </div>

              <label className="text-sm font-medium">Start date
                <input type="date" name="startDate" defaultValue={defaultStart}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
              </label>

              <label className="text-sm font-medium">Goal label <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
                <input type="text" name="goalOverride" placeholder="defaults to the playbook name"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
              </label>

              <label className="text-sm font-medium">Equipment constraints <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
                <input type="text" name="equipment" placeholder="e.g. home gym: DBs + bands"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
              </label>

              <label className="text-sm font-medium">Coach notes for this athlete <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
                <textarea name="needs" rows={3} placeholder="Anything to emphasise or avoid beyond the playbook."
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
              </label>

              <Button type="submit">Generate draft</Button>
            </form>
          )}

          <details className="text-xs text-[var(--ink-muted)]">
            <summary className="cursor-pointer font-medium">Sport playbooks ({PLAYBOOKS.length})</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {PLAYBOOKS.map((p) => (
                <li key={p.id}><span className="font-medium text-[var(--ink)]">{p.label}:</span> {p.summary}</li>
              ))}
            </ul>
          </details>
        </Card>

        {/* Detail / list */}
        <div className="flex flex-col gap-6">
          {activeDraft && <DraftDetail lang={lang} draft={activeDraft} />}

          <Card className="flex flex-col gap-3">
            <h2 className="font-semibold">Recent drafts</h2>
            {drafts.length === 0 ? (
              <p className="text-sm text-[var(--ink-muted)]">No drafts yet. Generate one on the left.</p>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {drafts.map((d) => {
                  const pb = getPlaybook(d.playbookId);
                  return (
                    <Link key={d.key} href={`/${lang}/admin/head-coach?draft=${encodeURIComponent(d.key)}`}
                      className="flex items-center justify-between gap-3 py-2.5 hover:bg-[var(--surface-2)] -mx-2 px-2 rounded-lg">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {d.program?.title || pb?.label || d.playbookLabel}
                        </div>
                        <div className="text-xs text-[var(--ink-muted)]">
                          {d.athleteName} · {d.playbookLabel} · {fmtWhen(d.createdAt)}
                        </div>
                      </div>
                      <Pill color={STATUS_COLOR[d.status]}>{d.status}</Pill>
                    </Link>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
