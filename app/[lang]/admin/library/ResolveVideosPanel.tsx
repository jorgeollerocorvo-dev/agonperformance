"use client";

import { useRef, useState } from "react";

type BatchResult = {
  total_checked: number;
  resolved: number;
  missed: number;
  remaining: number;
  error?: string;
};

const BATCH_SIZE = 20;

/**
 * Drives the existing /api/admin/resolve-videos endpoint batch-by-batch so a
 * long run (hundreds of movements, ~1s each) never hits a single-request
 * timeout. Stops when nothing new resolves in a batch or the library is fully
 * covered. The endpoint itself only fills movements with no video and never
 * touches videoLocked / already-filled rows.
 */
export default function ResolveVideosPanel({ initialMissing }: { initialMissing: number }) {
  const [running, setRunning] = useState(false);
  const [resolved, setResolved] = useState(0);
  const [missed, setMissed] = useState(0);
  const [remaining, setRemaining] = useState(initialMissing);
  const [log, setLog] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const stop = useRef(false);

  function add(line: string) {
    setLog((l) => [line, ...l].slice(0, 12));
  }

  async function run() {
    setRunning(true);
    setDone(false);
    stop.current = false;
    let totalResolved = 0;
    let totalMissed = 0;

    while (!stop.current) {
      let res: BatchResult;
      try {
        const r = await fetch(`/api/admin/resolve-videos?limit=${BATCH_SIZE}`, { method: "POST" });
        res = await r.json();
        if (!r.ok || res.error) {
          add(`⚠️ ${res.error ?? `HTTP ${r.status}`}`);
          break;
        }
      } catch (e) {
        add(`⚠️ Network error — stopping. ${e instanceof Error ? e.message : ""}`);
        break;
      }

      totalResolved += res.resolved;
      totalMissed += res.missed;
      setResolved(totalResolved);
      setMissed(totalMissed);
      setRemaining(res.remaining);
      add(`Batch: +${res.resolved} found, ${res.missed} not found · ${res.remaining} left`);

      // Stop when the library is covered, or a whole batch found nothing new
      // (the rest can't be auto-resolved right now — reroll them by hand).
      if (res.remaining === 0 || res.total_checked === 0 || res.resolved === 0) break;
    }

    setRunning(false);
    setDone(true);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {!running ? (
          <button
            type="button"
            onClick={run}
            className="rounded-full bg-[var(--primary)] text-white px-4 py-2 text-sm font-semibold hover:opacity-90"
          >
            {done ? "Resolve more" : "Fill missing videos"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => { stop.current = true; }}
            className="rounded-full bg-[var(--danger)] text-white px-4 py-2 text-sm font-semibold hover:opacity-90"
          >
            Stop after this batch
          </button>
        )}
        <div className="text-sm text-[var(--ink-muted)]">
          <span className="font-semibold text-emerald-600">{resolved}</span> found ·{" "}
          <span className="font-semibold">{missed}</span> not found ·{" "}
          <span className="font-semibold">{remaining}</span> still missing
        </div>
      </div>

      {running && (
        <div className="text-xs text-[var(--ink-muted)]">
          Working… this runs ~1 second per movement to stay gentle on YouTube. You can leave the
          page open; it keeps going batch by batch.
        </div>
      )}

      {log.length > 0 && (
        <ul className="text-xs text-[var(--ink-subtle)] space-y-0.5 font-mono bg-[var(--surface-2)] rounded-lg p-3">
          {log.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}

      {done && remaining > 0 && (
        <p className="text-xs text-[var(--ink-muted)]">
          {remaining} movements couldn&apos;t be auto-matched to a clean demo. Open the{" "}
          <span className="font-semibold">movement library</span> and use the reroll / paste-link
          controls to finish those by hand.
        </p>
      )}
    </div>
  );
}
