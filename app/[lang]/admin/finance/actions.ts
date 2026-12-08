"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { isJorge } from "@/lib/jorge";
import { revalidatePath } from "next/cache";
import type { PaymentStatus, PayoutStatus } from "@prisma/client";

async function assertJorge() {
  const session = await auth();
  if (!session?.user) throw new Error("unauthorized");
  if (!isJorge(session)) throw new Error("forbidden");
}

function str(formData: FormData, name: string): string | null {
  const v = String(formData.get(name) ?? "").trim();
  return v || null;
}
function amount(formData: FormData): number {
  const v = parseFloat(String(formData.get("amount") ?? ""));
  if (isNaN(v) || v < 0) throw new Error("Invalid amount");
  return Math.round(v * 100) / 100;
}
function date(formData: FormData, name: string): Date | null {
  const v = str(formData, name);
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}
const PAYMENT_STATUSES: PaymentStatus[] = ["PENDING", "PAID", "REFUNDED", "CANCELED"];
const PAYOUT_STATUSES: PayoutStatus[] = ["PENDING", "PAID", "CANCELED"];

function revalidate() {
  revalidatePath("/[lang]/admin/finance", "page");
  revalidatePath("/[lang]/admin/hq", "page");
}

export async function recordClientPayment(formData: FormData) {
  await assertJorge();
  const athleteId = str(formData, "athleteId");
  if (!athleteId) throw new Error("Pick a client");
  const status = (str(formData, "status") ?? "PENDING") as PaymentStatus;
  if (!PAYMENT_STATUSES.includes(status)) throw new Error("Invalid status");
  const paidAt = status === "PAID" ? (date(formData, "paidAt") ?? new Date()) : null;
  await prisma.clientPayment.create({
    data: {
      athleteId,
      amount: amount(formData),
      currency: (str(formData, "currency") ?? "QAR").toUpperCase().slice(0, 3),
      status,
      method: str(formData, "method"),
      reference: str(formData, "reference"),
      periodStart: date(formData, "periodStart"),
      periodEnd: date(formData, "periodEnd"),
      dueAt: date(formData, "dueAt"),
      paidAt,
      note: str(formData, "note"),
    },
  });
  revalidate();
}

export async function recordCoachPayout(formData: FormData) {
  await assertJorge();
  const coachProfileId = str(formData, "coachProfileId");
  if (!coachProfileId) throw new Error("Pick a coach");
  const status = (str(formData, "status") ?? "PENDING") as PayoutStatus;
  if (!PAYOUT_STATUSES.includes(status)) throw new Error("Invalid status");
  const paidAt = status === "PAID" ? (date(formData, "paidAt") ?? new Date()) : null;
  await prisma.coachPayout.create({
    data: {
      coachProfileId,
      amount: amount(formData),
      currency: (str(formData, "currency") ?? "QAR").toUpperCase().slice(0, 3),
      status,
      method: str(formData, "method"),
      reference: str(formData, "reference"),
      periodStart: date(formData, "periodStart"),
      periodEnd: date(formData, "periodEnd"),
      dueAt: date(formData, "dueAt"),
      paidAt,
      note: str(formData, "note"),
    },
  });
  revalidate();
}

export async function setPaymentStatus(formData: FormData) {
  await assertJorge();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "") as PaymentStatus;
  if (!PAYMENT_STATUSES.includes(status)) throw new Error("Invalid status");
  await prisma.clientPayment.update({
    where: { id },
    data: { status, paidAt: status === "PAID" ? new Date() : null },
  });
  revalidate();
}

export async function setPayoutStatus(formData: FormData) {
  await assertJorge();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "") as PayoutStatus;
  if (!PAYOUT_STATUSES.includes(status)) throw new Error("Invalid status");
  await prisma.coachPayout.update({
    where: { id },
    data: { status, paidAt: status === "PAID" ? new Date() : null },
  });
  revalidate();
}

export async function deletePayment(formData: FormData) {
  await assertJorge();
  await prisma.clientPayment.delete({ where: { id: String(formData.get("id") ?? "") } });
  revalidate();
}

export async function deletePayout(formData: FormData) {
  await assertJorge();
  await prisma.coachPayout.delete({ where: { id: String(formData.get("id") ?? "") } });
  revalidate();
}
