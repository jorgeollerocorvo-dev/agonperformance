import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { hasLocale } from "../../dictionaries";
import { Card, Button } from "@/components/ui/Card";
import { isJorge } from "@/lib/jorge";
import {
  financeSummary,
  recentPayments,
  recentPayouts,
  payableAthletes,
  payableCoaches,
} from "@/lib/agon-finance";
import {
  recordClientPayment,
  recordCoachPayout,
  setPaymentStatus,
  setPayoutStatus,
  deletePayment,
  deletePayout,
} from "./actions";

export const dynamic = "force-dynamic";

const PAYMENT_STATUSES = ["PENDING", "PAID", "REFUNDED", "CANCELED"] as const;
const PAYOUT_STATUSES = ["PENDING", "PAID", "CANCELED"] as const;

const money = (n: number, c: string) =>
  `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`;
const fmtDate = (d: Date | null) => (d ? new Date(d).toLocaleDateString() : "—");

const statusCls: Record<string, string> = {
  PAID: "bg-emerald-100 text-emerald-800",
  PENDING: "bg-amber-100 text-amber-800",
  REFUNDED: "bg-sky-100 text-sky-800",
  CANCELED: "bg-[var(--surface-2)] text-[var(--ink-muted)]",
};

const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm";

export default async function FinancePage({ params }: PageProps<"/[lang]/admin/finance">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const session = await auth();
  if (!session?.user) redirect(`/${lang}/login`);
  if (!isJorge(session)) notFound();

  const [summary, payments, payouts, athletes, coaches] = await Promise.all([
    financeSummary(),
    recentPayments(30),
    recentPayouts(30),
    payableAthletes(),
    payableCoaches(),
  ]);

  const coachLabel = (c: (typeof coaches)[number]) =>
    c.user?.fullName || c.user?.email || c.handle || c.id.slice(0, 8);

  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-16">
      <header>
        <h1 className="text-2xl font-bold">Finance</h1>
        <p className="text-sm text-[var(--ink-muted)] mt-1 max-w-2xl">
          Control money in and money out: record client payments and coach payouts, mark when they’re paid, and see net
          cashflow. The Accountant worker in HQ reads everything here.
        </p>
      </header>

      {/* Summary */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--ink-muted)]">Cashflow</h2>
        {summary.lines.length === 0 ? (
          <Card><p className="text-sm text-[var(--ink-muted)]">No payments or payouts yet. Record your first one below.</p></Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {summary.lines.map((l) => (
              <Card key={l.currency} className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{l.currency}</span>
                  <span className={`text-sm font-semibold ${l.net >= 0 ? "text-emerald-600" : "text-[var(--danger)]"}`}>
                    Net {money(l.net, l.currency)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <span className="text-[var(--ink-muted)]">Received</span><span className="text-right">{money(l.incomeReceived, l.currency)}</span>
                  <span className="text-[var(--ink-muted)]">Outstanding</span><span className="text-right">{money(l.incomeOutstanding, l.currency)}</span>
                  <span className="text-[var(--ink-muted)]">Paid to coaches</span><span className="text-right">{money(l.paidToCoaches, l.currency)}</span>
                  <span className="text-[var(--ink-muted)]">Owed to coaches</span><span className="text-right">{money(l.owedToCoaches, l.currency)}</span>
                </div>
              </Card>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-4 text-xs text-[var(--ink-muted)]">
          <span>Paying clients: <b>{summary.counts.payingClients}</b></span>
          <span>Overdue payments: <b className={summary.counts.overduePayments ? "text-[var(--danger)]" : ""}>{summary.counts.overduePayments}</b></span>
          <span>Overdue payouts: <b className={summary.counts.overduePayouts ? "text-[var(--danger)]" : ""}>{summary.counts.overduePayouts}</b></span>
        </div>
      </section>

      {/* Record forms */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="font-semibold mb-3">+ Money in — client payment</h2>
          <form action={recordClientPayment} className="space-y-2.5">
            <select name="athleteId" required defaultValue="" className={inputCls}>
              <option value="" disabled>Select client…</option>
              {athletes.map((a) => (
                <option key={a.id} value={a.id}>{a.fullName}{a.clientNumber ? ` (#${a.clientNumber})` : ""}</option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <input name="amount" type="number" step="0.01" min="0" required placeholder="Amount" className={`${inputCls} col-span-2`} />
              <input name="currency" defaultValue="QAR" maxLength={3} className={`${inputCls} uppercase`} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select name="status" defaultValue="PAID" className={inputCls}>
                {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input name="method" placeholder="Method (cash, bank…)" className={inputCls} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-[var(--ink-muted)]">Due date<input name="dueAt" type="date" className={inputCls} /></label>
              <label className="text-xs text-[var(--ink-muted)]">Paid date<input name="paidAt" type="date" className={inputCls} /></label>
            </div>
            <input name="reference" placeholder="Reference / invoice #" className={inputCls} />
            <input name="note" placeholder="Note (optional)" className={inputCls} />
            <Button type="submit" size="sm">Record payment</Button>
          </form>
        </Card>

        <Card>
          <h2 className="font-semibold mb-3">− Money out — coach payout</h2>
          {coaches.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">No coach profiles yet.</p>
          ) : (
            <form action={recordCoachPayout} className="space-y-2.5">
              <select name="coachProfileId" required defaultValue="" className={inputCls}>
                <option value="" disabled>Select coach…</option>
                {coaches.map((c) => <option key={c.id} value={c.id}>{coachLabel(c)}</option>)}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <input name="amount" type="number" step="0.01" min="0" required placeholder="Amount" className={`${inputCls} col-span-2`} />
                <input name="currency" defaultValue="QAR" maxLength={3} className={`${inputCls} uppercase`} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select name="status" defaultValue="PENDING" className={inputCls}>
                  {PAYOUT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input name="method" placeholder="Method" className={inputCls} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-[var(--ink-muted)]">Due date<input name="dueAt" type="date" className={inputCls} /></label>
                <label className="text-xs text-[var(--ink-muted)]">Paid date<input name="paidAt" type="date" className={inputCls} /></label>
              </div>
              <input name="reference" placeholder="Reference" className={inputCls} />
              <input name="note" placeholder="Note (optional)" className={inputCls} />
              <Button type="submit" size="sm">Record payout</Button>
            </form>
          )}
        </Card>
      </div>

      {/* Payments table */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--ink-muted)]">Client payments</h2>
        {payments.length === 0 ? (
          <Card><p className="text-sm text-[var(--ink-muted)]">None yet.</p></Card>
        ) : (
          <div className="space-y-2">
            {payments.map((p) => (
              <Card key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-[8rem] flex-1">
                  <div className="font-medium text-sm">{p.athlete.fullName}{p.athlete.clientNumber ? ` (#${p.athlete.clientNumber})` : ""}</div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    {p.method ?? "—"} · due {fmtDate(p.dueAt)} · paid {fmtDate(p.paidAt)}{p.reference ? ` · ${p.reference}` : ""}
                  </div>
                </div>
                <div className="font-semibold text-sm">{money(Number(p.amount), p.currency)}</div>
                <span className={`text-[11px] rounded-full px-2 py-0.5 ${statusCls[p.status]}`}>{p.status}</span>
                <form action={setPaymentStatus} className="flex items-center gap-1">
                  <input type="hidden" name="id" value={p.id} />
                  <select name="status" defaultValue={p.status} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs">
                    {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <button type="submit" className="text-xs underline underline-offset-2">set</button>
                </form>
                <form action={deletePayment}>
                  <input type="hidden" name="id" value={p.id} />
                  <button type="submit" className="text-xs text-[var(--danger)] hover:underline">delete</button>
                </form>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Payouts table */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--ink-muted)]">Coach payouts</h2>
        {payouts.length === 0 ? (
          <Card><p className="text-sm text-[var(--ink-muted)]">None yet.</p></Card>
        ) : (
          <div className="space-y-2">
            {payouts.map((p) => (
              <Card key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-[8rem] flex-1">
                  <div className="font-medium text-sm">{p.coachProfile.user?.fullName || p.coachProfile.user?.email || p.coachProfileId.slice(0, 8)}</div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    {p.method ?? "—"} · due {fmtDate(p.dueAt)} · paid {fmtDate(p.paidAt)}{p.reference ? ` · ${p.reference}` : ""}
                  </div>
                </div>
                <div className="font-semibold text-sm">{money(Number(p.amount), p.currency)}</div>
                <span className={`text-[11px] rounded-full px-2 py-0.5 ${statusCls[p.status]}`}>{p.status}</span>
                <form action={setPayoutStatus} className="flex items-center gap-1">
                  <input type="hidden" name="id" value={p.id} />
                  <select name="status" defaultValue={p.status} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs">
                    {PAYOUT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <button type="submit" className="text-xs underline underline-offset-2">set</button>
                </form>
                <form action={deletePayout}>
                  <input type="hidden" name="id" value={p.id} />
                  <button type="submit" className="text-xs text-[var(--danger)] hover:underline">delete</button>
                </form>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
