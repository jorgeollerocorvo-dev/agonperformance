/** Lightweight skeleton shown while a server page streams in. */
export default function SegmentLoading() {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-4 animate-pulse">
      <span className="sr-only">Loading…</span>
      <div className="h-8 w-2/3 rounded-xl bg-[var(--surface-2)]" />
      <div className="h-28 rounded-2xl bg-[var(--surface-2)]" />
      <div className="h-20 rounded-2xl bg-[var(--surface-2)]" />
      <div className="h-20 rounded-2xl bg-[var(--surface-2)]" />
    </div>
  );
}
