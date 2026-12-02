"use client";

import { useMemo, useState, useTransition, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveProgram, type EditorProgram, type EditorDay, type EditorBlock, type EditorMovement } from "./actions";
import { getDayNameFromDateString } from "@/lib/day-utils";
import MovementNameInput from "@/components/MovementNameInput";
import CopyDayToAthleteButton from "@/components/CopyDayToAthleteButton";
import CoachMovementVideoThumb from "@/components/CoachMovementVideoThumb";

type Dict = {
  save: string;
  saved: string;
  addBlock: string;
  addMovement: string;
  addWeek: string;
  duplicateDay: string;
  clear: string;
  findVideo: string;
  notes: string;
  reps: string;
  sets: string;
  load: string;
  rest: string;
  movementName: string;
  blockLabel: string;
  blockFormat: string;
  dayFocus: string;
  dayIntensity: string;
  week: string;
  day: string;
  rest_day: string;
  copy: string;
  paste: string;
  pasteBlock: string;
  pasteMovement: string;
  clipboardEmpty: string;
  markRest: string;
  viewMode?: string;
  viewCompact?: string;
  viewWide?: string;
  viewFocus?: string;
  pasteDay?: string;
};

type Clip =
  | { kind: "block"; data: EditorBlock }
  | { kind: "movement"; data: EditorMovement }
  | { kind: "day"; data: EditorDay }
  | null;

export default function ProgramBuilder({
  initial,
  dict,
  lang,
  lastCompletedDate,
}: {
  initial: EditorProgram;
  dict: Dict;
  lang: string;
  lastCompletedDate: string | null;
}) {
  const [prog, setProg] = useState<EditorProgram>(initial);
  const router = useRouter();

  // Snapshot of what's currently persisted on the server. The 30s autosave
  // only writes when the live prog differs from this, and the `initial` sync
  // below only adopts server state when there are no unsaved local edits —
  // so the coach's typing is never clobbered.
  const lastSavedRef = useRef<string>(JSON.stringify(initial));
  const progRef = useRef(prog);
  useEffect(() => { progRef.current = prog; }, [prog]);

  // When an explicit Save triggers router.refresh(), the server re-renders
  // with freshly resolved video URLs (library matches / YouTube bootstrap)
  // and hands us a new `initial`. Adopt it ONLY if the coach hasn't typed
  // anything since the last save — otherwise keep their in-progress edits.
  // Autosave no longer calls router.refresh(), so this does not fire while
  // the coach is typing.
  useEffect(() => {
    const incoming = JSON.stringify(initial);
    if (incoming === lastSavedRef.current) return;
    if (JSON.stringify(progRef.current) === lastSavedRef.current) {
      setProg(initial);
    }
    lastSavedRef.current = incoming;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  const [activeWeek, setActiveWeek] = useState(0);
  const [pending, start] = useTransition();
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [clip, setClip] = useState<Clip>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [draggedBlock, setDraggedBlock] = useState<{ weekIdx: number; dayIdx: number; blockIdx: number } | null>(null);
  // Density mode: how many days fit on screen at once.
  // "compact" = 7-col week grid (lots-at-a-glance)
  // "wide"    = 3-col grid (more breathing room for inputs, default)
  // "focus"   = 1 day at a time, full width
  const [density, setDensity] = useState<"compact" | "wide" | "focus">(() => {
    if (typeof window === 'undefined') return "wide";
    return (localStorage.getItem('programViewDensity') as any) || "wide";
  });
  const [focusedDay, setFocusedDay] = useState(0);

  // Persist density preference to localStorage
  useEffect(() => {
    localStorage.setItem('programViewDensity', density);
  }, [density]);

  // Persist the current program. `refresh` re-pulls server-resolved video
  // URLs — only on explicit Save, never on the silent 30s autosave, so the
  // coach's keyboard and the video thumbnails are never interrupted mid-edit.
  const persist = useCallback(
    (opts: { refresh: boolean }) => {
      const serialized = JSON.stringify(progRef.current);
      if (serialized === lastSavedRef.current && !opts.refresh) return; // nothing to save
      if (serialized === lastSavedRef.current && opts.refresh) {
        router.refresh();
        return;
      }
      const snapshot = progRef.current;
      setAutoSaveStatus("saving");
      start(async () => {
        try {
          await saveProgram(snapshot);
          lastSavedRef.current = serialized;
          if (opts.refresh) router.refresh();
          setAutoSaveStatus("saved");
          setSavedAt(Date.now());
          setTimeout(() => setAutoSaveStatus("idle"), 2000);
        } catch (err) {
          setAutoSaveStatus("error");
          console.error("Auto-save failed:", err);
          setTimeout(() => setAutoSaveStatus("idle"), 3000);
        }
      });
    },
    [router, start],
  );

  // Autosave every 30 seconds, quietly, only when there are unsaved changes.
  useEffect(() => {
    const id = setInterval(() => persist({ refresh: false }), 30_000);
    return () => clearInterval(id);
  }, [persist]);

  // Safety net: flush unsaved edits when the tab closes or the builder
  // unmounts (SPA navigation), so nothing is lost between 30s ticks.
  useEffect(() => {
    const flush = () => {
      if (JSON.stringify(progRef.current) !== lastSavedRef.current) {
        saveProgram(progRef.current).catch(() => {});
      }
    };
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copyBlock = (b: EditorBlock) => setClip({ kind: "block", data: structuredClone(b) });
  const copyMovement = (m: EditorMovement) => setClip({ kind: "movement", data: structuredClone(m) });
  const copyDay = (d: EditorDay) => setClip({ kind: "day", data: structuredClone(d) });
  const clearClip = () => setClip(null);

  // Drag-and-drop: move block to another day
  const moveBlockTo = (fromWeek: number, fromDay: number, fromBlock: number, toWeek: number, toDay: number) => {
    setProg((p) => {
      const weeks = p.weeks.map((w, i) => (i === fromWeek || i === toWeek ? structuredClone(w) : w));
      const block = structuredClone(weeks[fromWeek]!.days[fromDay]!.blocks[fromBlock]);
      // Remove from source
      weeks[fromWeek]!.days[fromDay]!.blocks.splice(fromBlock, 1);
      // Add to destination
      weeks[toWeek]!.days[toDay]!.blocks.push(block);
      return { ...p, weeks };
    });
    setDraggedBlock(null);
  };

  const pasteDayInto = (wi: number, di: number) => {
    if (clip?.kind !== "day") return;
    patchDay(wi, di, (d) => {
      const src = structuredClone(clip.data);
      d.blocks = src.blocks.map((b) => ({
        ...b,
        id: null,
        movements: b.movements.map((m) => ({ ...m, id: null })),
      }));
      d.focus = src.focus;
      d.intensity = src.intensity;
      d.notes = src.notes;
    });
  };

  const pasteBlockInto = (wi: number, di: number) => {
    if (clip?.kind !== "block") return;
    patchDay(wi, di, (d) => {
      const clone = structuredClone(clip.data);
      clone.id = null;
      clone.movements = clone.movements.map((m) => ({ ...m, id: null }));
      // Auto-increment block code if the current code is already present
      const usedCodes = new Set(d.blocks.map((b) => b.blockCode));
      if (usedCodes.has(clone.blockCode)) {
        clone.blockCode = String.fromCharCode(65 + d.blocks.length);
      }
      d.blocks.push(clone);
    });
  };

  const pasteMovementInto = (wi: number, di: number, bi: number) => {
    if (clip?.kind !== "movement") return;
    patchBlock(wi, di, bi, (b) => {
      const clone = structuredClone(clip.data);
      clone.id = null;
      b.movements.push(clone);
    });
  };

  // Explicit Save: write + refresh so coaches can pull in resolved video
  // thumbnails on demand (e.g. right after renaming movements).
  const save = () => persist({ refresh: true });

  // Are there edits not yet written to the server? Drives the status hint.
  const dirty = useMemo(
    () => JSON.stringify(prog) !== lastSavedRef.current,
    // savedAt bumps after each successful write so this recomputes to clean.
    [prog, savedAt],
  );

  const patchWeek = (wi: number, mut: (w: EditorProgram["weeks"][number]) => void) => {
    setProg((p) => {
      const weeks = p.weeks.map((w, i) => (i === wi ? structuredClone(w) : w));
      mut(weeks[wi]);
      return { ...p, weeks };
    });
  };

  const patchDay = (wi: number, di: number, mut: (d: EditorDay) => void) => {
    patchWeek(wi, (w) => mut(w.days[di]));
  };

  const patchBlock = (wi: number, di: number, bi: number, mut: (b: EditorBlock) => void) => {
    patchDay(wi, di, (d) => mut(d.blocks[bi]));
  };

  const patchMovement = (
    wi: number, di: number, bi: number, mi: number,
    mut: (m: EditorMovement) => void,
  ) => {
    patchBlock(wi, di, bi, (b) => mut(b.movements[mi]));
  };

  const addBlock = (wi: number, di: number) => {
    patchDay(wi, di, (d) => {
      d.blocks.push({
        id: null,
        blockCode: String.fromCharCode(65 + d.blocks.length),
        label: "",
        format: "",
        restSec: null,
        notes: null,
        movements: [],
      });
    });
  };

  const addMovement = (wi: number, di: number, bi: number) => {
    patchBlock(wi, di, bi, (b) => {
      b.movements.push({
        id: null,
        name: "",
        sets: null, reps: null, load: null, rest: null, notes: null,
        youtubeUrl: null,
        isTest: false,
        movementId: null,
      });
    });
  };

  const removeBlock = (wi: number, di: number, bi: number) => {
    patchDay(wi, di, (d) => { d.blocks.splice(bi, 1); });
  };
  const removeMovement = (wi: number, di: number, bi: number, mi: number) => {
    patchBlock(wi, di, bi, (b) => { b.movements.splice(mi, 1); });
  };

  const duplicateDay = (wi: number, srcDi: number) => {
    const dst = window.prompt(`${dict.duplicateDay}: target day (1-7)`);
    if (!dst) return;
    const di = parseInt(dst, 10) - 1;
    if (isNaN(di) || di < 0) return;
    patchWeek(wi, (w) => {
      if (!w.days[di]) return;
      const src = w.days[srcDi];
      w.days[di] = {
        ...w.days[di],
        focus: src.focus,
        intensity: src.intensity,
        notes: src.notes,
        blocks: structuredClone(src.blocks).map((b) => ({
          ...b,
          id: null,
          movements: b.movements.map((m) => ({ ...m, id: null })),
        })),
      };
    });
  };

  const clearDay = (wi: number, di: number) => {
    if (!window.confirm(dict.clear + "?")) return;
    patchDay(wi, di, (d) => { d.blocks = []; d.focus = null; d.notes = null; });
  };

  const toggleRest = (wi: number, di: number) => {
    patchDay(wi, di, (d) => {
      d.blocks = [];
      d.focus = "Rest day";
      d.intensity = null;
    });
  };

  const addWeek = () => {
    setProg((p) => {
      const lastWeek = p.weeks.at(-1);
      const lastDate = lastWeek?.days.at(-1)?.date ? new Date(lastWeek.days.at(-1)!.date) : new Date(p.startDate);
      lastDate.setDate(lastDate.getDate() + 1);
      const days: EditorDay[] = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(lastDate);
        d.setDate(d.getDate() + i);
        const dateStr = d.toISOString().slice(0, 10);
        return {
          id: null,
          date: dateStr,
          day: getDayNameFromDateString(dateStr),
          focus: null, intensity: null, notes: null,
          blocks: [],
        };
      });
      return {
        ...p,
        weeks: [...p.weeks, {
          id: null,
          weekNumber: p.weeks.length + 1,
          weekLabel: `Week ${p.weeks.length + 1}`,
          days,
        }],
      };
    });
    setActiveWeek(prog.weeks.length);
  };

  const week = prog.weeks[activeWeek];

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={prog.title}
          onChange={(e) => setProg({ ...prog, title: e.target.value })}
          className="text-2xl sm:text-3xl font-bold bg-transparent border-b border-transparent hover:border-[var(--border)] focus:border-[var(--primary)] outline-none flex-1 min-w-0"
        />
        <button
          onClick={save}
          disabled={pending}
          className="rounded-full bg-[var(--primary)] text-white px-5 py-2 font-medium hover:bg-[var(--primary-hover)] disabled:opacity-60"
          title="Save now & refresh video thumbnails (your work also autosaves every 30s)"
        >
          {pending ? "…" : dict.save}
        </button>

        {/* Save status — autosave runs quietly every 30s; this just reflects it. */}
        {autoSaveStatus === "saving" ? (
          <span className="text-sm text-[var(--ink-muted)] animate-pulse">💾 Saving…</span>
        ) : autoSaveStatus === "error" ? (
          <span className="text-sm text-red-500">✗ Save failed — retrying</span>
        ) : dirty ? (
          <span className="text-sm text-[var(--ink-subtle)]" title="Autosaves every 30 seconds">● Unsaved changes</span>
        ) : autoSaveStatus === "saved" || savedAt ? (
          <span className="text-sm text-[var(--success)]">✓ Saved</span>
        ) : null}
      </div>

      <input
        value={prog.goal ?? ""}
        onChange={(e) => setProg({ ...prog, goal: e.target.value })}
        placeholder="Goal"
        className="w-full text-[var(--ink-muted)] bg-transparent outline-none border-b border-transparent hover:border-[var(--border)] focus:border-[var(--primary)]"
      />

      {/* Clipboard indicator (inline, not floating) */}
      {clip && (
        <div className="flex items-center gap-2 rounded-full bg-[var(--ink)] text-[var(--bg)] px-4 py-1.5 text-sm w-fit shadow-[var(--shadow-sm)]">
          <span>
            📋 {clip.kind === "block" ? "Block" : clip.kind === "day" ? "Day" : "Movement"}:{" "}
            <span className="font-semibold">
              {clip.kind === "block"
                ? (clip.data.label || clip.data.blockCode)
                : clip.kind === "day"
                ? (clip.data.day ?? clip.data.date)
                : clip.data.name}
            </span>
          </span>
          <button onClick={clearClip} className="opacity-60 hover:opacity-100 text-base leading-none">×</button>
        </div>
      )}

      {/* Week tabs */}
      <div className="flex gap-2 overflow-x-auto pb-2 border-b border-[var(--border)]">
        {prog.weeks.map((w, i) => (
          <button
            key={i}
            onClick={() => setActiveWeek(i)}
            className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-medium ${
              i === activeWeek
                ? "bg-[var(--ink)] text-white"
                : "bg-white border border-[var(--border)] hover:bg-[var(--surface-2)]"
            }`}
          >
            {dict.week} {w.weekNumber}
          </button>
        ))}
        <button
          onClick={addWeek}
          className="shrink-0 rounded-full px-4 py-1.5 text-sm text-[var(--primary)] hover:bg-[var(--primary-soft)]"
        >
          + {dict.addWeek}
        </button>
      </div>

      {/* Density toggle */}
      <div className="flex items-center gap-2 text-sm">
        <span className="text-[var(--ink-muted)] text-xs uppercase tracking-wider">{dict.viewMode ?? "View"}:</span>
        {(["compact", "wide", "focus"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setDensity(m)}
            className={`rounded-full px-3 py-1 text-xs font-semibold border ${
              density === m
                ? "bg-[var(--ink)] text-white border-[var(--ink)]"
                : "border-[var(--border)] hover:bg-[var(--surface-2)]"
            }`}
          >
            {m === "compact" ? (dict.viewCompact ?? "Compact (7)") : m === "wide" ? (dict.viewWide ?? "Wide (3)") : (dict.viewFocus ?? "Focus (1)")}
          </button>
        ))}
      </div>

      {/* Day picker — only in focus mode */}
      {density === "focus" && week && (
        <div className="flex gap-1 overflow-x-auto pb-1">
          {week.days.map((d, i) => (
            <button
              key={i}
              onClick={() => setFocusedDay(i)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium border ${
                i === focusedDay
                  ? "bg-[var(--primary-soft)] text-[var(--primary)] border-[var(--primary)]"
                  : "border-[var(--border)] hover:bg-[var(--surface-2)]"
              }`}
            >
              {d.day ? d.day.slice(0, 3) : `D${i + 1}`} · {d.date.slice(5)}
            </button>
          ))}
        </div>
      )}

      {/* Day grid — density-driven */}
      <div className={
        density === "focus"
          ? "grid grid-cols-1 gap-3"
          : density === "wide"
          ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
          : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3"
      }>
        {week?.days.map((day, di) => {
          if (density === "focus" && di !== focusedDay) return null;
          return (
            <DayCard
              key={di}
              day={day}
              index={di}
              weekIdx={activeWeek}
              dayIdx={di}
              dict={dict}
              clip={clip}
              draggedBlock={draggedBlock}
              isLastCompleted={lastCompletedDate === day.date}
              programId={prog.id}
              lang={lang}
              onFocus={(v) => patchDay(activeWeek, di, (d) => { d.focus = v; })}
              onNotes={(v) => patchDay(activeWeek, di, (d) => { d.notes = v; })}
              onIntensity={(v) => patchDay(activeWeek, di, (d) => { d.intensity = v; })}
              onAddBlock={() => addBlock(activeWeek, di)}
              onDuplicate={() => duplicateDay(activeWeek, di)}
              onClear={() => clearDay(activeWeek, di)}
              onMarkRest={() => toggleRest(activeWeek, di)}
              onCopyDay={() => copyDay(day)}
              onPasteDay={() => pasteDayInto(activeWeek, di)}
              onPasteBlock={() => pasteBlockInto(activeWeek, di)}
              onBlockPatch={(bi, fn) => patchBlock(activeWeek, di, bi, fn)}
              onBlockRemove={(bi) => removeBlock(activeWeek, di, bi)}
              onBlockCopy={(bi) => copyBlock(day.blocks[bi])}
              onBlockDragStart={(bi) => setDraggedBlock({ weekIdx: activeWeek, dayIdx: di, blockIdx: bi })}
              onBlockDropped={() => draggedBlock && moveBlockTo(draggedBlock.weekIdx, draggedBlock.dayIdx, draggedBlock.blockIdx, activeWeek, di)}
              onMovementPatch={(bi, mi, fn) => patchMovement(activeWeek, di, bi, mi, fn)}
              onMovementAdd={(bi) => addMovement(activeWeek, di, bi)}
              onMovementRemove={(bi, mi) => removeMovement(activeWeek, di, bi, mi)}
              onMovementCopy={(bi, mi) => copyMovement(day.blocks[bi].movements[mi])}
              onMovementPaste={(bi) => pasteMovementInto(activeWeek, di, bi)}
            />
          );
        })}
      </div>

      {/* Floating save bar for mobile */}
      <div className="sticky bottom-4 flex justify-center">
        <button
          onClick={save}
          disabled={pending}
          className="sm:hidden rounded-full bg-[var(--primary)] text-white px-6 py-3 font-medium shadow-lg disabled:opacity-60"
        >
          {pending ? "Saving…" : dict.save}
        </button>
      </div>
    </div>
  );
}

function DayCard({
  day, index, weekIdx, dayIdx, dict, clip, draggedBlock, isLastCompleted = false,
  programId, lang,
  onFocus, onNotes, onIntensity,
  onAddBlock, onDuplicate, onClear, onMarkRest, onCopyDay, onPasteDay, onPasteBlock,
  onBlockPatch, onBlockRemove, onBlockCopy, onBlockDragStart, onBlockDropped,
  onMovementPatch, onMovementAdd, onMovementRemove, onMovementCopy, onMovementPaste,
}: {
  day: EditorDay;
  index: number;
  weekIdx: number;
  dayIdx: number;
  dict: Dict;
  clip: Clip;
  draggedBlock: { weekIdx: number; dayIdx: number; blockIdx: number } | null;
  isLastCompleted?: boolean;
  programId: string;
  lang: string;
  onFocus: (v: string) => void;
  onNotes: (v: string) => void;
  onIntensity: (v: string) => void;
  onAddBlock: () => void;
  onDuplicate: () => void;
  onClear: () => void;
  onMarkRest: () => void;
  onCopyDay: () => void;
  onPasteDay: () => void;
  onPasteBlock: () => void;
  onBlockPatch: (bi: number, fn: (b: EditorBlock) => void) => void;
  onBlockRemove: (bi: number) => void;
  onBlockCopy: (bi: number) => void;
  onBlockDragStart: (bi: number) => void;
  onBlockDropped: () => void;
  onMovementPatch: (bi: number, mi: number, fn: (m: EditorMovement) => void) => void;
  onMovementAdd: (bi: number) => void;
  onMovementRemove: (bi: number, mi: number) => void;
  onMovementCopy: (bi: number, mi: number) => void;
  onMovementPaste: (bi: number) => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const isRest =
    (day.blocks.length === 0 && !day.focus) ||
    (day.focus ?? "").toLowerCase().includes("rest");

  return (
    <div
      className={`rounded-2xl border flex flex-col transition-colors relative ${
        isLastCompleted
          ? "bg-purple-50 border-purple-300 ring-2 ring-purple-200"
          : isRest
          ? "bg-[var(--surface-2)] border-dashed border-[var(--border-strong)]"
          : dragOver
          ? "bg-[var(--primary-soft)] border-[var(--primary)]"
          : "bg-white border-[var(--border)]"
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        onBlockDropped();
      }}
    >
      {/* Header */}
      <div className="px-3 pt-3 pb-2 border-b border-[var(--border)] flex items-center gap-2">
        <div className="flex-1">
          <div className="text-xs font-semibold text-[var(--ink-muted)] flex items-center gap-1">
            {isRest && <span title="Rest day">💤</span>}
            {isLastCompleted && <span className="text-purple-600 font-bold" title="Last completed workout">✓</span>}
            {dict.day} {index + 1}
          </div>
          <div className="text-xs text-[var(--ink-subtle)]">{day.day} · {day.date.slice(5)}</div>
        </div>
        {isLastCompleted && (
          <div className="px-2 py-0.5 rounded-full bg-purple-200 text-purple-700 text-xs font-semibold whitespace-nowrap">
            Last completed
          </div>
        )}
        <div className="flex gap-1 items-center">
          {/* Copy this day's workout to another athlete's same-date session */}
          <CopyDayToAthleteButton
            sessionId={day.id}
            date={day.date}
            programId={programId}
            lang={lang}
          />
          <IconButton title={dict.copy + " (day)"} onClick={onCopyDay}>
            <span className="text-xs">📋</span>
          </IconButton>
          {clip?.kind === "day" && (
            <IconButton title={dict.pasteDay ?? "Paste day"} onClick={onPasteDay}>
              <span className="text-xs text-[var(--primary)]">📋↵</span>
            </IconButton>
          )}
          {clip?.kind === "block" && (
            <IconButton title={dict.pasteBlock} onClick={onPasteBlock}>
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-[var(--primary)]" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 012-2h2a2 2 0 012 2M9 5a2 2 0 002 2h2a2 2 0 002-2"/></svg>
            </IconButton>
          )}
          <IconButton title={dict.markRest} onClick={onMarkRest}>
            <span className="text-base leading-none">💤</span>
          </IconButton>
          <IconButton title={dict.duplicateDay} onClick={onDuplicate}>
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="11" height="11" rx="2"/><rect x="4" y="4" width="11" height="11" rx="2"/></svg>
          </IconButton>
          <IconButton title={dict.clear} onClick={onClear}>
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>
          </IconButton>
        </div>
      </div>

      {/* Body */}
      <div className="p-3 space-y-3 flex-1">
        <div className="flex gap-1 items-center">
          <input
            value={day.focus ?? ""}
            onChange={(e) => onFocus(e.target.value)}
            placeholder={dict.dayFocus}
            className="flex-1 text-sm bg-transparent border-b border-transparent hover:border-[var(--border)] focus:border-[var(--primary)] outline-none font-medium"
          />
          <select
            value={day.intensity ?? ""}
            onChange={(e) => onIntensity(e.target.value)}
            className="text-xs rounded-full border border-[var(--border)] px-2 py-0.5 bg-white"
          >
            <option value="">—</option>
            <option value="Light">Light</option>
            <option value="Moderate">Moderate</option>
            <option value="Hard">Hard</option>
          </select>
        </div>

        {isRest && (
          <p className="text-sm text-[var(--ink-subtle)] italic">{dict.rest_day}</p>
        )}

        {day.blocks.map((b, bi) => (
          <BlockEditor
            key={bi}
            block={b}
            blockIdx={bi}
            isDragging={draggedBlock?.weekIdx === weekIdx && draggedBlock.dayIdx === dayIdx && draggedBlock.blockIdx === bi}
            dict={dict}
            clip={clip}
            onPatch={(fn) => onBlockPatch(bi, fn)}
            onRemove={() => onBlockRemove(bi)}
            onCopy={() => onBlockCopy(bi)}
            onDragStart={() => onBlockDragStart(bi)}
            onPasteMovement={() => onMovementPaste(bi)}
            onMovementPatch={(mi, fn) => onMovementPatch(bi, mi, fn)}
            onMovementAdd={() => onMovementAdd(bi)}
            onMovementRemove={(mi) => onMovementRemove(bi, mi)}
            onMovementCopy={(mi) => onMovementCopy(bi, mi)}
          />
        ))}

        <button
          onClick={onAddBlock}
          className="w-full rounded-lg border border-dashed border-[var(--border)] px-2 py-2 text-xs text-[var(--ink-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)] hover:bg-[var(--primary-soft)]"
        >
          + {dict.addBlock}
        </button>
      </div>
    </div>
  );
}

function BlockEditor({
  block, blockIdx, isDragging, dict, clip,
  onPatch, onRemove, onCopy, onDragStart, onPasteMovement,
  onMovementPatch, onMovementAdd, onMovementRemove, onMovementCopy,
}: {
  block: EditorBlock;
  blockIdx: number;
  isDragging: boolean;
  dict: Dict;
  clip: Clip;
  onPatch: (fn: (b: EditorBlock) => void) => void;
  onRemove: () => void;
  onCopy: () => void;
  onDragStart: () => void;
  onPasteMovement: () => void;
  onMovementPatch: (mi: number, fn: (m: EditorMovement) => void) => void;
  onMovementAdd: () => void;
  onMovementRemove: (mi: number) => void;
  onMovementCopy: (mi: number) => void;
}) {
  return (
    <div
      draggable
      onDragStart={onDragStart}
      className={`rounded-xl border p-2 space-y-2 transition-all cursor-move ${
        isDragging ? "opacity-50 border-dashed border-[var(--primary)]" : "border-[var(--border)] bg-[var(--surface-2)]/50 hover:bg-[var(--surface-2)] hover:border-[var(--primary)]/40"
      }`}
    >
      <div className="flex gap-1 items-center">
        <input
          value={block.blockCode}
          onChange={(e) => onPatch((b) => { b.blockCode = e.target.value; })}
          className="w-10 text-center font-semibold text-[var(--primary)] bg-transparent border-b border-transparent hover:border-[var(--border)] focus:border-[var(--primary)] outline-none"
        />
        <input
          value={block.label ?? ""}
          onChange={(e) => onPatch((b) => { b.label = e.target.value; })}
          placeholder={dict.blockLabel}
          className="flex-1 text-sm font-medium bg-transparent border-b border-transparent hover:border-[var(--border)] focus:border-[var(--primary)] outline-none"
        />
        <button onClick={onCopy} title={dict.copy} className="text-[var(--ink-subtle)] hover:text-[var(--primary)] px-1 text-xs">📋</button>
        <button onClick={onRemove} title={dict.clear} className="text-[var(--ink-subtle)] hover:text-[var(--danger)] px-1">✕</button>
      </div>
      <input
        value={block.format ?? ""}
        onChange={(e) => onPatch((b) => { b.format = e.target.value; })}
        placeholder={dict.blockFormat}
        className="w-full text-xs bg-transparent border-b border-transparent hover:border-[var(--border)] focus:border-[var(--primary)] outline-none text-[var(--ink-muted)]"
      />

      <ul className="space-y-2">
        {block.movements.map((m, mi) => {
          return (
            <li key={mi} className="rounded-xl bg-white border border-[var(--border)] p-3 space-y-2">
              <div className="flex gap-1 items-center">
                <div className="flex-1">
                  <MovementNameInput
                    value={m.name}
                    onChange={(next) => onMovementPatch(mi, (v) => {
                      const changed = (v.name ?? "").trim().toLowerCase() !== (next ?? "").trim().toLowerCase();
                      v.name = next;
                      // When the name actually changes we clear the stale YouTube
                      // URL + FK so the thumbnail doesn't show the old video.
                      // saveProgram will re-resolve from library (or bootstrap
                      // from YouTube fire-and-forget) and router.refresh() below
                      // pulls the new URL back without waiting for a page
                      // reload.
                      if (changed) {
                        v.youtubeUrl = null;
                        v.movementId = null;
                      }
                    })}
                    placeholder={dict.movementName}
                    className="w-full text-sm font-semibold bg-transparent outline-none"
                  />
                </div>
                <a
                  title={dict.findVideo}
                  href={`https://www.youtube.com/results?search_query=${encodeURIComponent(m.name + " demo")}`}
                  target="_blank" rel="noreferrer"
                  className="text-xs text-[var(--primary)] hover:underline px-1"
                >🎥</a>
                <button onClick={() => onMovementCopy(mi)} title={dict.copy} className="text-xs text-[var(--ink-subtle)] hover:text-[var(--primary)] px-1">📋</button>
                <button onClick={() => onMovementRemove(mi)} title={dict.clear} className="text-xs text-[var(--ink-subtle)] hover:text-[var(--danger)] px-1">✕</button>
              </div>
              <div className="grid grid-cols-4 gap-1 text-xs">
                <input value={m.sets ?? ""} onChange={(e) => onMovementPatch(mi, (v) => { v.sets = e.target.value; })} placeholder={dict.sets} className={tinyInput} />
                <input value={m.reps ?? ""} onChange={(e) => onMovementPatch(mi, (v) => { v.reps = e.target.value; })} placeholder={dict.reps} className={tinyInput} />
                <input value={m.load ?? ""} onChange={(e) => onMovementPatch(mi, (v) => { v.load = e.target.value; })} placeholder={dict.load} className={tinyInput} />
                <input value={m.rest ?? ""} onChange={(e) => onMovementPatch(mi, (v) => { v.rest = e.target.value; })} placeholder={dict.rest} className={tinyInput} />
              </div>
              <input
                value={m.youtubeUrl ?? ""}
                onChange={(e) => onMovementPatch(mi, (v) => { v.youtubeUrl = e.target.value; })}
                placeholder="YouTube URL or search link"
                className="w-full text-xs bg-[var(--surface-2)] rounded px-2 py-1 outline-none"
              />
              <CoachMovementVideoThumb url={m.youtubeUrl} name={m.name} />
              <input
                value={m.notes ?? ""}
                onChange={(e) => onMovementPatch(mi, (v) => { v.notes = e.target.value; })}
                placeholder={dict.notes}
                className="w-full text-xs bg-transparent outline-none text-[var(--ink-muted)]"
              />
            </li>
          );
        })}
      </ul>

      <div className="flex gap-2">
        <button
          onClick={onMovementAdd}
          className="flex-1 text-xs text-[var(--primary)] hover:underline py-1"
        >
          + {dict.addMovement}
        </button>
        {clip?.kind === "movement" && (
          <button
            onClick={onPasteMovement}
            title={dict.pasteMovement}
            className="text-xs text-[var(--primary)] font-semibold hover:underline py-1"
          >
            📋 {dict.paste}
          </button>
        )}
      </div>
    </div>
  );
}

function IconButton({ children, onClick, title }: { children: React.ReactNode; onClick: () => void; title: string }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className="w-6 h-6 grid place-items-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
    >
      {children}
    </button>
  );
}

const tinyInput = "rounded border border-[var(--border)] px-2 py-1 bg-white outline-none focus:border-[var(--primary)]";
