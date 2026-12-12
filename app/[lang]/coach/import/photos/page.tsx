import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";

// Vision AI on multiple photos in parallel can take 10-30s.
export const maxDuration = 60;
import { prisma } from "@/lib/prisma";
import { getDictionary, hasLocale } from "../../../dictionaries";
import { Card, Button } from "@/components/ui/Card";
import { activeProvider } from "@/lib/ai-call";
import { importWorkoutPhotos } from "./actions";

/**
 * Photo-import flow: coach uploads 1..N training-log photos, AI vision
 * extracts date + exercises + weights per photo, we write each as its own
 * ProgramSession on the correct calendar date. Weights land as notes so the
 * athlete's calendar reads like a real training journal.
 */
export default async function ImportPhotosPage({ params, searchParams }: PageProps<"/[lang]/coach/import/photos">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = await getDictionary(lang);
  const session = await auth();
  const sp = await searchParams;

  const coach = await prisma.coachProfile.findUnique({
    where: { userId: session!.user.id },
    include: { athletes: { orderBy: { fullName: "asc" } } },
  });
  if (!coach) notFound();

  const provider = activeProvider();
  const visionReady = provider === "gemini" || provider === "anthropic";

  async function submit(formData: FormData) {
    "use server";
    const result = await importWorkoutPhotos(formData);
    // Persist a short report in the query string so the coach sees per-photo
    // outcomes without needing client-side state.
    const params = new URLSearchParams();
    result.perPhoto.forEach((p, i) => {
      if (p.error) {
        params.set(`err_${i}`, `${p.filename}: ${p.error}`);
      } else {
        params.set(`ok_${i}`, `${p.filename} → ${p.date} (${p.exerciseCount} ejercicios)`);
      }
    });
    // If any photo landed on the same program, offer a jump link.
    const firstOk = result.perPhoto.find((p) => p.targetProgramId);
    if (firstOk?.targetProgramId) params.set("goto", firstOk.targetProgramId);
    redirect(`/${lang}/coach/import/photos?${params.toString()}`);
  }

  const spEntries = Object.entries(sp ?? {});
  const errors = spEntries.filter(([k]) => k.startsWith("err_")).map(([, v]) => String(v));
  const oks = spEntries.filter(([k]) => k.startsWith("ok_")).map(([, v]) => String(v));
  const gotoProgram = typeof sp?.goto === "string" ? sp.goto : null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold">{lang === "es" ? "Importar desde fotos" : "Import from photos"}</h1>
        <p className="text-sm text-[var(--ink-muted)] mt-1">
          {lang === "es"
            ? "Sube fotos de la libreta de entrenamiento (una o varias). Por cada foto, la IA lee la fecha, los ejercicios y los pesos usados, y los escribe automáticamente en el calendario del atleta en el día correspondiente. Los pesos quedan como notas de cada movimiento, como si fuese la libreta del entrenador."
            : "Upload photos of the training notebook (one or several). For each photo, the AI reads the date, the exercises and the weights used, and writes them automatically into the athlete's calendar on the matching day. Weights are stored as notes on each movement, just like the coach's notebook."}
        </p>
      </header>

      {!visionReady && (
        <Card className="bg-[var(--primary-soft)] border-[var(--primary)]/30">
          <div className="font-semibold text-[var(--primary)]">⚠️ {lang === "es" ? "Configuración pendiente" : "Setup pending"}</div>
          <p className="text-sm mt-1">
            {lang === "es" ? (
              <>La lectura de fotos necesita <code className="bg-white px-1.5 py-0.5 rounded text-xs">GEMINI_API_KEY</code> (gratis en aistudio.google.com) o <code className="bg-white px-1.5 py-0.5 rounded text-xs">ANTHROPIC_API_KEY</code> como fallback. Añádela en Railway y redeploy.</>
            ) : (
              <>Photo reading needs <code className="bg-white px-1.5 py-0.5 rounded text-xs">GEMINI_API_KEY</code> (free at aistudio.google.com) or <code className="bg-white px-1.5 py-0.5 rounded text-xs">ANTHROPIC_API_KEY</code> as a fallback. Add it in Railway and redeploy.</>
            )}
          </p>
        </Card>
      )}

      {errors.length > 0 && (
        <Card className="bg-[var(--danger-soft)] border-[var(--danger)]/30">
          <div className="font-semibold text-[var(--danger)]">{lang === "es" ? "Algunas fotos no se procesaron:" : "Some photos could not be processed:"}</div>
          <ul className="text-sm mt-1 list-disc list-inside">
            {errors.map((e, i) => <li key={i}>{e}</li>)}
          </ul>
        </Card>
      )}

      {oks.length > 0 && (
        <Card className="bg-emerald-50 border-emerald-200">
          <div className="font-semibold text-emerald-800">{lang === "es" ? "Sesiones creadas:" : "Sessions created:"}</div>
          <ul className="text-sm mt-1 list-disc list-inside text-emerald-900">
            {oks.map((o, i) => <li key={i}>{o}</li>)}
          </ul>
          {gotoProgram && (
            <Link href={`/${lang}/coach/programs/${gotoProgram}`} className="inline-block mt-3 text-sm font-semibold text-[var(--primary)] hover:underline">
              → {lang === "es" ? "Ver el programa" : "View the program"}
            </Link>
          )}
        </Card>
      )}

      <Card>
        <form action={submit} encType="multipart/form-data" className="space-y-4">
          <label className="block text-sm">
            <span className="mb-1 block text-[var(--ink-muted)]">{lang === "es" ? "Atleta" : "Athlete"}</span>
            <select name="athleteId" required className={inputCls}>
              <option value="">—</option>
              {coach.athletes.map((a) => (
                <option key={a.id} value={a.id}>{a.fullName}</option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            <span className="mb-1 block text-[var(--ink-muted)]">{lang === "es" ? "Fotos (1–12, JPG/PNG/WebP, hasta 8MB cada una)" : "Photos (1–12, JPG/PNG/WebP, up to 8MB each)"}</span>
            <input
              type="file"
              name="photos"
              accept="image/jpeg,image/png,image/webp"
              multiple
              required
              className="block w-full text-sm file:mr-4 file:rounded-full file:border-0 file:bg-[var(--ink)] file:text-[var(--bg)] file:px-4 file:py-2 file:font-semibold hover:file:opacity-90 file:cursor-pointer"
            />
            <span className="text-xs text-[var(--ink-subtle)] mt-1 block">
              {lang === "es"
                ? "Cada foto se procesa como una sesión distinta en la fecha que aparece en la propia foto. Si la fecha no es legible, la foto se ignora y te lo aviso."
                : "Each photo is processed as a separate session on the date shown in the photo itself. If the date isn't legible, the photo is skipped and you'll be told."}
            </span>
          </label>

          <Button type="submit" size="lg" disabled={!visionReady || coach.athletes.length === 0}>
            {lang === "es" ? "Leer y crear sesiones" : "Read & create sessions"}
          </Button>
          <p className="text-xs text-[var(--ink-subtle)]">
            {lang === "es"
              ? "Depende de cuántas fotos subas: ~5-10 segundos por cada una en Gemini free. Se procesan en paralelo."
              : "Depends how many photos you upload: ~5-10 seconds each on Gemini free. They're processed in parallel."}
          </p>
        </form>
      </Card>

      {coach.athletes.length === 0 && (
        <Card>
          <p className="text-sm text-[var(--ink-muted)]">
            {lang === "es" ? "Todavía no tienes atletas. " : "You don't have any athletes yet. "}<Link href={`/${lang}/coach/athletes`} className="text-[var(--primary)] underline">{lang === "es" ? "Añade uno primero" : "Add one first"}</Link>.
          </p>
        </Card>
      )}

      <div className="text-xs text-[var(--ink-muted)]">
        <Link href={`/${lang}/coach/import`} className="hover:underline">← Importar desde documento</Link>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] focus:border-[var(--primary)]";
