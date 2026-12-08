-- AGON HQ finance: money in (ClientPayment) and money out (CoachPayout),
-- with status + dates so the Accountant worker can report cashflow.

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'REFUNDED', 'CANCELED');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('PENDING', 'PAID', 'CANCELED');

-- CreateTable
CREATE TABLE "ClientPayment" (
    "id" TEXT NOT NULL,
    "athleteId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'QAR',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "method" TEXT,
    "reference" TEXT,
    "periodStart" DATE,
    "periodEnd" DATE,
    "dueAt" DATE,
    "paidAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoachPayout" (
    "id" TEXT NOT NULL,
    "coachProfileId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'QAR',
    "status" "PayoutStatus" NOT NULL DEFAULT 'PENDING',
    "method" TEXT,
    "reference" TEXT,
    "periodStart" DATE,
    "periodEnd" DATE,
    "dueAt" DATE,
    "paidAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoachPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientPayment_status_idx" ON "ClientPayment"("status");
CREATE INDEX "ClientPayment_athleteId_idx" ON "ClientPayment"("athleteId");
CREATE INDEX "ClientPayment_createdAt_idx" ON "ClientPayment"("createdAt");
CREATE INDEX "CoachPayout_status_idx" ON "CoachPayout"("status");
CREATE INDEX "CoachPayout_coachProfileId_idx" ON "CoachPayout"("coachProfileId");
CREATE INDEX "CoachPayout_createdAt_idx" ON "CoachPayout"("createdAt");

-- AddForeignKey
ALTER TABLE "ClientPayment" ADD CONSTRAINT "ClientPayment_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "Athlete"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CoachPayout" ADD CONSTRAINT "CoachPayout_coachProfileId_fkey" FOREIGN KEY ("coachProfileId") REFERENCES "CoachProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
