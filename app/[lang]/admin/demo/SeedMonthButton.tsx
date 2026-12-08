"use client";

import { useState, useTransition } from "react";
import { seedDemoMonth, type DemoMonthResult } from "./actions";

/**
 * One-click rebuild of the Nature Diet demo program as a full, progressed month.
 * Idempotent — safe to click more than once; it rewrites the same month cleanly.
 */
export default function SeedMonthButton() {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<DemoMonthResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setErr(null);
            try {
              setRes(await seedDemoMonth());
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Failed to build the month");
            }
          })
        }
        className="rounded-full bg-[var(--ink)] text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 hover:opacity-90"
      >
        {pending ? "Building the month…" : "Fill the demo month"}
      </button>

      {res && (
        <p className="text-sm text-emerald-700">
          ✓ Built {res.startDate} → {res.endDate}: {res.totalDays} days
          {" "}({res.trainingDays} training · {res.restDays} rest) across {res.weeks} weeks.
          {" "}Marked <span className="font-semibold">{res.completedDays}</span> past day
          {res.completedDays === 1 ? "" : "s"} complete with logged weights.
        </p>
      )}
      {err && <p className="text-sm text-[var(--danger)]">✕ {err}</p>}
    </div>
  );
}
