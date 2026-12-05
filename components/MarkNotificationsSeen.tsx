"use client";

import { useEffect } from "react";

const LAST_SEEN_KEY = "agon:notifs:lastSeen";
const SEEN_EVENT = "agon:notifs-seen";

/**
 * Mounted on the notifications page. Records "now" as the last-seen marker and
 * tells the header bell (via a window event) to clear its unread badge. Guarded
 * so a storage failure is a no-op, never a crash.
 */
export default function MarkNotificationsSeen() {
  useEffect(() => {
    try {
      localStorage.setItem(LAST_SEEN_KEY, new Date().toISOString());
      window.dispatchEvent(new Event(SEEN_EVENT));
    } catch {
      /* storage unavailable — badge just won't persist; page still works */
    }
  }, []);
  return null;
}
