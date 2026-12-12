import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getDictionary, hasLocale } from "../../../dictionaries";
import { Card, Button, Pill } from "@/components/ui/Card";
import { hasAIKey } from "@/lib/ai-parse-program";
import { ACCEPTED_MIME_TYPES } from "@/lib/parse-document";
import { importAndCreateProgram } from "../../import/actions";
import { aiImportEnabled } from "@/lib/features";
import { deleteProgram } from "../../programs/[id]/actions";
import DeleteProgramButton from "@/components/DeleteProgramButton";
import AthleteProfileEditor from "@/components/AthleteProfileEditor";
import CoachAssignmentPicker from "@/components/CoachAssignmentPicker";
import { reassignAthleteToCoach } from "../../../admin/coaches/[coachId]/actions";
import { isJorge } from "@/lib/jorge";
import { getCoachContext, athleteScope } from "@/lib/coach-access";
import { assessEmailForClientLink, linkExistingUserToAthlete } from "@/lib/athlete-linking";
import Tabs from "@/components/Tabs";
import ClientPasswordPanel from "./ClientPasswordPanel";

async function deleteProgramAction(formData: FormData) {
  "use server";
  const programId = String(formData.get("programId") ?? "");
  if (programId) await deleteProgram(programId);
}

export default async function AthleteDetail({ params, searchParams }: PageProps<"/[lang]/coach/athletes/[id]">) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = await getDictionary(lang);
  const sp = await searchParams;
  const importError = typeof sp?.importError === "string" ? decodeURIComponent(sp.importError) : null;
  const importedId = typeof sp?.importedId === "string" ? sp.importedId : null;

  const session = await auth();
  if (!session?.user?.id) redirect(`/${lang}/login?next=${encodeURIComponent(`/${lang}/coach/athletes/${id}`)}`);

  const coachProfile = await prisma.coachProfile.findUnique({ where: { userId: session.user.id } });
  if (!coachProfile) notFound();

  // Jorge (admin) may open any coach's athlete; others are scoped to their own.
  const ctx = await getCoachContext(session);

  const aiReady = hasAIKey();
  const showImport = aiImportEnabled();

  const athlete = await prisma.athlete.findFirst({
    where: { id, ...athleteScope(ctx) },
    include: {
      user: true,
      programs: { orderBy: { startDate: "desc" } },
      testResults: { orderBy: { date: "desc" }, take: 10, include: { movement: true } },
    },
  });
  if (!athlete) notFound();

  // Jorge-only: fetch every coach profile for the reassignment picker.
  const jorgeMode = isJorge(session);
  const allCoachesForPicker = jorgeMode
    ? await prisma.coachProfile.findMany({
        include: { user: { select: { displayName: true, fullName: true, email: true } } },
        orderBy: [{ user: { displayName: "asc" } }],
      })
    : [];
  const coachPickerOptions = allCoachesForPicker.map((c) => ({
    id: c.id,
    name: c.user.displayName ?? c.user.fullName ?? c.user.email ?? "Unnamed coach",
  }));

  // Resolve the active program (if any) so the header can offer a one-click
  // "open program" button — WITHOUT force-redirecting away from the profile.
  // This page used to auto-redirect to the program builder whenever
  // activeProgramId was set, which made the Perfil / Acceso cliente tabs
  // (email + password reset) unreachable for any athlete with an active
  // program — e.g. the Nature Diet demo client. The Programas tab and this
  // button both link to the program, so no reachability is lost.
  let activeProgramId: string | null = null;
  if (athlete.activeProgramId) {
    const activeProgram = await prisma.program.findFirst({
      where: {
        OR: [{ id: athlete.activeProgramId }, { programKey: athlete.activeProgramId }],
        athleteId: athlete.id,
      },
      select: { id: true },
    });
    activeProgramId = activeProgram?.id ?? null;
  }

  const accountCreated = sp?.accountCreated === "1" || sp?.loginCreated === "1";
  const accountLinked = sp?.loginLinked === "1" || sp?.accountLinked === "1";
  const passwordReset = sp?.passwordReset === "1";

  async function updateAthlete(formData: FormData) {
    "use server";
    const s = await auth();
    if (!s?.user?.id) return;
    const langParam = String(formData.get("lang") ?? lang);
    const athleteId = String(formData.get("athleteId") ?? id);
    const actx = await getCoachContext(s);
    if (!actx.coachProfile) return;
    const a = await prisma.athlete.findFirst({ where: { id: athleteId, ...athleteScope(actx) } });
    if (!a) return;

    const fullName = String(formData.get("fullName") ?? "").trim() || a.fullName;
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

    await prisma.athlete.update({
      where: { id: a.id },
      data: {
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

    // If athlete has a user account, also update the user's email and fullName
    if (a.userId) {
      await prisma.user.update({
        where: { id: a.userId },
        data: {
          email: email || undefined,
          fullName,
          displayName: fullName,
        },
      });
    }

    redirect(`/${langParam}/coach/athletes/${athleteId}`);
  }

  async function createLoginForAthlete(formData: FormData) {
    "use server";
    const s = await auth();
    if (!s?.user?.id) return;
    const langParam = String(formData.get("lang") ?? lang);
    const athleteId = String(formData.get("athleteId") ?? id);
    const actx = await getCoachContext(s);
    if (!actx.coachProfile) return;
    const a = await prisma.athlete.findFirst({ where: { id: athleteId, ...athleteScope(actx) } });
    if (!a) return;

    const email = String(formData.get("loginEmail") ?? "").toLowerCase().trim();
    const password = String(formData.get("loginPassword") ?? "");
    if (!email) redirect(`/${langParam}/coach/athletes/${athleteId}?loginErr=email`);
    if (password.length < 6) redirect(`/${langParam}/coach/athletes/${athleteId}?loginErr=short`);

    // If an account already exists for this email, LINK it to this athlete
    // instead of refusing. This is the common case the coach hits after a
    // client self-registered (an orphan login with no roster entry). Guard
    // against hijacking a coach account or another coach's client.
    const assessment = await assessEmailForClientLink(email, a.id);
    if (assessment && !assessment.ok) {
      redirect(`/${langParam}/coach/athletes/${athleteId}?loginErr=${assessment.reason}`);
    }

    const hash = await bcrypt.hash(password, 10);
    const linkedExisting = assessment?.ok === true;

    // Wrap the login setup in a transaction: user creation/linking, athlete
    // linking (via userId), and AthleteLink insertion must all succeed or
    // all fail. Previously these ran sequentially — if any middle step
    // errored the athlete ended up half-linked and couldn't see workouts.
    await prisma.$transaction(async (tx) => {
      if (assessment?.ok) {
        // Existing account → attach it (and set the password the coach typed,
        // so there's a predictable credential to hand the client).
        await linkExistingUserToAthlete(tx, {
          userId: assessment.userId,
          athleteId: a.id,
          email,
          passwordHash: hash,
        });
        return;
      }
      const u = await tx.user.create({
        data: {
          email,
          passwordHash: hash,
          fullName: a.fullName,
          displayName: a.fullName,
          preferredLanguage: langParam === "es" ? "ES" : langParam === "ar" ? "AR" : "EN",
          roles: { create: [{ role: "CLIENT" }] },
        },
      });
      await tx.athlete.update({
        where: { id: a.id },
        data: { userId: u.id, email },
      });
      // upsert instead of create so a leftover row from a partial past attempt
      // doesn't unique-conflict here — the invariant is 'exactly one active link'.
      await tx.athleteLink.upsert({
        where: { userId_athleteId: { userId: u.id, athleteId: a.id } },
        create: { userId: u.id, athleteId: a.id, active: true },
        update: { active: true },
      });
    }, { timeout: 15_000, maxWait: 5_000 });

    redirect(`/${langParam}/coach/athletes/${athleteId}?${linkedExisting ? "loginLinked=1" : "loginCreated=1"}`);
  }

  async function importProgramForAthlete(formData: FormData) {
    "use server";
    // Force athleteId to this page's athlete — coach can't accidentally assign to another
    formData.set("athleteId", id);
    const result = await importAndCreateProgram(formData);
    if (result.error) {
      redirect(`/${lang}/coach/athletes/${id}?importError=${encodeURIComponent(result.error)}`);
    }
    if (result.previewId) {
      // Stay on the athlete page so the coach sees the new program appear in the list below
      redirect(`/${lang}/coach/athletes/${id}?importedId=${result.previewId}#programs`);
    }
  }

  const toDateStr = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

  return (
    <div className="space-y-8">
      <Link href={`/${lang}/coach/athletes`} className="text-sm text-zinc-500 hover:underline">← {dict.nav.athletes}</Link>

      <header className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl sm:text-3xl font-semibold flex items-center gap-3">
          {athlete.clientNumber != null && (
            <span className="text-base font-bold tabular-nums rounded-lg bg-[var(--ink)] text-[var(--bg)] px-2 py-1">
              #{athlete.clientNumber}
            </span>
          )}
          {athlete.fullName}
        </h1>
        <span className="text-sm text-zinc-500">{athlete.division ?? ""}</span>
        <div className="ml-auto flex gap-2">
          {activeProgramId && (
            <Link href={`/${lang}/coach/programs/${activeProgramId}`} className="text-xs rounded-full bg-[var(--primary)] text-white px-3 py-1.5 font-semibold hover:bg-[var(--primary-hover)]">
              🏋️ {lang === "es" ? "Abrir programa" : "Open program"}
            </Link>
          )}
          <Link href={`/${lang}/coach/athletes/${id}/evolution`} className="text-xs rounded-full bg-[var(--primary-soft)] text-[var(--primary)] px-3 py-1.5 font-semibold hover:opacity-80">
            📈 {lang === "es" ? "Evolución" : "Evolution"}
          </Link>
          <Link href={`/${lang}/coach/athletes/${id}/engagement`} className="text-xs rounded-full bg-[var(--primary-soft)] text-[var(--primary)] px-3 py-1.5 font-semibold hover:opacity-80">
            📊 {lang === "es" ? "Progreso" : "Progress"}
          </Link>
        </div>
      </header>

      {/* Tabbed sections so the 3 big cards (profile · programs · client
          access · admin) don't all render at once — standard: avoid over-
          information. */}
      {(() => { const t = typeof sp?.tab === "string" ? sp.tab : "profile"; return (
      <>
      <Tabs
        tabs={[
          { id: "profile", label: lang === "es" ? "Perfil" : "Profile", icon: "👤" },
          { id: "programs", label: lang === "es" ? "Programas" : "Programs", icon: "📋", badge: athlete.programs.length || undefined },
          { id: "access", label: lang === "es" ? "Acceso cliente" : "Client access", icon: "🔑" },
          { id: "admin", label: "Admin", icon: "⚙️", hidden: !jorgeMode },
        ]}
        currentTab={t}
        basePath={`/${lang}/coach/athletes/${id}`}
      />

      {t === "profile" && (
      <AthleteProfileEditor
        athlete={athlete}
        dict={dict}
        updateAthlete={updateAthlete}
        inputCls={inputCls}
        lang={lang}
        athleteId={id}
      />)}

      {t === "admin" && jorgeMode && (
        <Card>
          <div className="flex items-baseline justify-between gap-2 mb-2 flex-wrap">
            <h2 className="text-lg font-semibold">👤 Assign coach</h2>
            <span className="text-xs text-[var(--ink-muted)]">Admin only</span>
          </div>
          <p className="text-sm text-[var(--ink-muted)] mb-3">
            Assign or change this athlete&apos;s coach. Programs and history follow the athlete automatically. Pick a coach and press Save — even if it&apos;s the same one, saving confirms the assignment.
          </p>
          <CoachAssignmentPicker
            athleteId={athlete.id}
            athleteName={athlete.fullName}
            currentCoachProfileId={coachProfile.id}
            coachOptions={coachPickerOptions}
            lang={lang}
            action={reassignAthleteToCoach}
          />
        </Card>
      )}

      {t === "access" && (
      <Card>
        <div className="flex items-baseline justify-between gap-2 mb-2 flex-wrap">
          <h2 className="text-lg font-semibold">{dict.coach.clientLogin ?? "Client login"}</h2>
          {athlete.user ? (
            <Pill color="success">✓ {dict.coach.linked ?? "Linked"}</Pill>
          ) : (
            <Pill color="soft">{dict.coach.notLinked ?? "Not yet"}</Pill>
          )}
        </div>

        {accountCreated && (
          <div className="mb-3 rounded-xl bg-[var(--success-soft)] border border-[var(--success)]/30 text-[var(--success)] px-3 py-2 text-sm">
            ✓ {dict.coach.accountCreated ?? "Login created. Tell the athlete to log in with their email and the password you set."}
          </div>
        )}
        {accountLinked && (
          <div className="mb-3 rounded-xl bg-[var(--success-soft)] border border-[var(--success)]/30 text-[var(--success)] px-3 py-2 text-sm">
            ✓ {lang === "es"
              ? "Se encontró una cuenta con ese correo y se vinculó a este atleta. La contraseña que escribiste ya funciona para iniciar sesión."
              : "Found an existing account with that email and linked it to this athlete. The password you set now works for login."}
          </div>
        )}
        {passwordReset && (
          <div className="mb-3 rounded-xl bg-[var(--success-soft)] border border-[var(--success)]/30 text-[var(--success)] px-3 py-2 text-sm">
            ✓ {dict.coach.passwordReset ?? "Password reset."}
          </div>
        )}
        {sp?.loginErr === "email" && <div className="mb-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/30 text-[var(--danger)] px-3 py-2 text-sm">{lang === "es" ? "El correo es obligatorio." : "Email is required."}</div>}
        {sp?.loginErr === "short" && <div className="mb-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/30 text-[var(--danger)] px-3 py-2 text-sm">{lang === "es" ? "La contraseña debe tener al menos 6 caracteres." : "Password must be at least 6 characters."}</div>}
        {sp?.loginErr === "is_coach" && <div className="mb-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/30 text-[var(--danger)] px-3 py-2 text-sm">{lang === "es" ? "Ese correo pertenece a una cuenta de entrenador y no puede vincularse como cliente." : "That email belongs to a coach account and can't be linked as a client."}</div>}
        {sp?.loginErr === "linked_elsewhere" && <div className="mb-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/30 text-[var(--danger)] px-3 py-2 text-sm">{lang === "es" ? "Ese correo ya está vinculado a otro atleta." : "That email is already linked to another athlete."}</div>}

        {athlete.user ? (
          <>
            <ClientPasswordPanel
              athleteId={id}
              email={athlete.user.email}
              labels={{
                title: lang === "es" ? "Acceso del cliente" : "Client login & password",
                emailLabel: dict.auth.email ?? "Email",
                cantShowOld:
                  lang === "es"
                    ? "Ya hay una contraseña guardada y está cifrada, así que la anterior no se puede mostrar. Puedes establecer una nueva aquí."
                    : "A password is already set and stored encrypted, so the old one can't be shown. You can set a new one here.",
                newPassword: dict.coach.newPassword ?? "New password (min 6)",
                save: lang === "es" ? "Guardar contraseña" : "Save new password",
                saving: lang === "es" ? "Guardando…" : "Saving…",
                updatedFor: lang === "es" ? "Contraseña actualizada para" : "Password updated for",
                copyExactly:
                  lang === "es" ? "Contraseña nueva (cópiala tal cual):" : "New password (copy it exactly):",
                loginHint:
                  lang === "es"
                    ? "Inicia sesión en /login con este correo y esta contraseña."
                    : "Log in at /login with this email and this password.",
              }}
            />
          </>
        ) : (
          <>
            <p className="text-sm text-[var(--ink-muted)] mb-3">
              {dict.coach.loginCreateHint ?? "Give this athlete an account so they can log in and see their daily workout. They can change the password themselves once logged in."}
            </p>
            <form action={createLoginForAthlete} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end">
              <label className="text-sm">
                <span className="block text-xs text-[var(--ink-muted)] mb-1">{dict.auth.email}</span>
                <input name="loginEmail" type="email" required defaultValue={athlete.email ?? ""} className={inputCls} />
              </label>
              <label className="text-sm">
                <span className="block text-xs text-[var(--ink-muted)] mb-1">{dict.coach.tempPassword ?? "Password (min 6)"}</span>
                <input name="loginPassword" type="text" minLength={6} required className={inputCls} />
              </label>
              <Button type="submit">{dict.coach.createLogin ?? "Create login"}</Button>
            </form>
          </>
        )}
      </Card>)}

      {t === "programs" && (
      <section id="programs" className="space-y-3 scroll-mt-24">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">{dict.nav.programs}</h2>
          <Link href={`/${lang}/coach/programs/new?athleteId=${id}`} className="text-sm text-[var(--primary)] hover:underline">
            + {dict.coach.newProgram}
          </Link>
        </div>

        {importedId && (
          <Card className="bg-[var(--success-soft)] border-[var(--success)]/30">
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <div>
                <div className="font-semibold text-[var(--success)]">✓ {dict.coach.programCreated ?? "Program created from your upload"}</div>
                <p className="text-sm text-[var(--ink)] mt-1">{dict.coach.programCreatedHint ?? "Scroll down to see it. Open it to review weeks, days, and movements — every exercise has a YouTube search link ready."}</p>
              </div>
              <Link
                href={`/${lang}/coach/programs/${importedId}`}
                className="rounded-full bg-[var(--primary)] text-white px-4 py-2 text-sm font-semibold hover:bg-[var(--primary-hover)]"
              >
                {dict.coach.openProgram ?? "Open program →"}
              </Link>
            </div>
          </Card>
        )}

        {/* Import-from-document card — hidden when AI import is disabled */}
        {showImport && (
        <Card>
          <h3 className="font-semibold text-base mb-1">{dict.coach.importProgram ?? "Import program"}</h3>
          <p className="text-sm text-[var(--ink-muted)] mb-3">
            {dict.coach.importIntro ?? "Upload a Word, Excel, or PDF document — we'll turn it into a structured program for this athlete, with YouTube demo search attached to every movement."}
          </p>
          {!aiReady && (
            <div className="mb-3 rounded-xl bg-[var(--primary-soft)] border border-[var(--primary)]/30 text-[var(--primary)] px-3 py-2 text-sm">
              ⚠️ {dict.coach.aiKeyNeeded ?? "AI import needs setup"} — add <code className="bg-white px-1 rounded">ANTHROPIC_API_KEY</code> to Railway variables.
            </div>
          )}
          {importError && (
            <div className="mb-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/30 text-[var(--danger)] px-3 py-2 text-sm">
              ✕ {importError}
            </div>
          )}
          <form action={importProgramForAthlete} encType="multipart/form-data" className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] items-end">
              <label className="block text-sm">
                <span className="mb-1 block text-[var(--ink-muted)]">{dict.coach.uploadFile ?? "Upload a file (PDF / Word / Excel / text)"}</span>
                <input
                  type="file"
                  name="file"
                  accept={ACCEPTED_MIME_TYPES}
                  className="block w-full text-sm file:mr-4 file:rounded-full file:border-0 file:bg-[var(--ink)] file:text-[var(--bg)] file:px-4 file:py-2 file:font-semibold hover:file:opacity-90 file:cursor-pointer"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-[var(--ink-muted)]">{dict.coach.startDate ?? "Start date"}</span>
                <input
                  type="date"
                  name="startDate"
                  defaultValue={new Date().toISOString().slice(0, 10)}
                  required
                  className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="flex items-center gap-3 text-xs text-[var(--ink-muted)]">
              <span className="flex-1 border-t border-[var(--border)]"></span>
              <span>{dict.coach.orPasteText ?? "or paste text"}</span>
              <span className="flex-1 border-t border-[var(--border)]"></span>
            </div>
            <label className="block text-sm">
              <textarea
                name="pastedText"
                rows={5}
                placeholder={dict.coach.pastePlaceholder ?? "Paste the program here — from Notes, WhatsApp, email, anywhere. Claude will structure it."}
                className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] focus:border-[var(--primary)]"
              />
            </label>
            <Button type="submit" size="lg">{dict.coach.importAndCreate ?? "Create program"}</Button>
          </form>
        </Card>
        )}

        {athlete.programs.length === 0 ? (
          <Card><p className="text-sm text-[var(--ink-muted)]">No programs yet.</p></Card>
        ) : (
          <Card padded={false} className="divide-y divide-[var(--border)]">
            {athlete.programs.map((p) => {
              const isNew = p.id === importedId;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between px-4 sm:px-5 py-4 hover:bg-[var(--surface-2)] ${isNew ? "bg-[var(--success-soft)]/60" : ""}`}
                >
                  <Link
                    href={`/${lang}/coach/programs/${p.id}`}
                    className="flex-1 block"
                  >
                    <div className="flex items-baseline gap-2">
                      <div className="font-semibold">{p.title}</div>
                      {isNew && <span className="text-xs rounded-full bg-[var(--success)] text-white px-2 py-0.5 font-semibold">NEW</span>}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] mt-1">
                      {toDateStr(p.startDate)} → {toDateStr(p.endDate)} · {p.durationWeeks ?? "?"} weeks
                    </div>
                  </Link>
                  <DeleteProgramButton programId={p.id} programTitle={p.title} action={deleteProgramAction} />
                </div>
              );
            })}
          </Card>
        )}
      </section>)}

      {t === "profile" && athlete.testResults.length > 0 && (
        <section>
          <h2 className="text-lg font-medium mb-3">{dict.coach.recentTests}</h2>
          <ul className="divide-y divide-zinc-200 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm">
            {athlete.testResults.map((tr) => (
              <li key={tr.id} className="px-4 py-2 flex justify-between">
                <span>{toDateStr(tr.date)} · {tr.movement?.nameEn ?? tr.customMovement} ({tr.testType})</span>
                <span className="text-[var(--ink-muted)]">{tr.resultValue?.toString() ?? "—"} {tr.resultUnit ?? ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      </>
      ); })()}
    </div>
  );
}

const inputCls =
  "w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800";

function Field({ label, full, children }: { label: string; full?: boolean; children: React.ReactNode }) {
  return (
    <label className={`block text-sm ${full ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-zinc-600 dark:text-zinc-400">{label}</span>
      {children}
    </label>
  );
}
