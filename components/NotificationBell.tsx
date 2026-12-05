"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const LAST_SEEN_KEY = "agon:notifs:lastSeen";
const SEEN_EVENT = "agon:notifs-seen";

/**
 * Coach header bell. The server passes the timestamps of recent client
 * activity; this component compares them against the last-seen marker in
 * localStorage to show an unread badge. Visiting /coach/notifications writes a
 * fresh marker and fires `agon:notifs-seen`, which clears the badge instantly
 * without a full reload (the bell lives in the persistent layout).
 *
 * localStorage is per-device and best-effort — every read/write is guarded so
 * the bell still renders if storage is unavailable.
 */
export default function NotificationBell({ href, timestamps }: { href: string; timestamps: string[] }) {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    const recompute = () => {
      try {
        const last = localStorage.getItem(LAST_SEEN_KEY);
        const lastMs = last ? Date.parse(last) : 0;
        setUnread(timestamps.filter((t) => Date.parse(t) > lastMs).length);
      } catch {
        setUnread(0);
      }
    };
    recompute();
    window.addEventListener(SEEN_EVENT, recompute);
    window.addEventListener("focus", recompute);
    return () => {
      window.removeEventListener(SEEN_EVENT, recompute);
      window.removeEventListener("focus", recompute);
    };
  }, [timestamps]);

  return (
    <Link
      href={href}
      aria-label={unread > 0 ? `Notificaciones (${unread} sin ver)` : "Notificaciones"}
      className="relative inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--surface-2)] text-lg"
    >
      <span aria-hidden="true">🔔</span>
      {unread > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 grid place-items-center rounded-full bg-[var(--danger,#e11d48)] text-white text-[10px] font-bold leading-none tabular-nums">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}
