"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { NotificationSummary } from "@/lib/coach-notifications";

const LAST_SEEN_KEY = "agon:notifs:lastSeen";
const SEEN_EVENT = "agon:notifs-seen";

function relTime(iso: string): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const min = Math.round((Date.now() - then) / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return "ayer";
  if (d < 7) return `hace ${d} d`;
  return new Date(then).toISOString().slice(0, 10);
}

/**
 * Coach header bell. Line-style bell icon that inherits the header's ink color
 * (so it blends with the rest of the nav), with a small accent badge for unread
 * activity.
 *
 * Interaction: one click opens a compact dropdown with a quick, reduced view of
 * recent client activity; a second click on the bell (while open) — or the
 * "Ver todas" footer / any row — opens the full /coach/notifications screen with
 * the expanded per-movement detail. Opening the dropdown marks everything seen.
 *
 * Unread state is a per-device localStorage marker; every access is guarded so
 * the bell still renders if storage is unavailable.
 */
export default function NotificationBell({
  fullHref,
  summaries,
  lang = "es",
}: {
  fullHref: string;
  summaries: NotificationSummary[];
  lang?: string;
}) {
  const es = lang === "es";
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const recompute = () => {
    try {
      const last = localStorage.getItem(LAST_SEEN_KEY);
      const lastMs = last ? Date.parse(last) : 0;
      setUnread(summaries.filter((s) => Date.parse(s.completedAt) > lastMs).length);
    } catch {
      setUnread(0);
    }
  };

  useEffect(() => {
    recompute();
    window.addEventListener(SEEN_EVENT, recompute);
    window.addEventListener("focus", recompute);
    return () => {
      window.removeEventListener(SEEN_EVENT, recompute);
      window.removeEventListener("focus", recompute);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summaries]);

  // Close on outside click / Escape while open.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const markSeen = () => {
    try {
      localStorage.setItem(LAST_SEEN_KEY, new Date().toISOString());
      window.dispatchEvent(new Event(SEEN_EVENT));
    } catch {
      /* ignore */
    }
    setUnread(0);
  };

  const onBellClick = () => {
    if (open) {
      // Second click → full expanded screen.
      window.location.assign(fullHref);
      return;
    }
    setOpen(true);
    markSeen();
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={onBellClick}
        aria-label={unread > 0 ? (es ? `Notificaciones (${unread} sin ver)` : `Notifications (${unread} unseen)`) : (es ? "Notificaciones" : "Notifications")}
        aria-haspopup="menu"
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] transition-colors"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 grid place-items-center rounded-full bg-[var(--primary)] text-white text-[10px] font-bold leading-none tabular-nums ring-2 ring-[var(--bg)]">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl overflow-hidden z-40"
        >
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border)]">
            <span className="text-sm font-semibold">{es ? "Notificaciones" : "Notifications"}</span>
            <span className="text-xs text-[var(--ink-muted)]">{es ? "últimas" : "latest"} {summaries.length}</span>
          </div>

          {summaries.length === 0 ? (
            <div className="px-4 py-6 text-sm text-[var(--ink-muted)] text-center">{es ? "Sin novedades todavía." : "Nothing new yet."}</div>
          ) : (
            <ul className="max-h-96 overflow-auto divide-y divide-[var(--border)]">
              {summaries.map((s) => (
                <li key={s.id}>
                  <Link
                    href={fullHref}
                    onClick={() => setOpen(false)}
                    className="flex items-start gap-2.5 px-4 py-2.5 hover:bg-[var(--surface-2)]"
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${s.loggedCount > 0 ? "bg-[var(--primary)]" : "bg-[var(--success,#16a34a)]"}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-sm truncate">
                          {s.clientNumber != null && (
                            <span className="text-[var(--ink-muted)] font-bold tabular-nums mr-1">#{s.clientNumber}</span>
                          )}
                          {s.athleteName}
                        </span>
                        <span className="text-[10px] text-[var(--ink-muted)] whitespace-nowrap shrink-0">{relTime(s.completedAt)}</span>
                      </span>
                      <span className="block text-xs text-[var(--ink-muted)] truncate">
                        {s.loggedCount > 0
                          ? (es
                              ? `registró ${s.loggedCount} ejercicio${s.loggedCount === 1 ? "" : "s"}`
                              : `logged ${s.loggedCount} exercise${s.loggedCount === 1 ? "" : "s"}`)
                          : (es ? "completó el entreno" : "completed the workout")}
                        {s.day ? ` · ${s.day}` : ""}
                        {s.intensityFeedback != null ? ` · int ${s.intensityFeedback}/5` : ""}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <Link
            href={fullHref}
            onClick={() => setOpen(false)}
            className="block px-4 py-2.5 text-center text-sm font-semibold text-[var(--primary)] border-t border-[var(--border)] hover:bg-[var(--surface-2)]"
          >
            {es ? "Ver todas" : "View all"} →
          </Link>
        </div>
      )}
    </div>
  );
}
