import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { headers } from "next/headers";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { signIn } from "@/auth";
import { getDictionary, hasLocale } from "../../dictionaries";
import HomeLink from "@/components/HomeLink";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { Card, Button } from "@/components/ui/Card";
import { sendWelcomeEmail, sendNewClientNotification } from "@/lib/email";
import { rateLimit, clientIp } from "@/lib/rate-limit";

const MIN_PASSWORD = 10;

/**
 * Coach accounts are invite-only: the athlete role is the default, and the
 * coach role is granted only when the form carries the code set in
 * COACH_INVITE_CODE. With no code configured, nobody can self-register as
 * a coach (Jorge creates coaches from the admin panel / scripts/create_coach.ts).
 */
function isValidCoachInvite(code: string): boolean {
  const expected = (process.env.COACH_INVITE_CODE ?? "").trim();
  return expected.length > 0 && code.trim() === expected;
}

export default async function RegisterPage({ params, searchParams }: PageProps<"/[lang]/register">) {
  const { lang } = await params;
  const sp = await searchParams;
  const errorCode = typeof sp.error === "string" ? sp.error : null;
  if (!hasLocale(lang)) notFound();
  const dict = await getDictionary(lang);

  async function register(formData: FormData) {
    "use server";
    const email = String(formData.get("email") ?? "").toLowerCase().trim();
    const password = String(formData.get("password") ?? "");
    const fullName = String(formData.get("fullName") ?? "").trim() || null;
    const wantsCoach = formData.get("role") === "COACH";
    const inviteCode = String(formData.get("inviteCode") ?? "");

    if (!rateLimit("register:" + clientIp(await headers()), 5, 60 * 60_000).ok) {
      redirect(`/${lang}/register?error=rate`);
    }
    if (!email || password.length < MIN_PASSWORD) redirect(`/${lang}/register?error=1`);
    if (wantsCoach && !isValidCoachInvite(inviteCode)) redirect(`/${lang}/register?error=invite`);
    const roleChoice = wantsCoach ? "COACH" : "CLIENT";
    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) redirect(`/${lang}/register?error=exists`);

    const passwordHash = await bcrypt.hash(password, 10);

    await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName,
        displayName: fullName,
        preferredLanguage: lang === "en" ? "EN" : lang === "ar" ? "AR" : "ES",
        roles: { create: [{ role: roleChoice }] },
        ...(roleChoice === "COACH"
          ? {
              coachProfile: {
                create: {
                  providerType: "PERSONAL_TRAINER",
                  listingStatus: "DRAFT",
                },
              },
            }
          : {}),
      },
    });

    // Send welcome email to new user
    try {
      if (roleChoice === "CLIENT") {
        // For athletes, send welcome email
        await sendWelcomeEmail(email, fullName || "Friend");
      }
      // Always notify coach of new signup
      await sendNewClientNotification(fullName || "New User", email);
    } catch (emailError) {
      console.error("Email sending failed during registration:", emailError);
      // Don't fail the registration if emails fail
    }

    await signIn("credentials", { email, password, redirect: false });
    redirect(roleChoice === "COACH" ? `/${lang}/coach` : `/${lang}/athlete`);
  }

  return (
    <div className="min-h-screen">
      <header className="px-4 sm:px-6 py-3 flex items-center gap-3">
        <HomeLink href={`/${lang}`} label="Home" />
        <Link href={`/${lang}`} className="font-semibold tracking-tight">{dict.brand}</Link>
        <div className="ms-auto"><LanguageSwitcher current={lang} compact /></div>
      </header>
      <main className="flex items-center justify-center p-4 sm:p-6">
        <Card className="w-full max-w-sm">
          <form action={register} className="space-y-4">
            <h1 className="text-2xl font-bold">{dict.auth.signUp}</h1>
            {errorCode && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
                {errorCode === "exists"
                  ? dict.auth.errorExists
                  : errorCode === "invite"
                    ? dict.auth.errorInvite
                    : errorCode === "rate"
                      ? dict.auth.errorRate
                      : dict.auth.errorPassword}
              </p>
            )}
            <label className="block text-sm">
              <span className="mb-1 block text-[var(--ink-muted)]">{dict.auth.name}</span>
              <input name="fullName" className={inputCls} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-[var(--ink-muted)]">{dict.auth.email}</span>
              <input name="email" type="email" required className={inputCls} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-[var(--ink-muted)]">{dict.auth.password}</span>
              <input name="password" type="password" minLength={MIN_PASSWORD} required className={inputCls} />
            </label>
            <fieldset className="text-sm">
              <legend className="mb-1 text-[var(--ink-muted)]">{dict.auth.role}</legend>
              <div className="flex gap-2">
                <label className="flex-1 rounded-xl border border-[var(--border)] bg-white px-3 py-2 has-[:checked]:border-[var(--primary)] has-[:checked]:bg-[var(--primary-soft)] has-[:checked]:text-[var(--primary)] cursor-pointer">
                  <input type="radio" name="role" value="CLIENT" defaultChecked className="me-2" />
                  {dict.auth.athlete}
                </label>
                <label className="flex-1 rounded-xl border border-[var(--border)] bg-white px-3 py-2 has-[:checked]:border-[var(--primary)] has-[:checked]:bg-[var(--primary-soft)] has-[:checked]:text-[var(--primary)] cursor-pointer">
                  <input type="radio" name="role" value="COACH" className="me-2" />
                  {dict.auth.coach}
                </label>
              </div>
            </fieldset>
            <label className="block text-sm">
              <span className="mb-1 block text-[var(--ink-muted)]">{dict.auth.inviteCode}</span>
              <input name="inviteCode" autoComplete="off" className={inputCls} />
              <span className="mt-1 block text-xs text-[var(--ink-muted)]">{dict.auth.inviteHelp}</span>
            </label>
            <Button type="submit" className="w-full" size="lg">{dict.auth.signUp}</Button>
            <p className="text-sm text-[var(--ink-muted)]">
              {dict.auth.alreadyHaveAccount}{" "}
              <Link href={`/${lang}/login`} className="underline text-[var(--primary)]">{dict.auth.signIn}</Link>
            </p>
          </form>
        </Card>
      </main>
    </div>
  );
}

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] focus:border-[var(--primary)]";
