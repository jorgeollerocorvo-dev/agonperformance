import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { hasLocale } from "../../dictionaries";
import { Card, Button } from "@/components/ui/Card";
import { isJorge, findJorgeCoachProfileId, JORGE_EMAIL } from "@/lib/jorge";
import { assignClientToCoach, convertCoachSignupToClient } from "./actions";

export default async function AdminClientsPage({ params, searchParams }: PageProps<"/[lang]/admin/clients">) {
  const { lang } = await params;
  const sp = await searchParams;
  if (!hasLocale(lang)) notFound();
  const session = await auth();
  if (!session?.user) redirect(`/${lang}/login`);
  if (!isJorge(session)) notFound();

  const es = lang === "es";

  // Orphan clients: accounts with the CLIENT role that have NO active
  // AthleteLink — i.e. someone self-registered but isn't on any coach's
  // roster yet. These are the ones needing assignment.
  const orphanUsers = await prisma.user.findMany({
    where: {
      roles: { some: { role: "CLIENT" } },
      athleteLinks: { none: { active: true } },
      // Exclude anyone who is also a coach (their own dashboard, not a client).
      coachProfile: { is: null },
    },
    select: { id: true, email: true, fullName: true, displayName: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });

  // Coach options for the assign dropdown; default to Jorge's own profile.
  const coaches = await prisma.coachProfile.findMany({
    select: { id: true, user: { select: { fullName: true, displayName: true, email: true } } },
  });
  const jorgeCoachId = await findJorgeCoachProfileId();
  const coachOptions = coaches.map((c) => ({
    id: c.id,
    name: c.user.displayName || c.user.fullName || c.user.email || "Coach",
  }));

  // Clients who accidentally signed up as a coach: an EMPTY DRAFT coach
  // profile (no athletes, never published) and not the owner. These are the
  // ones the old "Coach"-default signup form misrouted.
  const miscreatedCoaches = await prisma.user.findMany({
    where: {
      email: { not: JORGE_EMAIL },
      coachProfile: { is: { listingStatus: "DRAFT", athletes: { none: {} } } },
    },
    select: { id: true, email: true, fullName: true, displayName: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });

  const assigned = sp?.assigned === "1";
  const error = typeof sp?.error === "string" ? sp.error : null;

  const errorMsg: Record<string, string> = {
    missing: es ? "Faltan datos." : "Missing information.",
    coach: es ? "No se encontró ese entrenador." : "Coach not found.",
    user: es ? "No se encontró esa cuenta." : "Account not found.",
    is_coach: es ? "Esa cuenta es de un entrenador." : "That account belongs to a coach.",
    linked_elsewhere: es ? "Esa cuenta ya está vinculada a otro atleta." : "That account is already linked to another athlete.",
    is_owner: es ? "No puedes convertir la cuenta del propietario." : "You can't convert the owner account.",
    not_empty_coach: es ? "Esa cuenta de entrenador ya tiene datos y no se puede convertir automáticamente." : "That coach account already has data and can't be auto-converted.",
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      <header>
        <h1 className="text-2xl font-bold">{es ? "Clientes" : "Clients"}</h1>
        <p className="text-sm text-[var(--ink-muted)] mt-1">
          {es
            ? "Cuentas que se registraron por su cuenta y todavía no están en el roster de ningún entrenador. Asígnalas a un entrenador para crear su ficha y darles acceso a su programa."
            : "Accounts that signed up on their own and aren't on any coach's roster yet. Assign one to a coach to create their athlete record and give them access to their program."}
        </p>
      </header>

      {assigned && (
        <div className="rounded-xl bg-[var(--success-soft)] border border-[var(--success)]/30 text-[var(--success)] px-3 py-2 text-sm">
          ✓ {es ? "Cliente asignado. Ya aparece en el roster del entrenador." : "Client assigned. They now appear on the coach's roster."}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/30 text-[var(--danger)] px-3 py-2 text-sm">
          {errorMsg[error] ?? (es ? "No se pudo asignar." : "Could not assign.")}
        </div>
      )}

      {orphanUsers.length === 0 ? (
        <Card>
          <p className="text-sm text-[var(--ink-muted)]">
            {es ? "No hay clientes pendientes de asignar." : "No clients waiting to be assigned."}
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {orphanUsers.map((u) => (
            <Card key={u.id}>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{u.fullName || u.displayName || (es ? "Sin nombre" : "No name")}</div>
                  <div className="text-sm text-[var(--ink-muted)] truncate">{u.email}</div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    {es ? "Registrado" : "Signed up"} {new Date(u.createdAt).toISOString().slice(0, 10)}
                  </div>
                </div>
                <form action={assignClientToCoach} className="flex items-end gap-2 shrink-0">
                  <input type="hidden" name="lang" value={lang} />
                  <input type="hidden" name="userId" value={u.id} />
                  <label className="text-sm">
                    <span className="mb-1 block text-[var(--ink-muted)] text-xs">{es ? "Asignar a" : "Assign to"}</span>
                    <select
                      name="coachProfileId"
                      defaultValue={jorgeCoachId ?? coachOptions[0]?.id ?? ""}
                      className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                    >
                      {coachOptions.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit" size="sm">{es ? "Asignar" : "Assign"}</Button>
                </form>
              </div>
            </Card>
          ))}
        </div>
      )}

      {miscreatedCoaches.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold">{es ? "¿Se registraron como entrenador por error?" : "Signed up as a coach by mistake?"}</h2>
            <p className="text-sm text-[var(--ink-muted)] mt-1">
              {es
                ? "Estas cuentas se registraron como entrenador pero no tienen ningún atleta ni perfil publicado — normalmente es un cliente que no cambió la opción al registrarse. Conviértelas en cliente y asígnalas a un entrenador. Se conserva su contraseña."
                : "These accounts registered as a coach but have no athletes and no published profile — usually a client who didn't switch the option at signup. Convert one to a client and assign it to a coach. Their password is kept."}
            </p>
          </div>
          {miscreatedCoaches.map((u) => (
            <Card key={u.id}>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{u.fullName || u.displayName || (es ? "Sin nombre" : "No name")}</div>
                  <div className="text-sm text-[var(--ink-muted)] truncate">{u.email}</div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    {es ? "Registrado como entrenador" : "Signed up as coach"} {new Date(u.createdAt).toISOString().slice(0, 10)}
                  </div>
                </div>
                <form action={convertCoachSignupToClient} className="flex items-end gap-2 shrink-0">
                  <input type="hidden" name="lang" value={lang} />
                  <input type="hidden" name="userId" value={u.id} />
                  <label className="text-sm">
                    <span className="mb-1 block text-[var(--ink-muted)] text-xs">{es ? "Asignar a" : "Assign to"}</span>
                    <select
                      name="coachProfileId"
                      defaultValue={jorgeCoachId ?? coachOptions[0]?.id ?? ""}
                      className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                    >
                      {coachOptions.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit" size="sm">{es ? "Convertir y asignar" : "Convert & assign"}</Button>
                </form>
              </div>
            </Card>
          ))}
        </section>
      )}
    </div>
  );
}
