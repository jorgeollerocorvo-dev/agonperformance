import { notFound } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { hasLocale } from "../../../../dictionaries";
import { Card, Button } from "@/components/ui/Card";
import MeasurementChart from "@/components/MeasurementChart";
import { createHabit, deleteHabit, replyToCheckIn, updateAthleteStatus, upsertNutritionPlan, updateAthleteCoachNotes } from "./actions";
import type { AthleteStatus } from "@prisma/client";
import { getCoachContext, athleteScope } from "@/lib/coach-access";

export default async function CoachAthleteEngagementPage({ params }: PageProps<"/[lang]/coach/athletes/[id]/engagement">) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  const session = await auth();
  const ctx = await getCoachContext(session);
  if (!ctx.coachProfile) notFound();

  const athlete = await prisma.athlete.findFirst({ where: { id, ...athleteScope(ctx) } });
  if (!athlete) notFound();

  const [photos, measurements, checkIns, habits, habitLogs, nutrition] = await Promise.all([
    prisma.progressPhoto.findMany({
      where: { athleteId: id },
      orderBy: { takenAt: "desc" },
      take: 24,
    }),
    prisma.bodyMeasurement.findMany({
      where: { athleteId: id },
      orderBy: { date: "asc" },
      take: 120,
    }),
    prisma.checkIn.findMany({
      where: { athleteId: id },
      orderBy: { weekOf: "desc" },
      take: 8,
    }),
    prisma.habit.findMany({ where: { athleteId: id }, orderBy: { createdAt: "asc" } }),
    prisma.habitLog.findMany({
      where: { habit: { athleteId: id }, date: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
      select: { habitId: true, date: true, completed: true },
    }),
    prisma.nutritionPlan.findUnique({ where: { athleteId: id } }),
  ]);

  const statuses: AthleteStatus[] = ["ACTIVE", "NEW", "PAUSED", "AT_RISK", "ON_STREAK", "ARCHIVED"];
  const es = lang === "es"; // English default; Spanish only for "es" (ar → English)

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      <header className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-bold">{athlete.fullName}</h1>
          <p className="text-sm text-[var(--ink-muted)]">Engagement</p>
        </div>
        <Link href={`/${lang}/coach/athletes/${id}`} className="text-sm text-[var(--primary)] hover:underline">← {es ? "Perfil" : "Profile"}</Link>
      </header>

      {/* Status tag ─────────────────────────────────────────── */}
      <Card>
        <form action={updateAthleteStatus} className="flex items-center gap-3">
          <input type="hidden" name="athleteId" value={id} />
          <label className="text-sm font-semibold">{es ? "Estado:" : "Status:"}</label>
          <select name="status" defaultValue={athlete.status} className="rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-sm">
            {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <Button type="submit" size="sm">{es ? "Guardar" : "Save"}</Button>
        </form>
      </Card>

      {/* Goals + coach notes (visible by athlete) ──────────── */}
      <Card>
        <h2 className="font-semibold text-lg mb-3">🎯 {es ? "Objetivos y notas (visible por el cliente)" : "Goals & notes (visible to the client)"}</h2>
        <form action={updateAthleteCoachNotes} className="space-y-2 text-sm">
          <input type="hidden" name="athleteId" value={id} />
          <label className="block">
            <span className="text-xs text-[var(--ink-muted)]">{es ? "Objetivo competitivo" : "Competitive goal"}</span>
            <input name="competitiveGoal" defaultValue={athlete.competitiveGoal ?? ""} className="w-full rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 outline-none" />
          </label>
          <label className="block">
            <span className="text-xs text-[var(--ink-muted)]">{es ? "División" : "Division"}</span>
            <input name="division" defaultValue={athlete.division ?? ""} placeholder={es ? "ej. RX, Masters 35-39" : "e.g. RX, Masters 35-39"} className="w-full rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 outline-none" />
          </label>
          <label className="block">
            <span className="text-xs text-[var(--ink-muted)]">{es ? "Objetivos personales" : "Personal goals"}</span>
            <textarea name="goals" defaultValue={athlete.goals ?? ""} rows={3} className="w-full rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 outline-none" />
          </label>
          <label className="block">
            <span className="text-xs text-[var(--ink-muted)]">{es ? "Notas libres" : "Free notes"}</span>
            <textarea name="notes" defaultValue={athlete.notes ?? ""} rows={3} className="w-full rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 outline-none" />
          </label>
          <Button type="submit" size="sm">{es ? "Guardar" : "Save"}</Button>
        </form>
      </Card>

      {/* Nutrition plan ─────────────────────────────────────── */}
      <Card>
        <h2 className="font-semibold text-lg mb-3">🥗 {es ? "Plan de nutrición" : "Nutrition plan"}</h2>
        <form action={upsertNutritionPlan} className="space-y-2 text-sm">
          <input type="hidden" name="athleteId" value={id} />
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">kcal</span>
              <input name="caloriesTarget" type="number" defaultValue={nutrition?.caloriesTarget ?? ""} className="w-full rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 outline-none" />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{es ? "Proteína (g)" : "Protein (g)"}</span>
              <input name="proteinG" type="number" defaultValue={nutrition?.proteinG ?? ""} className="w-full rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 outline-none" />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{es ? "Carbos (g)" : "Carbs (g)"}</span>
              <input name="carbsG" type="number" defaultValue={nutrition?.carbsG ?? ""} className="w-full rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 outline-none" />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{es ? "Grasa (g)" : "Fat (g)"}</span>
              <input name="fatG" type="number" defaultValue={nutrition?.fatG ?? ""} className="w-full rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 outline-none" />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{es ? "Comidas/día" : "Meals/day"}</span>
              <input name="mealsPerDay" type="number" defaultValue={nutrition?.mealsPerDay ?? ""} className="w-full rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 outline-none" />
            </label>
          </div>
          <label className="block">
            <span className="text-xs text-[var(--ink-muted)]">{es ? "Estructura del día (desayuno, pre-entreno, post, cena…)" : "Daily structure (breakfast, pre-workout, post, dinner…)"}</span>
            <textarea name="mealPlan" defaultValue={nutrition?.mealPlan ?? ""} rows={4} className="w-full rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 outline-none" />
          </label>
          <label className="block">
            <span className="text-xs text-[var(--ink-muted)]">{es ? "Suplementación" : "Supplementation"}</span>
            <input name="supplements" defaultValue={nutrition?.supplements ?? ""} className="w-full rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 outline-none" />
          </label>
          <label className="block">
            <span className="text-xs text-[var(--ink-muted)]">{es ? "Restricciones / alergias" : "Restrictions / allergies"}</span>
            <input name="restrictions" defaultValue={nutrition?.restrictions ?? ""} className="w-full rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 outline-none" />
          </label>
          <label className="block">
            <span className="text-xs text-[var(--ink-muted)]">{es ? "Notas" : "Notes"}</span>
            <textarea name="notes" defaultValue={nutrition?.notes ?? ""} rows={2} className="w-full rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 outline-none" />
          </label>
          <Button type="submit" size="sm">{es ? "Guardar plan" : "Save plan"}</Button>
        </form>
      </Card>

      {/* Latest check-ins ───────────────────────────────────── */}
      <Card>
        <h2 className="font-semibold text-lg mb-3">{es ? "Check-ins recientes" : "Recent check-ins"}</h2>
        {checkIns.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)]">{es ? "Aún no ha enviado ninguno." : "None sent yet."}</p>
        ) : (
          <div className="space-y-4">
            {checkIns.map((c) => (
              <div key={c.id} className="border-l-2 border-[var(--primary)] pl-3">
                <div className="text-xs text-[var(--ink-muted)]">{es ? "Semana del" : "Week of"} {c.weekOf.toISOString().slice(0, 10)}</div>
                <div className="mt-1 flex gap-3 text-xs">
                  {c.energy != null && <span>⚡ {c.energy}/5</span>}
                  {c.sleep != null && <span>😴 {c.sleep}/5</span>}
                  {c.stress != null && <span>🔥 {c.stress}/5</span>}
                  {c.motivation != null && <span>💪 {c.motivation}/5</span>}
                  {c.weightKg != null && <span>{c.weightKg}kg</span>}
                </div>
                {c.weekSummary && <div className="text-sm mt-1 whitespace-pre-wrap">{c.weekSummary}</div>}
                {c.questions && (
                  <div className="text-sm mt-1 bg-yellow-50 border-l-2 border-yellow-300 pl-2 py-1">
                    <span className="font-semibold text-yellow-800">{es ? "Pregunta:" : "Question:"}</span> {c.questions}
                  </div>
                )}
                <form action={replyToCheckIn} className="mt-2 flex gap-2">
                  <input type="hidden" name="athleteId" value={id} />
                  <input type="hidden" name="id" value={c.id} />
                  <textarea
                    name="coachReply"
                    defaultValue={c.coachReply ?? ""}
                    placeholder={es ? "Responder..." : "Reply..."}
                    rows={2}
                    className="flex-1 rounded-lg border border-[var(--border)] bg-white px-2 py-1 text-sm outline-none"
                  />
                  <button type="submit" className="text-xs bg-[var(--primary)] text-white rounded-lg px-3 py-1 self-end">{es ? "Enviar" : "Send"}</button>
                </form>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Measurements chart ─────────────────────────────────── */}
      {measurements.length > 0 && (
        <Card>
          <h2 className="font-semibold text-lg mb-3">{es ? "Medidas" : "Measurements"}</h2>
          <MeasurementChart data={measurements.map((m) => ({
            date: m.date.toISOString().slice(0, 10),
            weightKg: m.weightKg,
            waistCm: m.waistCm,
            bodyFatPct: m.bodyFatPct,
          }))} />
        </Card>
      )}

      {/* Habits ─────────────────────────────────────────────── */}
      <Card>
        <h2 className="font-semibold text-lg mb-3">{es ? "Hábitos asignados" : "Assigned habits"}</h2>
        <form action={createHabit} className="flex flex-wrap gap-2 mb-3">
          <input type="hidden" name="athleteId" value={id} />
          <input name="icon" placeholder="🎯" maxLength={2} className="w-16 rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 text-sm outline-none text-center" />
          <input name="name" placeholder={es ? "Nombre del hábito" : "Habit name"} required className="flex-1 min-w-[10rem] rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-sm outline-none" />
          <input name="targetPerWeek" type="number" min={1} max={7} defaultValue={7} className="w-16 rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 text-sm outline-none" />
          <Button type="submit" size="sm">{es ? "Añadir" : "Add"}</Button>
        </form>
        {habits.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)]">{es ? "Sin hábitos aún." : "No habits yet."}</p>
        ) : (
          <ul className="space-y-1">
            {habits.map((h) => {
              const doneCount = habitLogs.filter((l) => l.habitId === h.id && l.completed).length;
              return (
                <li key={h.id} className="flex items-center justify-between text-sm py-1">
                  <span>{h.icon} {h.name} <span className="text-[var(--ink-muted)] text-xs">(x{h.targetPerWeek}/{es ? "sem" : "wk"} · {doneCount} {es ? "en 30d" : "in 30d"})</span></span>
                  <form action={deleteHabit}>
                    <input type="hidden" name="athleteId" value={id} />
                    <input type="hidden" name="id" value={h.id} />
                    <button type="submit" className="text-xs text-[var(--danger)] hover:underline">{es ? "borrar" : "delete"}</button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* Progress photos gallery ────────────────────────────── */}
      {photos.length > 0 && (
        <Card>
          <h2 className="font-semibold text-lg mb-3">{es ? "Fotos de progreso" : "Progress photos"}</h2>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {photos.map((p) => (
              <div key={p.id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.dataUrl} alt={p.angle ?? "progress"} className="w-full aspect-square object-cover rounded-lg" />
                <div className="text-[0.65rem] text-center mt-1 text-[var(--ink-muted)]">
                  {p.takenAt.toISOString().slice(0, 10)}{p.weightKg != null ? ` · ${p.weightKg}kg` : ""}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
