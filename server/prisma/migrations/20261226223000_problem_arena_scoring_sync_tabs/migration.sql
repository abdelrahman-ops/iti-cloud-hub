-- ProblemLifecycleStatus, ArenaReviewStatus, PointsCategory enums
DO $$ BEGIN
  CREATE TYPE "ProblemLifecycleStatus" AS ENUM (
    'AVAILABLE',
    'ASSIGNED',
    'SOLUTION_SUBMITTED',
    'VIDEO_SUBMITTED',
    'UNDER_REVIEW',
    'ACCEPTED',
    'REJECTED',
    'NEEDS_CHANGES',
    'OVERDUE',
    'CANCELLED'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ArenaReviewStatus" AS ENUM (
    'DRAFT',
    'SUBMITTED',
    'UNDER_REVIEW',
    'NEEDS_CHANGES',
    'ACCEPTED',
    'REJECTED'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "PointsCategory" AS ENUM (
    'ACCEPTED_SOLUTION',
    'ACCEPTED_VIDEO',
    'HELPFUL_REVIEW',
    'IMPROVEMENT',
    'MANUAL_ADJUSTMENT',
    'REVERSAL'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Extend Problem with source tab metadata, weekLabel, tags, and lifecycleStatus
ALTER TABLE "Problem"
  ADD COLUMN IF NOT EXISTS "sourceSpreadsheetId" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceTabId" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceTabTitle" TEXT,
  ADD COLUMN IF NOT EXISTS "weekLabel" TEXT,
  ADD COLUMN IF NOT EXISTS "tags" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "lifecycleStatus" "ProblemLifecycleStatus" NOT NULL DEFAULT 'AVAILABLE';

-- Create ArenaSubmission
CREATE TABLE IF NOT EXISTS "ArenaSubmission" (
  "id" TEXT NOT NULL,
  "problemId" TEXT NOT NULL,
  "slotId" TEXT,
  "userId" TEXT NOT NULL,
  "memberId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "solutionUrl" TEXT,
  "attachmentAssetId" TEXT,
  "language" TEXT,
  "timeComplexity" TEXT,
  "spaceComplexity" TEXT,
  "approachSummary" TEXT,
  "edgeCases" TEXT,
  "videoUrl" TEXT,
  "reviewStatus" "ArenaReviewStatus" NOT NULL DEFAULT 'SUBMITTED',
  "reviewerId" TEXT,
  "reviewerName" TEXT,
  "reviewFeedback" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ArenaSubmission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ArenaSubmission_problemId_userId_version_key" ON "ArenaSubmission"("problemId", "userId", "version");
CREATE INDEX IF NOT EXISTS "ArenaSubmission_problemId_reviewStatus_idx" ON "ArenaSubmission"("problemId", "reviewStatus");
CREATE INDEX IF NOT EXISTS "ArenaSubmission_userId_createdAt_idx" ON "ArenaSubmission"("userId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "ArenaSubmission" ADD CONSTRAINT "ArenaSubmission_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ArenaSubmission" ADD CONSTRAINT "ArenaSubmission_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "AssignmentSlot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ArenaSubmission" ADD CONSTRAINT "ArenaSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Create ArenaScoringConfig
CREATE TABLE IF NOT EXISTS "ArenaScoringConfig" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "acceptedSolutionPoints" INTEGER NOT NULL DEFAULT 100,
  "acceptedVideoPoints" INTEGER NOT NULL DEFAULT 50,
  "helpfulReviewPoints" INTEGER NOT NULL DEFAULT 15,
  "improvementPoints" INTEGER NOT NULL DEFAULT 10,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ArenaScoringConfig_pkey" PRIMARY KEY ("id")
);

-- Create PointsLedger
CREATE TABLE IF NOT EXISTS "PointsLedger" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "memberId" TEXT,
  "problemId" TEXT,
  "submissionId" TEXT,
  "category" "PointsCategory" NOT NULL,
  "points" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "awardedById" TEXT,
  "awardedByName" TEXT,
  "dedupeKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PointsLedger_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PointsLedger_dedupeKey_key" ON "PointsLedger"("dedupeKey");
CREATE INDEX IF NOT EXISTS "PointsLedger_userId_createdAt_idx" ON "PointsLedger"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "PointsLedger_category_createdAt_idx" ON "PointsLedger"("category", "createdAt");

DO $$ BEGIN
  ALTER TABLE "PointsLedger" ADD CONSTRAINT "PointsLedger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "PointsLedger" ADD CONSTRAINT "PointsLedger_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
