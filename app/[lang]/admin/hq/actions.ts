"use server";

import { auth } from "@/auth";
import { isJorge } from "@/lib/jorge";
import { runWorker } from "@/lib/agon-workers";
import { revalidatePath } from "next/cache";

async function assertJorge() {
  const session = await auth();
  if (!session?.user) throw new Error("unauthorized");
  if (!isJorge(session)) throw new Error("forbidden");
}

export async function runWorkerAction(formData: FormData) {
  await assertJorge();
  const id = String(formData.get("id") ?? "");
  await runWorker(id);
  revalidatePath("/[lang]/admin/hq", "page");
}
