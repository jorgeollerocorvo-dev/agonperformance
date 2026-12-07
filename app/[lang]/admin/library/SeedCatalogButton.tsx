"use client";

import { useState, useTransition } from "react";
import { seedLibrary, type SeedResult } from "./actions";

/**
 * Runs the additive catalog seed (createMany skipDuplicates). Shows how many
 * brand-new movements were added and the new library total. Safe to click more
 * than once — already-present movements are skipped, nothing is overwritten.
 */
export default function SeedCatalogButton({ catalogSize }: { catalogSize: number }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<SeedResult | null>(null);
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
              setRes(await seedLibrary());
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Failed to seed");
            }
          })
        }
        className="rounded-full bg-[var(--ink)] text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 hover:opacity-90"
      >
        {pending ? "Adding…" : `Add catalog (${catalogSize} movements)`}
      </button>

      {res && (
        <p className="text-sm text-emerald-700">
          ✓ Added {res.inserted} new movement{res.inserted === 1 ? "" : "s"}
          {res.inserted === 0 ? " (all were already in the library)" : ""}. Library now has{" "}
          <span className="font-semibold">{res.totalNow}</span> movements.
        </p>
      )}
      {err && <p className="text-sm text-[var(--danger)]">✕ {err}</p>}
    </div>
  );
}
