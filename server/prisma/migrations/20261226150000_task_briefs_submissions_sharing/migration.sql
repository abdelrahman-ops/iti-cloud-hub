-- Add COURSE_INSTRUCTOR role
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'COURSE_INSTRUCTOR';

-- CreateEnum SubmissionReviewStatus
DO $$ BEGIN
  CREATE TYPE "SubmissionReviewStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'NEEDS_REVISION', 'APPROVED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable Task: rich briefs, flexible delivery, and public sharing
ALTER TABLE "Task"
  ADD COLUMN IF NOT EXISTS "slug" TEXT,
  ADD COLUMN IF NOT EXISTS "summary" TEXT,
  ADD COLUMN IF NOT EXISTS "instructions" TEXT,
  ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'Africa/Cairo',
  ADD COLUMN IF NOT EXISTS "assignmentMode" TEXT NOT NULL DEFAULT 'INDIVIDUAL',
  ADD COLUMN IF NOT EXISTS "allowResubmission" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "isDraft" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "isPublicShared" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "shareToken" TEXT,
  ADD COLUMN IF NOT EXISTS "sharedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "requirements" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "deliveryConfig" JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS "Task_slug_key" ON "Task"("slug");
CREATE UNIQUE INDEX IF NOT EXISTS "Task_shareToken_key" ON "Task"("shareToken");
CREATE INDEX IF NOT EXISTS "Task_isPublicShared_idx" ON "Task"("isPublicShared");

-- AlterTable Project: slug, instructions, timezone, and public sharing
ALTER TABLE "Project"
  ADD COLUMN IF NOT EXISTS "slug" TEXT,
  ADD COLUMN IF NOT EXISTS "instructions" TEXT,
  ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'Africa/Cairo',
  ADD COLUMN IF NOT EXISTS "isPublicShared" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "shareToken" TEXT,
  ADD COLUMN IF NOT EXISTS "sharedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "Project_slug_key" ON "Project"("slug");
CREATE UNIQUE INDEX IF NOT EXISTS "Project_shareToken_key" ON "Project"("shareToken");
CREATE INDEX IF NOT EXISTS "Project_isPublicShared_idx" ON "Project"("isPublicShared");

-- CreateTable TaskSubmission
CREATE TABLE IF NOT EXISTS "TaskSubmission" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "submitterId" TEXT NOT NULL,
  "submitterName" TEXT NOT NULL,
  "projectTeamId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" "SubmissionReviewStatus" NOT NULL DEFAULT 'DRAFT',
  "isLate" BOOLEAN NOT NULL DEFAULT false,
  "entries" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "notes" TEXT,
  "feedback" TEXT,
  "reviewerId" TEXT,
  "reviewerName" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TaskSubmission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TaskSubmission_taskId_submitterId_version_key" ON "TaskSubmission"("taskId", "submitterId", "version");
CREATE INDEX IF NOT EXISTS "TaskSubmission_taskId_projectTeamId_version_idx" ON "TaskSubmission"("taskId", "projectTeamId", "version");
CREATE INDEX IF NOT EXISTS "TaskSubmission_submitterId_idx" ON "TaskSubmission"("submitterId");

DO $$ BEGIN
  ALTER TABLE "TaskSubmission" ADD CONSTRAINT "TaskSubmission_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "TaskSubmission" ADD CONSTRAINT "TaskSubmission_projectTeamId_fkey" FOREIGN KEY ("projectTeamId") REFERENCES "ProjectTeam"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateTable TaskActivity
CREATE TABLE IF NOT EXISTS "TaskActivity" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "actorId" TEXT,
  "actorName" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "details" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TaskActivity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TaskActivity_taskId_createdAt_idx" ON "TaskActivity"("taskId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "TaskActivity" ADD CONSTRAINT "TaskActivity_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateTable CourseInstructorAssignment
CREATE TABLE IF NOT EXISTS "CourseInstructorAssignment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseSlug" TEXT NOT NULL,
  "courseName" TEXT NOT NULL,
  "assignedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseInstructorAssignment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CourseInstructorAssignment_userId_courseSlug_key" ON "CourseInstructorAssignment"("userId", "courseSlug");
CREATE INDEX IF NOT EXISTS "CourseInstructorAssignment_courseSlug_idx" ON "CourseInstructorAssignment"("courseSlug");

DO $$ BEGIN
  ALTER TABLE "CourseInstructorAssignment" ADD CONSTRAINT "CourseInstructorAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CourseInstructorAssignment" ADD CONSTRAINT "CourseInstructorAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
