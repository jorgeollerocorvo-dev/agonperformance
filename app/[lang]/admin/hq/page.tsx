import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { hasLocale } from "../../dictionaries";
import { Card, Button } from "@/components/ui/Card";
import { isJorge } from "@/lib/jorge";
import { WORKERS, latestReport, type WorkerDescriptor, type WorkerReport } from "@/lib/agon-workers";
import { runWorkerAction } from "./actions";

export const dynamic = "force-dynamic";

const STAGE: Record<string, { label: string; cls: string }> = {
  live: { label: "Live", cls: "bg-emerald-100 text-emerald-800" },
  beta: { label: "Beta", cls: "bg-amber-100 text-amber-800" },
  planned: { label: "Planned", cls: "bg-[var(--surface-2)] text-[var(--ink-muted)]" },
};

const DEPARTMENTS = ["Growth", "Finance", "Operations"] as const;

function renderInline(s: string) {
  const parts = s.split(/\*\*(.+?)\*\*/g);
  return parts.map((p, i) => (i % 2 === 1 ? <strong key={i}>{p}</strong> : <span key={i}>{p}</span>));
}

function ReportBody({ md }: { md: string }) {
  const lines = md.split("\n");
  return (
    <div className="text-sm leading-relaxed">
      {lines.map((ln, i) => {
        if (ln.startsWith("# ")) return <h3 key={i} className="font-bold text-base mt-1 mb-1">{ln.slice(2)}</h3>;
        if (ln.startsWith("## ")) return <h4 key={i} className="font-semibold mt-3 mb-1">{ln.slice(3)}</h4>;
        if (ln.startsWith("- ")) return <div key={i} className="pl-3">• {renderInline(ln.slice(2))}</div>;
        if (ln.trim() === "") return <div key={i} className="h-2" />;
        return <p key={i}>{renderInline(ln)}</p>;
      })}
    </div>
  );
}

function WorkerCard({ lang, worker, report }: { lang: string; worker: WorkerDescriptor; report: WorkerReport | null }) {
  const stage = STAGE[worker.stage] ?? STAGE.planned;
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-semibold">{worker.title}</h3>
            <span className={`text-[11px] rounded-full px-2 py-0.5 ${stage.cls}`}>{stage.label}</span>
          </div>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">{worker.role} · {worker.department}</p>
        </div>
      </div>
      <p className="text-sm text-[var(--ink-muted)]">{worker.blurb}</p>

      <div className="flex flex-wrap items-center gap-2">
        {worker.href && (
          <Link href={worker.href(lang)} className="text-sm underline underline-offset-2">
            Open console →
          </Link>
        )}
        {worker.runnable && (
          <form action={runWorkerAction}>
            <input type="hidden" name="id" value={worker.id} />
            <Button type="submit" size="sm">{report ? "Run again" : "Run now"}</Button>
          </form>
        )}
      </div>

      {worker.runnable && (
        report ? (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <ReportBody md={report.markdown} />
            <p className="text-[11px] text-[var(--ink-muted)] mt-3 pt-2 border-t border-[var(--border)]">
              {report.source} · last run {new Date(report.generatedAt).toLocaleString()}
            </p>
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-muted)] italic">No report yet — press “Run now”.</p>
        )
      )}
    </Card>
  );
}

export default async function HqWorkersPage({ params }: PageProps<"/[lang]/admin/hq">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const session = await auth();
  if (!session?.user) redirect(`/${lang}/login`);
  if (!isJorge(session)) notFound();

  const reports = Object.fromEntries(
    await Promise.all(
      WORKERS.filter((w) => w.runnable).map(async (w) => [w.id, await latestReport(w.id)] as const)
    )
  );

  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-16">
      <header>
        <h1 className="text-2xl font-bold">AGON HQ — Workers</h1>
        <p className="text-sm text-[var(--ink-muted)] mt-1 max-w-2xl">
          Your AI staff. Each role compiles its department from live data on demand; the Marketing worker also drafts
          content for review in AI Studio. Reports are generated when you press Run — nothing changes your data or posts
          anywhere on its own.
        </p>
      </header>

      {DEPARTMENTS.map((dept) => {
        const workers = WORKERS.filter((w) => w.department === dept);
        if (workers.length === 0) return null;
        return (
          <section key={dept} className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{dept}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {workers.map((w) => (
                <WorkerCard key={w.id} lang={lang} worker={w} report={reports[w.id] ?? null} />
              ))}
            </div>
          </section>
        );
      })}

      <p className="text-xs text-[var(--ink-muted)]">
        Coming next: AI advisor notes on every report (set <code>AGON_HQ_GEMINI_ENABLED=true</code>), automated
        weekly digests, and a Payroll worker that drafts coach payouts from completed sessions.
      </p>
    </div>
  );
}
