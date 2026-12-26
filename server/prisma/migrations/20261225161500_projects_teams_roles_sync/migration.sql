-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "ProjectStatus" AS ENUM ('PLANNING', 'ACTIVE', 'IN_REVIEW', 'COMPLETED', 'ARCHIVED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'TRACK_LEADER';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'SUPERVISOR';

-- AlterTable
ALTER TABLE "AssignmentSlot" ADD COLUMN IF NOT EXISTS "problemId" TEXT,
ADD COLUMN IF NOT EXISTS "slotStatus" TEXT NOT NULL DEFAULT 'SCHEDULED';

-- AlterTable
ALTER TABLE "CohortMember" ADD COLUMN IF NOT EXISTS "leadershipRole" TEXT NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "CohortSolve" ADD COLUMN IF NOT EXISTS "markedByUserId" TEXT,
ADD COLUMN IF NOT EXISTS "solvedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "submissionUrl" TEXT,
ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT NOT NULL DEFAULT 'SHEET_SYNCED';

-- AlterTable
ALTER TABLE "ProblemProgress" ADD COLUMN IF NOT EXISTS "leetcodeUrl" TEXT,
ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT NOT NULL DEFAULT 'SELF_REPORTED';

-- AlterTable
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "completionCriteria" TEXT,
ADD COLUMN IF NOT EXISTS "projectId" TEXT,
ADD COLUMN IF NOT EXISTS "projectTeamId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "rosterMemberId" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "Project" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "courseName" TEXT,
    "objectives" TEXT,
    "startDate" TIMESTAMP(3),
    "dueDate" TIMESTAMP(3),
    "status" "ProjectStatus" NOT NULL DEFAULT 'ACTIVE',
    "teamSize" INTEGER NOT NULL DEFAULT 2,
    "maxTeams" INTEGER,
    "resources" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectTeam" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "leaderMemberId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectTeamMember" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectTeamMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectAssignmentHistory" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "teamId" TEXT,
    "memberId" TEXT,
    "action" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectAssignmentHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Project_status_dueDate_idx" ON "Project"("status", "dueDate");
CREATE INDEX IF NOT EXISTS "Project_courseName_idx" ON "Project"("courseName");
CREATE INDEX IF NOT EXISTS "ProjectTeam_projectId_idx" ON "ProjectTeam"("projectId");
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectTeam_projectId_name_key" ON "ProjectTeam"("projectId", "name");
CREATE INDEX IF NOT EXISTS "ProjectTeamMember_teamId_idx" ON "ProjectTeamMember"("teamId");
CREATE INDEX IF NOT EXISTS "ProjectTeamMember_memberId_idx" ON "ProjectTeamMember"("memberId");
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectTeamMember_projectId_memberId_key" ON "ProjectTeamMember"("projectId", "memberId");
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectTeamMember_teamId_memberId_key" ON "ProjectTeamMember"("teamId", "memberId");
CREATE INDEX IF NOT EXISTS "ProjectAssignmentHistory_projectId_createdAt_idx" ON "ProjectAssignmentHistory"("projectId", "createdAt");
CREATE INDEX IF NOT EXISTS "Task_projectId_idx" ON "Task"("projectId");
CREATE INDEX IF NOT EXISTS "Task_projectTeamId_idx" ON "Task"("projectTeamId");
CREATE UNIQUE INDEX IF NOT EXISTS "User_rosterMemberId_key" ON "User"("rosterMemberId");

-- AddForeignKey
ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_rosterMemberId_fkey";
ALTER TABLE "User" ADD CONSTRAINT "User_rosterMemberId_fkey" FOREIGN KEY ("rosterMemberId") REFERENCES "CohortMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Task" DROP CONSTRAINT IF EXISTS "Task_projectId_fkey";
ALTER TABLE "Task" ADD CONSTRAINT "Task_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Task" DROP CONSTRAINT IF EXISTS "Task_projectTeamId_fkey";
ALTER TABLE "Task" ADD CONSTRAINT "Task_projectTeamId_fkey" FOREIGN KEY ("projectTeamId") REFERENCES "ProjectTeam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProjectTeam" DROP CONSTRAINT IF EXISTS "ProjectTeam_projectId_fkey";
ALTER TABLE "ProjectTeam" ADD CONSTRAINT "ProjectTeam_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectTeam" DROP CONSTRAINT IF EXISTS "ProjectTeam_leaderMemberId_fkey";
ALTER TABLE "ProjectTeam" ADD CONSTRAINT "ProjectTeam_leaderMemberId_fkey" FOREIGN KEY ("leaderMemberId") REFERENCES "CohortMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProjectTeamMember" DROP CONSTRAINT IF EXISTS "ProjectTeamMember_projectId_fkey";
ALTER TABLE "ProjectTeamMember" ADD CONSTRAINT "ProjectTeamMember_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectTeamMember" DROP CONSTRAINT IF EXISTS "ProjectTeamMember_teamId_fkey";
ALTER TABLE "ProjectTeamMember" ADD CONSTRAINT "ProjectTeamMember_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "ProjectTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectTeamMember" DROP CONSTRAINT IF EXISTS "ProjectTeamMember_memberId_fkey";
ALTER TABLE "ProjectTeamMember" ADD CONSTRAINT "ProjectTeamMember_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "CohortMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectAssignmentHistory" DROP CONSTRAINT IF EXISTS "ProjectAssignmentHistory_projectId_fkey";
ALTER TABLE "ProjectAssignmentHistory" ADD CONSTRAINT "ProjectAssignmentHistory_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectAssignmentHistory" DROP CONSTRAINT IF EXISTS "ProjectAssignmentHistory_teamId_fkey";
ALTER TABLE "ProjectAssignmentHistory" ADD CONSTRAINT "ProjectAssignmentHistory_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "ProjectTeam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProjectAssignmentHistory" DROP CONSTRAINT IF EXISTS "ProjectAssignmentHistory_memberId_fkey";
ALTER TABLE "ProjectAssignmentHistory" ADD CONSTRAINT "ProjectAssignmentHistory_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "CohortMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Mark verified roster leadership metadata on existing CohortMember rows:
-- Ahmed Maher = ITI Track Supervisor / Instructor (excluded from student rotation/team pool)
-- A. Ataa = System Admin & cohort student
-- Mahmoud = Cohort student & Leader
UPDATE "CohortMember" SET "leadershipRole" = 'SUPERVISOR', "isActive" = false WHERE "displayName" = 'Ahmed Maher';
UPDATE "CohortMember" SET "leadershipRole" = 'ADMIN', "isActive" = true WHERE "displayName" = 'A. Ataa';
UPDATE "CohortMember" SET "leadershipRole" = 'LEADER', "isActive" = true WHERE "displayName" = 'Mahmoud';
