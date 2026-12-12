"use client";

import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { useMemo, useState } from "react";

type Metric = "time" | "weight" | "reps";

type Point = {
  date: string;
  weightKg?: number;
  timeSec?: number;
  reps?: number;
  raw?: string;
};

type Series = {
  key: string;
  label: string;
  isBenchmark: boolean;
  category: string;
  metric: Metric;
  points: Point[];
  best: Point | null;
};

type Lang = "es" | "en" | string;

/** Days within which a record counts as "recent" → gets the New PR badge. */
const RECENT_DAYS = 21;

/**
 * Per-athlete records + evolution board.
 *
 * Reads as a scannable PR board first (current record, how far they've come,
 * recency), with the full history chart revealed on demand. One recharts
 * instance at most is mounted (only the expanded tile), so a roster with
 * dozens of movements still opens fast (STANDARDS #2).
 */
export default function EvolutionChart({ series, lang = "en" }: { series: Series[]; lang?: Lang }) {
  const t = dict(lang);
  const categories = useMemo(
    () => Array.from(new Set(series.map((s) => (s.isBenchmark ? s.category : "custom")))),
    [series],
  );
  const [tab, setTab] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"recent" | "progress" | "az">("recent");

  // Enrich each series with derived record stats once.
  const enriched = useMemo(() => series.map((s) => enrich(s)), [series]);

  const recentPRs = enriched.filter((e) => e.isRecentPR).length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = enriched.filter((e) => {
      const inTab = tab === "all" || (e.series.isBenchmark ? e.series.category === tab : tab === "custom");
      const inQuery = !q || e.series.label.toLowerCase().includes(q);
      return inTab && inQuery;
    });
    list = list.slice().sort((a, b) => {
      if (sort === "az") return a.series.label.localeCompare(b.series.label);
      if (sort === "progress") return (b.progressPct ?? -1) - (a.progressPct ?? -1);
      // recent: most recently updated first
      return (b.latestDate ?? "").localeCompare(a.latestDate ?? "");
    });
    return list;
  }, [enriched, tab, query, sort]);

  if (series.length === 0) {
    return (
      <div className="text-sm text-[var(--ink-muted)] p-4 rounded-xl bg-[var(--surface-2)]/60 text-center">
        {t.empty}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-muted)]">
        <span>
          <span className="font-bold text-[var(--ink)]">{series.length}</span> {t.movements}
        </span>
        {recentPRs > 0 && (
          <span className="inline-flex items-center gap-1 text-[var(--success)] font-semibold">
            <TrophyIcon /> {recentPRs} {recentPRs === 1 ? t.recentPR : t.recentPRs}
          </span>
        )}
      </div>

      {/* Controls: search + sort */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <SearchIcon />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.search}
            className="w-full pl-8 pr-3 py-1.5 text-sm rounded-full border border-[var(--border)] bg-white focus:outline-none focus:border-[var(--primary)]"
          />
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
          <label htmlFor="evo-sort" className="sr-only">{t.sortBy}</label>
          <span className="hidden sm:inline">{t.sortBy}</span>
          <select
            id="evo-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            className="py-1.5 px-2 rounded-full border border-[var(--border)] bg-white text-[var(--ink)] focus:outline-none focus:border-[var(--primary)]"
          >
            <option value="recent">{t.sortRecent}</option>
            <option value="progress">{t.sortProgress}</option>
            <option value="az">{t.sortAZ}</option>
          </select>
        </div>
      </div>

      {/* Category tabs */}
      <div className="flex gap-2 flex-wrap">
        {(["all", ...categories] as string[]).map((c) => {
          const count =
            c === "all"
              ? series.length
              : series.filter((s) => (s.isBenchmark ? s.category === c : c === "custom")).length;
          if (count === 0) return null;
          return (
            <button
              key={c}
              type="button"
              onClick={() => setTab(c)}
              className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                tab === c
                  ? "bg-[var(--ink)] text-white border-[var(--ink)]"
                  : "bg-white border-[var(--border)] hover:border-[var(--ink-muted)]"
              }`}
            >
              {catLabel(c, t)} ({count})
            </button>
          );
        })}
      </div>

      {/* Record tiles */}
      {visible.length === 0 ? (
        <div className="text-sm text-[var(--ink-muted)] p-4 rounded-xl bg-[var(--surface-2)]/60 text-center">
          {t.noMatch}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
          {visible.map((e) => (
            <RecordTile key={e.series.key} e={e} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Record tile                                                         */
/* ------------------------------------------------------------------ */

function RecordTile({ e, t }: { e: Enriched; t: Dict }) {
  const [open, setOpen] = useState(false);
  const s = e.series;
  const panelId = `evo-panel-${s.key.replace(/[^a-z0-9]/gi, "-")}`;

  return (
    <div
      className={`relative rounded-xl border bg-[var(--surface)] overflow-hidden transition-shadow hover:shadow-md ${
        e.isRecentPR ? "border-[var(--success)]/60" : "border-[var(--border)]"
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className="w-full text-left p-3 space-y-2 cursor-pointer"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-semibold text-sm truncate flex items-center gap-1.5">
              {s.label}
              {s.isBenchmark && (
                <span className="text-[0.6rem] uppercase tracking-wide text-[var(--primary)] bg-[var(--primary-soft)] px-1.5 py-0.5 rounded">
                  {t.benchmark}
                </span>
              )}
            </div>
            <div className="text-[0.65rem] text-[var(--ink-subtle)]">
              {s.points.length} {s.points.length === 1 ? t.entry : t.entries}
              {e.bestDate && ` · ${t.setOn} ${e.bestDate}`}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[0.6rem] uppercase tracking-wide text-[var(--ink-muted)]">
              {s.metric === "time" ? t.best : t.pr}
            </div>
            <div className="text-lg font-extrabold leading-none text-[var(--primary)]">{e.bestFormatted}</div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <Sparkline e={e} />
          <div className="flex flex-col items-end gap-1 shrink-0">
            {e.isRecentPR && (
              <span className="inline-flex items-center gap-1 text-[0.6rem] font-bold text-[var(--success)] bg-[var(--success-soft)] px-1.5 py-0.5 rounded-full">
                <TrophyIcon /> {t.newPR}
              </span>
            )}
            {e.progressLabel && (
              <span
                className={`text-[0.65rem] font-semibold ${
                  e.progressPositive ? "text-[var(--success)]" : "text-[var(--ink-muted)]"
                }`}
                title={t.sinceStart}
              >
                {e.progressLabel}
              </span>
            )}
          </div>
        </div>
      </button>

      {open && (
        <div id={panelId} className="border-t border-[var(--border)] p-3 space-y-3 bg-[var(--surface-2)]/40">
          {e.chartData.length > 1 ? (
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={e.chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={(d: string) => d.slice(5)} />
                  <YAxis
                    tick={{ fontSize: 9 }}
                    tickFormatter={s.metric === "time" ? (v: number) => formatTime(v) : undefined}
                    reversed={s.metric === "time"}
                    domain={["auto", "auto"]}
                  />
                  <Tooltip
                    formatter={(value) =>
                      [s.metric === "time" ? formatTime(Number(value)) : String(value), s.label] as [string, string]
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={s.isBenchmark ? "var(--primary)" : "var(--success)"}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="text-xs text-[var(--ink-muted)]">
              {t.onlyOne} ({s.points[0]?.date}).
            </div>
          )}

          {/* History list */}
          <div>
            <div className="text-[0.65rem] uppercase tracking-wide text-[var(--ink-muted)] mb-1">{t.history}</div>
            <ul className="space-y-0.5 max-h-40 overflow-auto">
              {s.points
                .slice()
                .reverse()
                .map((p, i) => {
                  const v = valueOf(p, s.metric);
                  const isBest = e.bestKey === pointKey(p);
                  return (
                    <li
                      key={`${p.date}-${i}`}
                      className="flex items-center justify-between text-xs py-0.5 border-b border-[var(--border)]/50 last:border-0"
                    >
                      <span className="text-[var(--ink-muted)]">{p.date}</span>
                      <span className="font-medium flex items-center gap-1.5">
                        {p.raw && p.raw !== formatValue(v, s.metric) ? (
                          <span className="text-[var(--ink-subtle)]">{p.raw}</span>
                        ) : null}
                        <span className={isBest ? "text-[var(--primary)] font-bold" : ""}>
                          {formatValue(v, s.metric)}
                        </span>
                        {isBest && <TrophyIcon />}
                      </span>
                    </li>
                  );
                })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Inline SVG sparkline — cheap, no recharts per tile                  */
/* ------------------------------------------------------------------ */

function Sparkline({ e }: { e: Enriched }) {
  const vals = e.chartData.map((d) => d.value as number).filter((v) => typeof v === "number" && !Number.isNaN(v));
  if (vals.length < 2) {
    return <div className="h-8 flex-1 text-[0.65rem] text-[var(--ink-subtle)] self-end">—</div>;
  }
  const w = 120;
  const h = 32;
  const pad = 3;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const stepX = (w - pad * 2) / (vals.length - 1);
  const pts = vals.map((v, i) => {
    const x = pad + i * stepX;
    const y = pad + (h - pad * 2) * (1 - (v - min) / span);
    return [x, y] as const;
  });
  const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const areaD = `${d} L${pts[pts.length - 1][0].toFixed(1)},${h - pad} L${pts[0][0].toFixed(1)},${h - pad} Z`;
  const stroke = e.series.isBenchmark ? "var(--primary)" : "var(--success)";
  const last = pts[pts.length - 1];
  const bestPt = e.bestIndex != null ? pts[e.bestIndex] : null;

  return (
    <svg
      width="100%"
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="flex-1 min-w-0 overflow-visible"
      role="img"
      aria-hidden="true"
      preserveAspectRatio="none"
    >
      <path d={areaD} fill={stroke} opacity={0.08} />
      <path d={d} fill="none" stroke={stroke} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      {bestPt && <circle cx={bestPt[0]} cy={bestPt[1]} r={2.5} fill="var(--warn)" stroke="white" strokeWidth={1} />}
      <circle cx={last[0]} cy={last[1]} r={2} fill={stroke} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Derivation                                                          */
/* ------------------------------------------------------------------ */

type ChartDatum = { date: string; value: number | undefined };

type Enriched = {
  series: Series;
  bestFormatted: string;
  bestDate: string | null;
  bestKey: string | null;
  bestIndex: number | null;
  latestDate: string | null;
  isRecentPR: boolean;
  progressLabel: string | null;
  progressPositive: boolean;
  progressPct: number | null;
  chartData: ChartDatum[];
};

function enrich(s: Series): Enriched {
  const chartData: ChartDatum[] = s.points.map((p) => ({ date: p.date, value: valueOf(p, s.metric) }));
  const best = s.best;
  const bestDate = best?.date ?? null;
  const bestKey = best ? pointKey(best) : null;
  const bestIndex = best ? s.points.findIndex((p) => pointKey(p) === bestKey) : -1;
  const latestDate = s.points.length ? s.points[s.points.length - 1].date : null;

  // Recency: best set within RECENT_DAYS of today.
  let isRecentPR = false;
  if (bestDate) {
    const days = daysAgo(bestDate);
    isRecentPR = days != null && days <= RECENT_DAYS;
  }

  // Progress since the first recorded entry → current record.
  let progressLabel: string | null = null;
  let progressPositive = false;
  let progressPct: number | null = null;
  if (s.points.length > 1 && best) {
    const first = s.points[0];
    const fv = valueOf(first, s.metric);
    const bv = valueOf(best, s.metric);
    if (fv != null && bv != null && fv !== 0) {
      if (s.metric === "time") {
        const saved = fv - bv; // seconds faster
        if (saved > 0.5) {
          progressPositive = true;
          progressPct = (saved / fv) * 100;
          progressLabel = `−${formatTime(saved)}`;
        }
      } else {
        const gain = bv - fv;
        if (gain > 0) {
          progressPositive = true;
          progressPct = (gain / fv) * 100;
          progressLabel = `+${formatValue(gain, s.metric)}`;
        }
      }
    }
  }

  return {
    series: s,
    bestFormatted: best ? formatValue(valueOf(best, s.metric), s.metric) : "—",
    bestDate,
    bestKey,
    bestIndex: bestIndex != null && bestIndex >= 0 ? bestIndex : null,
    latestDate,
    isRecentPR,
    progressLabel,
    progressPositive,
    progressPct,
    chartData,
  };
}

function valueOf(p: Point, metric: Metric): number | undefined {
  return metric === "weight" ? p.weightKg : metric === "time" ? p.timeSec : p.reps;
}

function pointKey(p: Point): string {
  return `${p.date}|${p.weightKg ?? ""}|${p.timeSec ?? ""}|${p.reps ?? ""}`;
}

function daysAgo(date: string): number | null {
  const then = new Date(date + "T00:00:00");
  if (Number.isNaN(then.getTime())) return null;
  const now = new Date();
  return Math.floor((now.getTime() - then.getTime()) / 86_400_000);
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

function formatValue(v: number | undefined, metric: Metric): string {
  if (v == null || Number.isNaN(v)) return "—";
  if (metric === "time") return formatTime(v);
  if (metric === "weight") return `${trimNum(v)} kg`;
  return `${trimNum(v)}`;
}

function trimNum(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function formatTime(sec: number | null | undefined): string {
  if (sec == null || Number.isNaN(sec)) return "—";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/* ------------------------------------------------------------------ */
/* Icons (inline, line-style, token-colored)                           */
/* ------------------------------------------------------------------ */

function TrophyIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3-3" strokeLinecap="round" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* i18n                                                                */
/* ------------------------------------------------------------------ */

type Dict = ReturnType<typeof dict>;

function dict(lang: Lang) {
  const en = {
    empty: "No records yet. Weights and times logged in sessions will show up here.",
    noMatch: "No movements match your search.",
    movements: "movements tracked",
    recentPR: "recent PR",
    recentPRs: "recent PRs",
    search: "Search a movement…",
    sortBy: "Sort:",
    sortRecent: "Recent",
    sortProgress: "Best progress",
    sortAZ: "A–Z",
    pr: "PR",
    best: "Best",
    newPR: "New PR",
    sinceStart: "Progress since your first entry",
    benchmark: "WOD",
    entry: "entry",
    entries: "entries",
    setOn: "set",
    onlyOne: "Only 1 entry so far",
    history: "History",
    all: "All",
    girls: "The Girls",
    heroes: "Heroes",
    lifts: "Lifts (PR)",
    cardio: "Cardio",
    gymnastics: "Gymnastics",
    custom: "Other",
  };
  const es = {
    empty: "Aún no hay registros. Cuando el atleta anote pesos o tiempos en sus sesiones aparecerán aquí.",
    noMatch: "Ningún movimiento coincide con la búsqueda.",
    movements: "movimientos registrados",
    recentPR: "PR reciente",
    recentPRs: "PRs recientes",
    search: "Busca un movimiento…",
    sortBy: "Ordenar:",
    sortRecent: "Reciente",
    sortProgress: "Mejor progreso",
    sortAZ: "A–Z",
    pr: "PR",
    best: "Mejor",
    newPR: "¡Nuevo PR!",
    sinceStart: "Progreso desde tu primera entrada",
    benchmark: "WOD",
    entry: "entrada",
    entries: "entradas",
    setOn: "logrado el",
    onlyOne: "Solo 1 entrada por ahora",
    history: "Historial",
    all: "Todos",
    girls: "The Girls",
    heroes: "Heroes",
    lifts: "Lifts (PR)",
    cardio: "Cardio",
    gymnastics: "Gimnasia",
    custom: "Otros",
  };
  // English is the default; Spanish only for "es". Arabic (and anything else)
  // falls back to English, matching the app-wide i18n convention.
  return lang === "es" ? es : en;
}

function catLabel(c: string, t: Dict): string {
  return (
    {
      all: t.all,
      girls: t.girls,
      heroes: t.heroes,
      lifts: t.lifts,
      cardio: t.cardio,
      gymnastics: t.gymnastics,
      custom: t.custom,
    } as Record<string, string>
  )[c] ?? c;
}
