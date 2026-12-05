"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";

const COPY = {
  en: { title: "Something went wrong", body: "Your data is safe. Try loading this page again.", retry: "Try again" },
  es: { title: "Algo ha fallado", body: "Tus datos están a salvo. Vuelve a cargar esta página.", retry: "Reintentar" },
  ar: { title: "حدث خطأ ما", body: "بياناتك محفوظة. حاول تحميل هذه الصفحة مرة أخرى.", retry: "أعد المحاولة" },
} as const;

/** Shared error boundary UI for the athlete and coach segments. */
export default function SegmentError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const params = useParams<{ lang?: string }>();
  const t = COPY[(params?.lang as keyof typeof COPY) ?? "en"] ?? COPY.en;

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto max-w-md rounded-2xl border border-[var(--border)] bg-white p-6 text-center">
      <h2 className="text-lg font-bold">{t.title}</h2>
      <p className="mt-2 text-sm text-[var(--ink-muted)]">{t.body}</p>
      {error.digest && <p className="mt-2 text-xs text-[var(--ink-muted)]">Ref: {error.digest}</p>}
      <button
        type="button"
        onClick={() => unstable_retry()}
        className="mt-4 rounded-full bg-[var(--ink)] px-5 py-2.5 text-sm font-semibold text-[var(--bg)] hover:opacity-90"
      >
        {t.retry}
      </button>
    </div>
  );
}
