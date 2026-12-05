-- Foreign-key indexes for the hot program/session read paths.
-- Postgres does not index FK columns automatically.
CREATE INDEX IF NOT EXISTS "ProgramSession_programWeekId_idx" ON "ProgramSession"("programWeekId");
CREATE INDEX IF NOT EXISTS "ProgramBlock_programSessionId_idx" ON "ProgramBlock"("programSessionId");
CREATE INDEX IF NOT EXISTS "ProgramMovement_programBlockId_idx" ON "ProgramMovement"("programBlockId");
CREATE INDEX IF NOT EXISTS "ProgramMovement_movementId_idx" ON "ProgramMovement"("movementId");
CREATE INDEX IF NOT EXISTS "SessionLog_athleteId_idx" ON "SessionLog"("athleteId");
CREATE INDEX IF NOT EXISTS "AthleteLink_athleteId_idx" ON "AthleteLink"("athleteId");
CREATE INDEX IF NOT EXISTS "Message_senderUserId_idx" ON "Message"("senderUserId");
CREATE INDEX IF NOT EXISTS "Conversation_coachUserId_idx" ON "Conversation"("coachUserId");
CREATE INDEX IF NOT EXISTS "TestResult_movementId_idx" ON "TestResult"("movementId");

-- Pricing is in Qatari riyals; free trial length per plan.
ALTER TABLE "SubscriptionPlan" ALTER COLUMN "currency" SET DEFAULT 'QAR';
ALTER TABLE "SubscriptionPlan" ADD COLUMN IF NOT EXISTS "trialDays" INTEGER;
