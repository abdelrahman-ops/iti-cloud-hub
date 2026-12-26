-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "StorageCategory" AS ENUM ('PROFILE_AVATAR', 'COURSE_IMAGE', 'TASK_ATTACHMENT', 'PROJECT_ATTACHMENT', 'PROJECT_SUBMISSION', 'LEARNING_MATERIAL');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "StorageDeliveryType" AS ENUM ('PUBLIC', 'AUTHENTICATED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "StorageResourceType" AS ENUM ('IMAGE', 'RAW');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "StorageAssetStatus" AS ENUM ('PENDING', 'VERIFIED', 'FAILED', 'DELETED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- AlterTable
ALTER TABLE "TaskAttachment" ADD COLUMN IF NOT EXISTS "assetId" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "avatarAssetId" TEXT,
ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "StorageUploadIntent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "StorageCategory" NOT NULL,
    "targetId" TEXT,
    "folder" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "resourceType" "StorageResourceType" NOT NULL,
    "deliveryType" "StorageDeliveryType" NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "expectedMime" TEXT NOT NULL,
    "maxBytes" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StorageUploadIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StorageAsset" (
    "id" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "folder" TEXT NOT NULL,
    "resourceType" "StorageResourceType" NOT NULL,
    "deliveryType" "StorageDeliveryType" NOT NULL,
    "category" "StorageCategory" NOT NULL,
    "status" "StorageAssetStatus" NOT NULL DEFAULT 'VERIFIED',
    "originalFilename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "format" TEXT,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "secureUrl" TEXT,
    "uploaderId" TEXT NOT NULL,
    "taskId" TEXT,
    "projectId" TEXT,
    "resourceId" TEXT,
    "courseSlug" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorageAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "StorageUploadIntent_publicId_key" ON "StorageUploadIntent"("publicId");
CREATE INDEX IF NOT EXISTS "StorageUploadIntent_userId_createdAt_idx" ON "StorageUploadIntent"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "StorageUploadIntent_expiresAt_idx" ON "StorageUploadIntent"("expiresAt");
CREATE UNIQUE INDEX IF NOT EXISTS "StorageAsset_publicId_key" ON "StorageAsset"("publicId");
CREATE INDEX IF NOT EXISTS "StorageAsset_uploaderId_idx" ON "StorageAsset"("uploaderId");
CREATE INDEX IF NOT EXISTS "StorageAsset_category_courseSlug_idx" ON "StorageAsset"("category", "courseSlug");
CREATE INDEX IF NOT EXISTS "StorageAsset_taskId_idx" ON "StorageAsset"("taskId");
CREATE INDEX IF NOT EXISTS "StorageAsset_projectId_idx" ON "StorageAsset"("projectId");
CREATE INDEX IF NOT EXISTS "StorageAsset_resourceId_idx" ON "StorageAsset"("resourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "TaskAttachment_assetId_key" ON "TaskAttachment"("assetId");
CREATE UNIQUE INDEX IF NOT EXISTS "User_avatarAssetId_key" ON "User"("avatarAssetId");

-- AddForeignKey
ALTER TABLE "TaskAttachment" DROP CONSTRAINT IF EXISTS "TaskAttachment_assetId_fkey";
ALTER TABLE "TaskAttachment" ADD CONSTRAINT "TaskAttachment_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "StorageAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StorageUploadIntent" DROP CONSTRAINT IF EXISTS "StorageUploadIntent_userId_fkey";
ALTER TABLE "StorageUploadIntent" ADD CONSTRAINT "StorageUploadIntent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StorageAsset" DROP CONSTRAINT IF EXISTS "StorageAsset_uploaderId_fkey";
ALTER TABLE "StorageAsset" ADD CONSTRAINT "StorageAsset_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StorageAsset" DROP CONSTRAINT IF EXISTS "StorageAsset_taskId_fkey";
ALTER TABLE "StorageAsset" ADD CONSTRAINT "StorageAsset_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StorageAsset" DROP CONSTRAINT IF EXISTS "StorageAsset_projectId_fkey";
ALTER TABLE "StorageAsset" ADD CONSTRAINT "StorageAsset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StorageAsset" DROP CONSTRAINT IF EXISTS "StorageAsset_resourceId_fkey";
ALTER TABLE "StorageAsset" ADD CONSTRAINT "StorageAsset_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
