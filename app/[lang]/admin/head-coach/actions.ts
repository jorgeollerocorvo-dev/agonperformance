"use server";

import { auth } from "@/auth";
import { isJorge } from "@/lib/jorge";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  generateCoachDraft,
  reviewCoachDraft,
  publishCoachDraft,
} from "@/lib/agon-coach";

async function assertJorge() {
  const session = await auth();
  if (!session?.user) throw new Error("unauthorized");
  if (!isJorge(session)) throw new Error("forbidden");
}

function intOrNull(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}

export async function generateDraftAction(formData: FormData) {
  await assertJorge();
  const lang = String(formData.get("lang") ?? "en");
  const athleteId = String(formData.get("athleteId") ?? "").trim();
  const playbookId = String(formData.get("playbookId") ?? "").trim();
  if (!athleteId || !playbookId) {
    redirect(`/${lang}/admin/head-coach?error=${encodeURIComponent("Pick an athlete and a sport/goal.")}`);
  }

  try {
    const { key } = await generateCoachDraft({
      athleteId,
      playbookId,
      goalOverride: String(formData.get("goalOverride") ?? "").trim() || null,
      needs: String(formData.get("needs") ?? "").trim() || null,
      weeks: intOrNull(formData.get("weeks")),
      daysPerWeek: intOrNull(formData.get("daysPerWeek")),
      style: String(formData.get("style") ?? "").trim() || null,
      equipment: String(formData.get("equipment") ?? "").trim() || null,
      startDate: String(formData.get("startDate") ?? "").trim() || undefined,
    });
    revalidatePath("/[lang]/admin/head-coach", "page");
    redirect(`/${lang}/admin/head-coach?draft=${encodeURIComponent(key)}`);
  } catch (e) {
    if (e instanceof Error && e.message === "NEXT_REDIRECT") throw e;
    // redirect() throws NEXT_REDIRECT — only real errors reach here
    if ((e as { digest?: string }).digest?.startsWith?.("NEXT_REDIRECT")) throw e;
    redirect(`/${lang}/admin/head-coach?error=${encodeURIComponent((e as Error).message)}`);
  }
}

export async function reviewDraftAction(formData: FormData) {
  await assertJorge();
  const lang = String(formData.get("lang") ?? "en");
  const key = String(formData.get("key") ?? "");
  const status = String(formData.get("status") ?? "");
  if (status !== "approved" && status !== "rejected") throw new Error("bad status");
  await reviewCoachDraft(key, status);
  revalidatePath("/[lang]/admin/head-coach", "page");
  redirect(`/${lang}/admin/head-coach?draft=${encodeURIComponent(key)}`);
}

export async function publishDraftAction(formData: FormData) {
  await assertJorge();
  const lang = String(formData.get("lang") ?? "en");
  const key = String(formData.get("key") ?? "");
  try {
    const { programId } = await publishCoachDraft(key);
    revalidatePath("/[lang]/admin/head-coach", "page");
    revalidatePath("/", "layout");
    redirect(`/${lang}/coach/programs/${programId}?aiCreated=1`);
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith?.("NEXT_REDIRECT")) throw e;
    redirect(`/${lang}/admin/head-coach?draft=${encodeURIComponent(key)}&error=${encodeURIComponent((e as Error).message)}`);
  }
}
