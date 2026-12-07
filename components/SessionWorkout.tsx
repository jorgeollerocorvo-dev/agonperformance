"use client";

import { useMemo, useState, useTransition } from "react";
import confetti from "canvas-confetti";
import { saveActuals } from "@/app/[lang]/athlete/session/[id]/actions";
import { parseLoadKg } from "@/lib/crossfit-benchmarks";
import MovementVideoPreview from "@/components/MovementVideoPreview";

export type WorkoutMovement = {
  id: string;
  blockCode: string;
  idx: number;
  name: string;
  prescription: string;
  prescribedLoad: string | null;
  prescribedReps: string | null;
  previousBestKg: number | null;
  videoUrl: string | null;
  coachNotes: string | null;
};

export type WorkoutBlock = {
  id: string;
  blockCode: string;
  label: string | null;
  format: string | null;
  movements: WorkoutMovement[];
};

type ActualsMap = Record<string, { load?: string; reps?: string; time?: string; notes?: string }>;

const LABELS = {
  en: { did: "What you did", weight: "Weight", reps: "Reps", time: "Time", last: "Last time", logged: "logged", save: "Save my results", saving: "Saving…", saved: "Saved", pr: "New PR!", notes: "Notes (optional)", watch: "Watch demo", volume: "volume" },
  es: { did: "Lo que has hecho", weight: "Peso", reps: "Reps", time: "Tiempo", last: "Última vez", logged: "registrados", save: "Guardar lo hecho", saving: "Guardando…", saved: "Guardado", pr: "¡Nuevo PR!", notes: "Notas (opcional)", watch: "Ver demo", volume: "volumen" },
  ar: { did: "ما قمت به", weight: "الوزن", reps: "التكرارات", time: "الوقت", last: "آخر مرة", logged: "مُسجّل", save: "احفظ النتائج", saving: "جارٍ الحفظ…", saved: "تم الحفظ", pr: "رقم قياسي جديد!", notes: "ملاحظات (اختياري)", watch: "شاهد العرض", volume: "الحجم" },
} as const;

/**
 * Unified client workout view. One card per exercise — demo video (small,
 * tap-to-expand), the coach's prescription, the athlete's inline log, and a
 * "last time" reference — so the athlete scrolls once and logs in place.
 * Replaces the old split of big video cards up top + a duplicate actuals
 * form at the bottom.
 */
export default function SessionWorkout({
  sessionId,
  lang,
  blocks,
  initialActuals,
}: {
  sessionId: string;
  lang: string;
  blocks: WorkoutBlock[];
  initialActuals: ActualsMap;
}) {
  const t = LABELS[(lang as keyof typeof LABELS)] ?? LABELS.en;
  const [actuals, setActuals] = useState<ActualsMap>(initialActuals);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const [newPRs, setNewPRs] = useState<{ name: string; from: number | null; to: number }[]>([]);

  const allMovements = useMemo(() => blocks.flatMap((b) => b.movements), [blocks]);
  // The first movement that actually has a video — it auto-starts (muted) on
  // load. All other videos stay one-tap. See STANDARD #2's documented exception.
  const firstVideoId = useMemo(
    () => allMovements.find((m) => m.videoUrl)?.id ?? null,
    [allMovements],
  );

  const update = (id: string, field: "load" | "reps" | "time" | "notes", val: string) => {
    setActuals((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), [field]: val } }));
    setSaved(false);
  };

  // Progress + volume for the sticky summary bar.
  const { loggedCount, totalVolume } = useMemo(() => {
    let loggedCount = 0;
    let totalVolume = 0;
    for (const m of allMovements) {
      const a = actuals[m.id];
      if (a && (a.load || a.reps || a.time)) loggedCount++;
      const kg = a?.load ? parseLoadKg(a.load) : null;
      const reps = a?.reps ? parseInt(a.reps, 10) : NaN;
      if (kg != null && !isNaN(reps)) totalVolume += kg * reps;
    }
    return { loggedCount, totalVolume };
  }, [actuals, allMovements]);

  function detectPRs() {
    const prs: { name: string; from: number | null; to: number }[] = [];
    for (const m of allMovements) {
      const a = actuals[m.id];
      if (!a?.load) continue;
      const kg = parseLoadKg(a.load);
      if (kg == null) continue;
      const prev = m.previousBestKg ?? null;
      if (prev == null || kg > prev) prs.push({ name: m.name, from: prev, to: kg });
    }
    return prs;
  }

  function submit() {
    const prs = detectPRs();
    const fd = new FormData();
    fd.set("sessionId", sessionId);
    fd.set("lang", lang);
    for (const m of allMovements) {
      const a = actuals[m.id];
      if (!a) continue;
      if (a.load != null) fd.set(`actual.${m.id}.load`, a.load);
      if (a.reps != null) fd.set(`actual.${m.id}.reps`, a.reps);
      if (a.time != null) fd.set(`actual.${m.id}.time`, a.time);
      if (a.notes != null) fd.set(`actual.${m.id}.notes`, a.notes);
    }
    start(async () => {
      try {
        await saveActuals(fd);
        setSaved(true);
        setNewPRs(prs);
        if (prs.length > 0) {
          confetti({ particleCount: 120, spread: 90, origin: { y: 0.75 }, scalar: 0.95 });
          setTimeout(() => confetti({ particleCount: 60, spread: 60, origin: { y: 0.75 }, scalar: 0.85 }), 180);
        }
      } catch (err) {
        // Re-throw Next's redirect — it's the success path, not a failure.
        const digest = (err as { digest?: string } | null)?.digest;
        if (typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest === "NEXT_NOT_FOUND")) {
          throw err;
        }
      }
    });
  }

  return (
    <div className="space-y-5 pb-24">
      {newPRs.length > 0 && (
        <div className="rounded-xl bg-gradient-to-br from-amber-50 to-orange-100 border border-amber-200 p-3">
          <div className="text-sm font-bold text-amber-900 mb-1">🎉 {t.pr}</div>
          <ul className="text-xs text-amber-900 space-y-0.5">
            {newPRs.map((p) => (
              <li key={p.name}>
                <span className="font-semibold">{p.name}</span>:{" "}
                {p.from != null ? `${p.from.toFixed(1)} → ` : ""}
                {p.to.toFixed(1)} kg
              </li>
            ))}
          </ul>
        </div>
      )}

      {blocks.map((b) => (
        <section key={b.id} className="space-y-3">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="w-7 h-7 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] grid place-items-center text-sm font-bold shrink-0">
              {b.blockCode}
            </span>
            {b.label && <span className="font-semibold">{b.label}</span>}
            {b.format && <span className="text-xs text-[var(--ink-muted)]">{b.format}</span>}
          </div>

          <ul className="space-y-3">
            {b.movements.map((m) => {
              const a = actuals[m.id] ?? {};
              const touched = !!(a.load || a.reps || a.time || a.notes);
              return (
                <li
                  key={m.id}
                  className={`rounded-2xl border bg-white p-3 sm:p-4 transition-colors ${
                    touched ? "border-[var(--primary)]/40 bg-[var(--primary-soft)]/20" : "border-[var(--border)]"
                  }`}
                >
                  {/* Title row */}
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-bold text-[var(--ink-subtle)] shrink-0">{m.blockCode}{m.idx + 1}</span>
                    <span className="font-semibold flex-1 leading-tight">{m.name}</span>
                    {m.previousBestKg != null && (
                      <span className="text-[0.7rem] text-[var(--ink-muted)] whitespace-nowrap">
                        {t.last}: <span className="font-semibold text-[var(--ink)]">{m.previousBestKg} kg</span>
                      </span>
                    )}
                  </div>
                  {m.prescription && <div className="text-sm text-[var(--ink-muted)] mt-0.5">{m.prescription}</div>}

                  {/* Small video + inline log side by side on wider screens */}
                  <div className="mt-3 flex flex-col sm:flex-row gap-3">
                    <div className="shrink-0">
                      <MovementVideoPreview url={m.videoUrl} name={m.name} ctaLabel={t.watch} compact autoStart={m.id === firstVideoId} />
                    </div>
                    <div className="flex-1 grid grid-cols-3 gap-2">
                      <label className="text-xs">
                        <span className="block text-[var(--ink-muted)] mb-0.5">{t.weight}</span>
                        <input
                          inputMode="decimal"
                          value={a.load ?? ""}
                          onChange={(e) => update(m.id, "load", e.target.value)}
                          placeholder={m.prescribedLoad ?? "kg"}
                          className={inputCls}
                        />
                      </label>
                      <label className="text-xs">
                        <span className="block text-[var(--ink-muted)] mb-0.5">{t.reps}</span>
                        <input
                          inputMode="numeric"
                          value={a.reps ?? ""}
                          onChange={(e) => update(m.id, "reps", e.target.value)}
                          placeholder={m.prescribedReps ?? "x"}
                          className={inputCls}
                        />
                      </label>
                      <label className="text-xs">
                        <span className="block text-[var(--ink-muted)] mb-0.5">{t.time}</span>
                        <input
                          value={a.time ?? ""}
                          onChange={(e) => update(m.id, "time", e.target.value)}
                          placeholder="mm:ss"
                          className={inputCls}
                        />
                      </label>
                    </div>
                  </div>

                  {m.coachNotes && (
                    <div className="text-xs text-[var(--ink-subtle)] italic mt-2">{m.coachNotes}</div>
                  )}
                  {touched && (
                    <input
                      value={a.notes ?? ""}
                      onChange={(e) => update(m.id, "notes", e.target.value)}
                      placeholder={t.notes}
                      className={`${inputCls} w-full mt-2`}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {/* Sticky summary + save bar */}
      <div className="sticky bottom-3 z-10">
        <div className="mx-auto max-w-md rounded-full border border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur shadow-lg px-4 py-2 flex items-center gap-3">
          <div className="flex-1 text-xs text-[var(--ink-muted)] leading-tight">
            <span className="font-semibold text-[var(--ink)]">{loggedCount}/{allMovements.length}</span> {t.logged}
            {totalVolume > 0 && <> · {Math.round(totalVolume).toLocaleString()} kg {t.volume}</>}
          </div>
          {saved && <span className="text-xs text-emerald-600 shrink-0">✓ {t.saved}</span>}
          <button
            type="button"
            onClick={submit}
            disabled={pending}
            className="rounded-full bg-[var(--ink)] text-[var(--bg)] px-4 py-1.5 text-sm font-semibold disabled:opacity-50 shrink-0"
          >
            {pending ? t.saving : t.save}
          </button>
        </div>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm outline-none focus:border-[var(--primary)]";
