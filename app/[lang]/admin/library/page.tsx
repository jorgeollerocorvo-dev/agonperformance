import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hasLocale } from "../../dictionaries";
import { Card } from "@/components/ui/Card";
import { MOVEMENT_CATALOG } from "@/lib/movement-catalog";
import SeedCatalogButton from "./SeedCatalogButton";
import ResolveVideosPanel from "./ResolveVideosPanel";

export const dynamic = "force-dynamic";

/**
 * Admin "Library" page — one place to grow the movement-video library:
 *   1. Back up the current library (download JSON).
 *   2. Add the expanded catalog (additive; never overwrites existing).
 *   3. Fill missing videos from vetted channels, batch by batch.
 *
 * Guarded by the admin layout (Jorge only).
 */
export default async function LibraryAdmin({ params }: PageProps<"/[lang]/admin/library">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();

  const [total, withVideo, missing, locked] = await Promise.all([
    prisma.movement.count({ where: { isActive: true } }),
    prisma.movement.count({ where: { isActive: true, videoUrl: { not: null } } }),
    prisma.movement.count({ where: { isActive: true, videoUrl: null, videoLocked: false } }),
    prisma.movement.count({ where: { videoLocked: true } }),
  ]);

  const catalogSize = new Set(MOVEMENT_CATALOG.map((r) => r.code)).size;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold">Movement video library</h1>
        <p className="text-sm text-[var(--ink-muted)] mt-1">
          Grow the library and fill demo videos from trusted channels. Everything here is additive —
          your existing movements and their videos are never changed or deleted.
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="text-center py-4">
          <div className="text-2xl font-bold">{total}</div>
          <div className="text-xs text-[var(--ink-muted)]">movements</div>
        </Card>
        <Card className="text-center py-4">
          <div className="text-2xl font-bold text-emerald-600">{withVideo}</div>
          <div className="text-xs text-[var(--ink-muted)]">with video</div>
        </Card>
        <Card className="text-center py-4">
          <div className="text-2xl font-bold">{missing}</div>
          <div className="text-xs text-[var(--ink-muted)]">missing video</div>
        </Card>
        <Card className="text-center py-4">
          <div className="text-2xl font-bold">{locked}</div>
          <div className="text-xs text-[var(--ink-muted)]">locked (pinned)</div>
        </Card>
      </div>

      {/* Step 1 — backup */}
      <Card className="space-y-2">
        <h2 className="font-bold">1 · Back up first</h2>
        <p className="text-sm text-[var(--ink-muted)]">
          Download a copy of the whole library (names, videos and locks). Keep it safe — if any new
          videos aren&apos;t good, this file is your one-click rollback.
        </p>
        <a
          href={`/${lang}/admin/library/backup`}
          className="inline-flex rounded-full border border-[var(--border)] bg-white px-4 py-2 text-sm font-semibold hover:bg-[var(--surface-2)]"
        >
          ⤓ Download library backup (JSON)
        </a>
      </Card>

      {/* Step 2 — seed */}
      <Card className="space-y-2">
        <h2 className="font-bold">2 · Add the expanded catalog</h2>
        <p className="text-sm text-[var(--ink-muted)]">
          Adds commonly-programmed movements across CrossFit, Olympic lifting, powerlifting,
          bodybuilding, kettlebell, gymnastics, mobility and more (English + Spanish names). Already-
          present movements are skipped — nothing is overwritten.
        </p>
        <SeedCatalogButton catalogSize={catalogSize} />
      </Card>

      {/* Step 3 — resolve videos */}
      <Card className="space-y-2">
        <h2 className="font-bold">3 · Fill missing videos</h2>
        <p className="text-sm text-[var(--ink-muted)]">
          Finds the best short demo for each movement that has no video yet, preferring trusted
          coaching channels and filtering out aggressive / low-quality clips. Skips anything you&apos;ve
          locked or already set.
        </p>
        <ResolveVideosPanel initialMissing={missing} />
      </Card>

      <div className="text-sm">
        <Link href={`/${lang}/coach/movements`} className="text-[var(--primary)] hover:underline font-semibold">
          → Open the movement library to review, reroll or pin videos
        </Link>
      </div>
    </div>
  );
}
