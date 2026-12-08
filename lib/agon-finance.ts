import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

/**
 * AGON HQ — Finance helpers.
 *
 * Pure read helpers over ClientPayment (money in) and CoachPayout (money out).
 * Amounts never sum across currencies: everything is grouped by currency so a
 * mixed QAR/EUR/BRL ledger stays honest. Mutations live in the admin actions.
 */

const num = (d: Prisma.Decimal | null | undefined): number => (d == null ? 0 : Number(d));

export type CurrencyLine = {
  currency: string;
  incomeReceived: number; // ClientPayment PAID
  incomeOutstanding: number; // ClientPayment PENDING
  paidToCoaches: number; // CoachPayout PAID
  owedToCoaches: number; // CoachPayout PENDING
  net: number; // incomeReceived - paidToCoaches
};

export type FinanceSummary = {
  lines: CurrencyLine[];
  counts: {
    payments: number;
    payouts: number;
    payingClients: number; // distinct athletes with a PAID payment
    overduePayments: number; // PENDING and dueAt in the past
    overduePayouts: number;
  };
};

export async function financeSummary(now: Date = new Date()): Promise<FinanceSummary> {
  const [payGroups, payoutGroups, payments, payouts, payingClientsRows, overduePayments, overduePayouts] =
    await Promise.all([
      prisma.clientPayment.groupBy({ by: ["currency", "status"], _sum: { amount: true } }),
      prisma.coachPayout.groupBy({ by: ["currency", "status"], _sum: { amount: true } }),
      prisma.clientPayment.count(),
      prisma.coachPayout.count(),
      prisma.clientPayment.findMany({ where: { status: "PAID" }, select: { athleteId: true }, distinct: ["athleteId"] }),
      prisma.clientPayment.count({ where: { status: "PENDING", dueAt: { lt: now } } }),
      prisma.coachPayout.count({ where: { status: "PENDING", dueAt: { lt: now } } }),
    ]);

  const map = new Map<string, CurrencyLine>();
  const line = (currency: string): CurrencyLine => {
    let l = map.get(currency);
    if (!l) {
      l = { currency, incomeReceived: 0, incomeOutstanding: 0, paidToCoaches: 0, owedToCoaches: 0, net: 0 };
      map.set(currency, l);
    }
    return l;
  };

  for (const g of payGroups) {
    const l = line(g.currency);
    if (g.status === "PAID") l.incomeReceived += num(g._sum.amount);
    else if (g.status === "PENDING") l.incomeOutstanding += num(g._sum.amount);
  }
  for (const g of payoutGroups) {
    const l = line(g.currency);
    if (g.status === "PAID") l.paidToCoaches += num(g._sum.amount);
    else if (g.status === "PENDING") l.owedToCoaches += num(g._sum.amount);
  }
  for (const l of map.values()) l.net = l.incomeReceived - l.paidToCoaches;

  const lines = [...map.values()].sort((a, b) => b.incomeReceived - a.incomeReceived);

  return {
    lines,
    counts: {
      payments,
      payouts,
      payingClients: payingClientsRows.length,
      overduePayments,
      overduePayouts,
    },
  };
}

export async function recentPayments(take = 25) {
  return prisma.clientPayment.findMany({
    orderBy: { createdAt: "desc" },
    take,
    include: { athlete: { select: { id: true, fullName: true, clientNumber: true } } },
  });
}

export async function recentPayouts(take = 25) {
  return prisma.coachPayout.findMany({
    orderBy: { createdAt: "desc" },
    take,
    include: { coachProfile: { select: { id: true, user: { select: { fullName: true, email: true } } } } },
  });
}

/** Athletes available to attach a payment to (the client roster). */
export async function payableAthletes() {
  return prisma.athlete.findMany({
    orderBy: [{ fullName: "asc" }],
    take: 500,
    select: { id: true, fullName: true, clientNumber: true, email: true },
  });
}

/** Coaches available to attach a payout to. */
export async function payableCoaches() {
  return prisma.coachProfile.findMany({
    orderBy: [{ createdAt: "asc" }],
    take: 200,
    select: { id: true, handle: true, user: { select: { fullName: true, email: true } } },
  });
}

/** Markdown cashflow report used by the Accountant worker. */
export function financeReportMarkdown(s: FinanceSummary, now: Date = new Date()): string {
  const money = (n: number, c: string) =>
    `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`;
  const lines: string[] = [];
  lines.push(`# Accountant report — ${now.toISOString().slice(0, 10)}`);
  lines.push("");
  if (s.lines.length === 0) {
    lines.push("No payments or payouts recorded yet. Once you log client payments and coach payouts on the Finance page, this report fills in automatically.");
  } else {
    lines.push("## Cashflow by currency");
    for (const l of s.lines) {
      lines.push(`**${l.currency}**`);
      lines.push(`- Income received: ${money(l.incomeReceived, l.currency)}`);
      lines.push(`- Outstanding (awaiting client payment): ${money(l.incomeOutstanding, l.currency)}`);
      lines.push(`- Paid to coaches: ${money(l.paidToCoaches, l.currency)}`);
      lines.push(`- Owed to coaches: ${money(l.owedToCoaches, l.currency)}`);
      lines.push(`- Net (received − paid out): ${money(l.net, l.currency)}`);
      lines.push("");
    }
  }
  lines.push("## Attention");
  lines.push(`- Overdue client payments (past due, unpaid): ${s.counts.overduePayments}`);
  lines.push(`- Overdue coach payouts (past due, unpaid): ${s.counts.overduePayouts}`);
  lines.push(`- Paying clients to date: ${s.counts.payingClients}`);
  lines.push(`- Total payment records: ${s.counts.payments} · payout records: ${s.counts.payouts}`);
  return lines.join("\n");
}
