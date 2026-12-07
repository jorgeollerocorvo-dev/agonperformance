"use client";

import { useActionState } from "react";
import { resetClientPassword, type ResetPwState } from "./password-actions";

export type PwLabels = {
  title: string;
  emailLabel: string;
  cantShowOld: string;
  newPassword: string;
  save: string;
  saving: string;
  updatedFor: string;
  copyExactly: string;
  loginHint: string;
};

export default function ClientPasswordPanel({
  athleteId,
  email,
  labels,
}: {
  athleteId: string;
  email: string | null;
  labels: PwLabels;
}) {
  const action = resetClientPassword.bind(null, athleteId);
  const [state, formAction, pending] = useActionState<ResetPwState, FormData>(action, {});

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="text-sm font-semibold">{labels.title}</div>

      <div className="text-sm text-[var(--ink-muted)]">
        {labels.emailLabel}:{" "}
        <code className="bg-[var(--surface-2)] px-1.5 py-0.5 rounded break-all">{email ?? "—"}</code>
      </div>

      <div className="text-xs text-[var(--ink-muted)] flex items-start gap-1.5">
        <span aria-hidden>🔒</span>
        <span>{labels.cantShowOld}</span>
      </div>

      <form action={formAction} className="flex gap-2 items-end flex-wrap">
        <label className="text-sm flex-1 min-w-48">
          <span className="block text-xs text-[var(--ink-muted)] mb-1">{labels.newPassword}</span>
          <input
            type="text"
            name="newPassword"
            minLength={6}
            required
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            inputMode="text"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm font-mono outline-none focus:border-[var(--primary)]"
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-[var(--primary)] text-white text-sm font-semibold px-4 py-2 disabled:opacity-60"
        >
          {pending ? labels.saving : labels.save}
        </button>
      </form>

      {state?.error && (
        <div className="rounded-lg bg-[var(--danger)]/10 text-[var(--danger)] border border-[var(--danger)]/20 px-3 py-2 text-sm">
          {state.error}
        </div>
      )}

      {state?.ok && (
        <div className="rounded-lg bg-[var(--success)]/10 text-[var(--success)] border border-[var(--success)]/25 px-3 py-2.5 text-sm space-y-1">
          <div className="font-semibold">
            ✓ {labels.updatedFor} <code className="break-all">{state.email}</code>
          </div>
          <div className="text-[var(--ink)]">
            {labels.copyExactly}{" "}
            <code className="bg-[var(--surface-2)] px-1.5 py-0.5 rounded font-mono select-all break-all">
              {state.password}
            </code>
          </div>
          <div className="text-xs text-[var(--ink-muted)]">{labels.loginHint}</div>
        </div>
      )}
    </div>
  );
}
