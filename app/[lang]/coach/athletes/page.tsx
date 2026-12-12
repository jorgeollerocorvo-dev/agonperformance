import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getDictionary, hasLocale } from "../../dictionaries";
import { getCoachContext, athleteScope } from "@/lib/coach-access";
import { assessEmailForClientLink } from "@/lib/athlete-linking";
import DeleteAthleteButton from "@/components/DeleteAthleteButton";

export default async function AthletesPage({ params, searchParams }: PageProps<"/[lang]/coach/athletes">) {
  const { lang } = await params;
  const sp = await searchParams;
  const formError = typeof sp?.error === "string" ? sp.error : null;
  if (!hasLocale(lang)) notFound();
  const dict = await getDictionary(lang);
  const session = await auth();
  if (!session?.user?.id) redirect(`/${lang}/login?next=${encodeURIComponent(`/${lang}/coach/athletes`)}`);
  const coachProfile = await prisma.coachProfile.findUnique({
    where: { userId: session.user.id },
  });
  if (!coachProfile) notFound();

  // Access scope: Jorge (admin) sees every coach's roster; any other coach
  // sees only their own athletes. The owning coach's name is included so the
  // admin can tell whose client is whose.
  const ctx = await getCoachContext(session);
  const athletes = await prisma.athlete.findMany({
    where: athleteScope(ctx),
    orderBy: { createdAt: "desc" },
    include: ctx.isAdmin
      ? { coachProfile: { select: { user: { select: { displayName: true, fullName: true } } } } }
      : undefined,
  });

  // Standard #4: fire-and-forget promotion of stable movements (>24h with a
  // demo URL) into this coach's CoachMovement library. Runs in the background
  // so it never adds latency to the athletes page load.
  void (async () => {
    try {
      const { promoteStableMovementsToCoachLibrary } = await import("@/lib/promote-movements");
      await promoteStableMovementsToCoachLibrary(coachProfile.id);
    } catch {
      /* standard #1: page loads must never fail from a side-effect */
    }
  })();

  async function createAthlete(formData: FormData) {
    "use server";
    const s = await auth();
    if (!s?.user?.id) return;
    const cp = await prisma.coachProfile.findUnique({ where: { userId: s.user.id } });
    if (!cp) return;

    const fullName = String(formData.get("fullName") ?? "").trim();
    if (!fullName) redirect(`/${lang}/coach/athletes?error=name`);

    const email = String(formData.get("email") ?? "").toLowerCase().trim() || null;
    const phone = String(formData.get("phone") ?? "").trim() || null;
    const sex = (String(formData.get("sex") ?? "").trim() || null) as "M" | "F" | null;
    const ageRaw = String(formData.get("age") ?? "").trim();
    const heightRaw = String(formData.get("heightCm") ?? "").trim();
    const weightRaw = String(formData.get("weightKg") ?? "").trim();
    const dobRaw = String(formData.get("dob") ?? "").trim();
    const division = String(formData.get("division") ?? "").trim() || null;
    const goals = String(formData.get("goals") ?? "").trim() || null;
    const notes = String(formData.get("notes") ?? "").trim() || null;

    // Generate a unique athleteKey slug
    const base = fullName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "athlete";
    let athleteKey = base;
    let suffix = 0;
    while (await prisma.athlete.findUnique({ where: { athleteKey } })) {
      suffix += 1;
      athleteKey = `${base}_${suffix}`;
    }

    // Optional client login account (email + password). Coach decides at create-time.
    const createLogin = formData.get("createLogin") === "on";
    const loginPassword = String(formData.get("loginPassword") ?? "");

    // Pre-flight validation so we redirect BEFORE opening the transaction.
    // When a login is requested and the email already has an account, LINK
    // that existing account instead of refusing (the orphan-signup case),
    // unless it's a coach account or already another coach's client.
    let existingUserId: string | null = null;
    if (createLogin) {
      if (!email) redirect(`/${lang}/coach/athletes?error=login_email`);
      if (loginPassword.length < 6) redirect(`/${lang}/coach/athletes?error=login_password`);
      const assessment = await assessEmailForClientLink(email!, null);
      if (assessment && !assessment.ok) {
        redirect(`/${lang}/coach/athletes?error=${assessment.reason === "is_coach" ? "email_is_coach" : "email_linked_elsewhere"}`);
      }
      if (assessment?.ok) existingUserId = assessment.userId;
    }

    // Wrap the full athlete-plus-login creation in a transaction so we never
    // end up with a User but no Athlete, or an Athlete + userId but no
    // AthleteLink (the exact failure mode that broke Shaima/Tarek/others).
    const athlete = await prisma.$transaction(async (tx) => {
      let userId: string | null = null;

      if (createLogin) {
        const hash = await bcrypt.hash(loginPassword, 10);
        if (existingUserId) {
          // Reuse the existing account: set the password the coach typed so
          // there's a known credential, and make sure it has the CLIENT role.
          await tx.user.update({ where: { id: existingUserId }, data: { passwordHash: hash } });
          await tx.userRole.upsert({
            where: { userId_role: { userId: existingUserId, role: "CLIENT" } },
            create: { userId: existingUserId, role: "CLIENT" },
            update: {},
          });
          userId = existingUserId;
        } else {
          const u = await tx.user.create({
            data: {
              email,
              passwordHash: hash,
              fullName,
              displayName: fullName,
              preferredLanguage: lang === "es" ? "ES" : lang === "ar" ? "AR" : "EN",
              roles: { create: [{ role: "CLIENT" }] },
            },
          });
          userId = u.id;
        }
      }

      // Auto-assign the next human-readable number (#1, #2…) within this
      // coach's roster. We take max+1 instead of count+1 so numbers are
      // stable across deletions.
      const maxRow = await tx.athlete.findFirst({
        where: { coachProfileId: cp.id, clientNumber: { not: null } },
        orderBy: { clientNumber: "desc" },
        select: { clientNumber: true },
      });
      const clientNumber = (maxRow?.clientNumber ?? 0) + 1;

      const created = await tx.athlete.create({
        data: {
          athleteKey,
          coachProfileId: cp.id,
          clientNumber,
          userId,
          fullName,
          email,
          phone,
          sex,
          age: ageRaw ? parseInt(ageRaw, 10) || null : null,
          dob: dobRaw ? new Date(dobRaw) : null,
          heightCm: heightRaw ? parseInt(heightRaw, 10) || null : null,
          weightKg: weightRaw ? parseFloat(weightRaw) || null : null,
          division,
          goals,
          notes,
        },
      });

      // Bridge row so the athlete's "Today" view finds their program.
      // Upsert to survive partial-past-attempt leftovers.
      if (userId) {
        await tx.athleteLink.upsert({
          where: { userId_athleteId: { userId, athleteId: created.id } },
          create: { userId, athleteId: created.id, active: true },
          update: { active: true },
        });
      }

      return created;
    }, { timeout: 15_000, maxWait: 5_000 });

    redirect(`/${lang}/coach/athletes/${athlete.id}${createLogin ? (existingUserId ? "?loginLinked=1" : "?accountCreated=1") : ""}`);
  }

  async function deleteAthlete(formData: FormData) {
    "use server";
    const s = await auth();
    if (!s?.user?.id) return;
    const dctx = await getCoachContext(s);
    if (!dctx.coachProfile) return;

    const athleteId = String(formData.get("athleteId") ?? "");
    if (!athleteId) return;

    // Verify the athlete belongs to this coach — unless the caller is Jorge,
    // who may delete any client.
    const athlete = await prisma.athlete.findUnique({
      where: { id: athleteId },
      select: { coachProfileId: true, fullName: true, userId: true },
    });
    if (!athlete) return;
    if (!dctx.isAdmin && athlete.coachProfileId !== dctx.coachProfile.id) return;

    // Delete in transaction to handle all related data.
    // Refactor note: the previous version used a triple-nested loop to delete
    // SessionLog rows one-at-a-time (programs → weeks → sessions), which
    // meant N+1 round trips to the DB. On Neon that easily blew past the
    // default 5s Prisma transaction timeout for any athlete with a real
    // training history. Now: one deleteMany with an IN-list of session ids
    // (single round trip) followed by the parent cascades.
    await prisma.$transaction(async (tx) => {
      const sessions = await tx.programSession.findMany({
        where: { programWeek: { program: { athleteId } } },
        select: { id: true },
      });
      const sessionIds = sessions.map((s) => s.id);
      if (sessionIds.length > 0) {
        await tx.sessionLog.deleteMany({ where: { programSessionId: { in: sessionIds } } });
      }

      // Programs, weeks, sessions, blocks, movements all cascade from Program
      // via Prisma's onDelete: Cascade — one deleteMany here clears the tree.
      await tx.program.deleteMany({ where: { athleteId } });
      await tx.athleteLink.deleteMany({ where: { athleteId } });
      await tx.athlete.delete({ where: { id: athleteId } });

      if (athlete.userId) {
        await tx.user.delete({ where: { id: athlete.userId } }).catch(() => {});
      }
    }, { timeout: 60_000, maxWait: 10_000 });

    revalidatePath(`/${lang}/coach/athletes`, "layout");
    redirect(`/${lang}/coach/athletes`);
  }

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">{dict.nav.athletes}</h1>

      {formError && (
        <div className="rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/30 text-[var(--danger)] px-3 py-2 text-sm">
          {formError === "name" && (lang === "es" ? "El nombre es obligatorio." : "Name is required.")}
          {formError === "login_email" && (lang === "es" ? "Hace falta un correo para crear el acceso." : "An email is required to create a login.")}
          {formError === "login_password" && (lang === "es" ? "La contraseña debe tener al menos 6 caracteres." : "Password must be at least 6 characters.")}
          {formError === "email_is_coach" && (lang === "es" ? "Ese correo pertenece a una cuenta de entrenador y no puede vincularse como cliente." : "That email belongs to a coach account and can't be linked as a client.")}
          {formError === "email_linked_elsewhere" && (lang === "es" ? "Ese correo ya está vinculado a otro atleta." : "That email is already linked to another athlete.")}
        </div>
      )}

      <form action={createAthlete} className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 grid gap-3 grid-cols-1 sm:grid-cols-2">
        <h2 className="text-lg font-medium sm:col-span-2">{dict.coach.addAthlete}</h2>

        <Field label={dict.auth.name}>
          <input name="fullName" required className={inputCls} />
        </Field>
        <Field label={dict.auth.email}>
          <input name="email" type="email" className={inputCls} />
        </Field>
        <Field label={dict.coach.phone}>
          <input name="phone" className={inputCls} />
        </Field>
        <Field label={dict.coach.sex}>
          <select name="sex" className={inputCls}>
            <option value="">—</option>
            <option value="M">M</option>
            <option value="F">F</option>
          </select>
        </Field>
        <Field label={dict.coach.age}>
          <input name="age" type="number" min={0} max={120} className={inputCls} />
        </Field>
        <Field label={dict.coach.birthDate}>
          <input name="dob" type="date" className={inputCls} />
        </Field>
        <Field label={dict.coach.height}>
          <input name="heightCm" type="number" min={100} max={250} className={inputCls} />
        </Field>
        <Field label={dict.coach.weight}>
          <input name="weightKg" type="number" step="0.1" min={20} max={300} className={inputCls} />
        </Field>
        <Field label={dict.coach.division} full>
          <input name="division" placeholder="e.g. Masters 55-59" className={inputCls} />
        </Field>
        <Field label={dict.coach.goals} full>
          <textarea name="goals" rows={2} className={inputCls} />
        </Field>
        <Field label={dict.coach.notes} full>
          <textarea name="notes" rows={2} className={inputCls} />
        </Field>

        <fieldset className="sm:col-span-2 rounded-xl border border-[var(--border)] p-4 bg-[var(--surface-2)]/40">
          <legend className="px-2 text-sm font-semibold">{dict.coach.clientLogin ?? "Client login (optional)"}</legend>
          <p className="text-xs text-[var(--ink-muted)] mb-3">
            {dict.coach.clientLoginHint ?? "Tick this to give your athlete an account so they can log in and see their daily workout. The email above is used as the login. They can change the password themselves later."}
          </p>
          <label className="flex items-center gap-2 text-sm mb-3">
            <input type="checkbox" name="createLogin" />
            {dict.coach.createLogin ?? "Create login account for this athlete"}
          </label>
          <Field label={dict.coach.tempPassword ?? "Temporary password (min 6)"}>
            <input name="loginPassword" type="text" minLength={6} className={inputCls} placeholder="e.g. starter1234" />
          </Field>
        </fieldset>

        <div className="sm:col-span-2">
          <button className="rounded-full bg-[var(--primary)] text-white px-5 py-2.5 font-semibold hover:bg-[var(--primary-hover)]">
            {dict.coach.create}
          </button>
        </div>
      </form>

      {athletes.length === 0 ? (
        <p className="text-sm text-[var(--ink-muted)]">{dict.coach.noAthletes}</p>
      ) : (
        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          {athletes.map((a) => {
            const ownerCoach = ctx.isAdmin
              ? ((a as { coachProfile?: { user?: { displayName: string | null; fullName: string | null } } }).coachProfile?.user)
              : null;
            const ownerName = ownerCoach?.displayName ?? ownerCoach?.fullName ?? null;
            return (
            <li key={a.id}>
              <div className="flex items-center justify-between px-4 py-3 hover:bg-[var(--surface-2)] gap-4">
                <Link href={`/${lang}/coach/athletes/${a.id}`} className="flex-1 hover:opacity-80 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    {a.clientNumber != null && (
                      <span className="text-xs font-bold tabular-nums rounded-md bg-[var(--ink)] text-[var(--bg)] px-1.5 py-0.5">
                        #{a.clientNumber}
                      </span>
                    )}
                    <div className="font-medium">{a.fullName}</div>
                    <StatusBadge status={a.status} />
                    {ctx.isAdmin && ownerName && (
                      <span className="text-xs rounded-full bg-[var(--primary-soft)] text-[var(--primary)] px-2 py-0.5">
                        {ownerName}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--ink-muted)] truncate mt-0.5">
                    {[a.sex, a.age ? `${a.age} y/o` : null, a.division, a.email].filter(Boolean).join(" · ")}
                  </div>
                </Link>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm text-[var(--ink-subtle)]">→</span>
                  <DeleteAthleteButton athleteId={a.id} athleteName={a.fullName} lang={lang} deleteAction={deleteAthlete} />
                </div>
              </div>
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const inputCls =
  "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";

/** Status tag — colour-coded pill. Hides ACTIVE (default) to reduce noise. */
function StatusBadge({ status }: { status: string }) {
  if (status === "ACTIVE") return null;
  const map: Record<string, string> = {
    NEW: "bg-emerald-100 text-emerald-800",
    PAUSED: "bg-amber-100 text-amber-800",
    AT_RISK: "bg-red-100 text-red-800",
    ON_STREAK: "bg-indigo-100 text-indigo-800",
    ARCHIVED: "bg-slate-200 text-slate-700",
  };
  const label: Record<string, string> = {
    NEW: "nuevo",
    PAUSED: "pausado",
    AT_RISK: "en riesgo",
    ON_STREAK: "🔥 racha",
    ARCHIVED: "archivado",
  };
  return (
    <span className={`text-[0.6rem] font-bold uppercase tracking-wider rounded-full px-2 py-0.5 ${map[status] ?? "bg-slate-100 text-slate-700"}`}>
      {label[status] ?? status.toLowerCase()}
    </span>
  );
}

function Field({ label, full, children }: { label: string; full?: boolean; children: React.ReactNode }) {
  return (
    <label className={`block text-sm ${full ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-zinc-600 dark:text-zinc-400">{label}</span>
      {children}
    </label>
  );
}
