"use client";

/**
 * Athlete-side movement video preview.
 *
 * Standard #2: videos DO NOT autoplay. The default state is a static YouTube
 * thumbnail with a play button overlay. The iframe is only mounted when the
 * athlete taps/clicks the thumbnail. This keeps the calendar + session views
 * instant on load (no third-party JS, no network beyond a single image) and
 * stops N videos playing when the page has multiple exercises.
 *
 * Scroll performance: 100% static markup until a click. No IntersectionObserver,
 * no auto-mount.
 */

import { useState } from "react";
import { ytEmbed, ytSearchUrl } from "@/lib/youtube";

function ytId(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be") return u.pathname.slice(1);
    if (u.hostname.endsWith("youtube.com")) {
      const v = u.searchParams.get("v");
      if (v) return v;
      if (u.pathname.startsWith("/shorts/")) return u.pathname.split("/")[2] ?? null;
      if (u.pathname.startsWith("/embed/")) return u.pathname.split("/")[2] ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

export default function MovementVideoPreview({
  url,
  name,
  ctaLabel,
  compact = false,
  autoStart = false,
}: {
  url?: string | null;
  name: string;
  ctaLabel: string;
  /** Small inline thumbnail (client workout card) instead of a big hero. */
  compact?: boolean;
  /**
   * Mount the player (muted) on load instead of waiting for a click. Used for
   * the FIRST video of a session only — see STANDARD #2's documented exception.
   * Muted is required: browsers block autoplay that has sound.
   */
  autoStart?: boolean;
}) {
  const embedUrl = ytEmbed(url);
  const videoId = ytId(url);
  const [playing, setPlaying] = useState(autoStart);
  const sizeCls = compact ? "max-w-[11rem]" : "max-w-2xl";

  // No specific YouTube video URL → gradient placeholder that links to YT search.
  if (!embedUrl) {
    const searchUrl = ytSearchUrl(name);
    return (
      <a
        href={searchUrl}
        target="_blank"
        rel="noreferrer"
        className={`group relative block aspect-video ${sizeCls} rounded-xl overflow-hidden border border-[var(--border)] bg-gradient-to-br from-[var(--ink)] to-[var(--accent-purple)]`}
      >
        <div className={`absolute inset-0 flex items-end justify-start text-white ${compact ? "p-2" : "p-4 sm:p-5"}`}>
          <div>
            {!compact && <div className="text-xs uppercase tracking-wider text-white/70">{ctaLabel}</div>}
            <div className={`font-bold drop-shadow ${compact ? "text-xs" : "text-base sm:text-lg"}`}>
              {compact ? ctaLabel : name}
            </div>
          </div>
        </div>
        <div className="absolute inset-0 grid place-items-center">
          <div className={`rounded-xl bg-red-600/90 group-hover:bg-red-600 grid place-items-center shadow-lg transition ${compact ? "w-10 h-7" : "w-14 h-10 sm:w-16 sm:h-11"}`}>
            <svg viewBox="0 0 24 24" fill="white" className={compact ? "w-4 h-4" : "w-5 h-5 sm:w-6 sm:h-6"}>
              <path d="M8 5v14l11-7z" />
            </svg>
          </div>
        </div>
      </a>
    );
  }

  const thumb = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null;

  if (playing) {
    // autoplay=1 ONLY here (after a click, or autoStart for the first video).
    // mute=1 is required so the browser actually starts it on a single tap
    // instead of showing YouTube's own play button (the old "2 clicks" bug);
    // it also keeps things quiet per standard #2. playsinline=1 prevents iOS
    // from hijacking into fullscreen. ytEmbed itself never includes autoplay.
    const url = `${embedUrl}${embedUrl.includes("?") ? "&" : "?"}autoplay=1&mute=1&playsinline=1`;
    return (
      <div className={`relative aspect-video ${compact ? "max-w-md" : "max-w-2xl"} rounded-xl overflow-hidden bg-black`}>
        <iframe
          src={url}
          className="absolute inset-0 w-full h-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          loading="lazy"
        />
        {compact && (
          <button
            type="button"
            onClick={() => setPlaying(false)}
            aria-label="Close video"
            className="absolute top-1 right-1 w-7 h-7 grid place-items-center rounded-full bg-black/70 text-white text-base hover:bg-black"
          >
            ×
          </button>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      className={`relative aspect-video ${sizeCls} rounded-xl overflow-hidden bg-black block w-full group`}
      aria-label={`Play ${name}`}
    >
      {thumb && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumb}
          alt={name}
          className="absolute inset-0 w-full h-full object-cover"
          loading="lazy"
        />
      )}
      <div className="absolute inset-0 grid place-items-center bg-black/10 group-hover:bg-black/0 transition">
        <div className={`rounded-xl bg-red-600/90 group-hover:bg-red-600 grid place-items-center shadow-lg transition ${compact ? "w-10 h-7" : "w-14 h-10 sm:w-16 sm:h-11"}`}>
          <svg viewBox="0 0 24 24" fill="white" className={compact ? "w-4 h-4" : "w-5 h-5 sm:w-6 sm:h-6"}>
            <path d="M8 5v14l11-7z" />
          </svg>
        </div>
      </div>
    </button>
  );
}
