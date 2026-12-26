import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import type {
  PrismaClient,
  StorageAsset,
  StorageCategory,
  StorageDeliveryType,
  StorageResourceType,
  User,
} from '@prisma/client';
import { getCloudinaryStatus, getEnv, type AppEnv } from '../config/index.js';
import { isStaffRole } from './auth.js';

export interface CloudinaryResourceMeta {
  publicId: string;
  resourceType: 'image' | 'raw';
  deliveryType: 'upload' | 'authenticated';
  format: string;
  bytes: number;
  width?: number;
  height?: number;
  secureUrl: string;
}

export interface CloudinaryProvider {
  signUpload(params: {
    folder: string;
    publicId: string;
    timestamp: number;
    resourceType: 'image' | 'raw';
    deliveryType: 'upload' | 'authenticated';
  }): {
    cloudName: string;
    apiKey: string;
    signature: string;
    uploadUrl: string;
  };
  verifyResource(params: {
    publicId: string;
    resourceType: 'image' | 'raw';
    deliveryType: 'upload' | 'authenticated';
  }): Promise<CloudinaryResourceMeta>;
  generateSignedUrl(params: {
    publicId: string;
    resourceType: 'image' | 'raw';
    deliveryType: 'upload' | 'authenticated';
    format?: string | null;
    expiresInSeconds?: number;
  }): string;
  destroy(params: {
    publicId: string;
    resourceType: 'image' | 'raw';
    deliveryType: 'upload' | 'authenticated';
  }): Promise<void>;
}

export function createLiveCloudinaryProvider(env: AppEnv): CloudinaryProvider | null {
  const status = getCloudinaryStatus(env);
  if (!status.configured || !status.cloudName || !status.apiKey) {
    return null;
  }

  const cloudName = status.cloudName;
  const apiKey = status.apiKey;
  const apiSecret = env.CLOUDINARY_API_SECRET.trim();

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });

  return {
    signUpload({ folder, publicId, timestamp, resourceType, deliveryType }) {
      const paramsToSign: Record<string, string | number> = {
        folder,
        public_id: publicId,
        timestamp,
        type: deliveryType,
      };
      const signature = cloudinary.utils.api_sign_request(paramsToSign, apiSecret);
      return {
        cloudName,
        apiKey,
        signature,
        uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
      };
    },

    async verifyResource({ publicId, resourceType, deliveryType }) {
      const fullId = publicId;
      const res = (await cloudinary.api.resource(fullId, {
        resource_type: resourceType,
        type: deliveryType,
      })) as {
        public_id: string;
        format?: string;
        bytes: number;
        width?: number;
        height?: number;
        secure_url: string;
      };
      return {
        publicId: res.public_id,
        resourceType,
        deliveryType,
        format: (res.format || '').toLowerCase(),
        bytes: Number(res.bytes) || 0,
        width: res.width,
        height: res.height,
        secureUrl: res.secure_url,
      };
    },

    generateSignedUrl({ publicId, resourceType, deliveryType, format, expiresInSeconds = 300 }) {
      if (deliveryType === 'upload') {
        return cloudinary.url(publicId, {
          resource_type: resourceType,
          type: 'upload',
          secure: true,
          format: format || undefined,
        });
      }
      const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
      return cloudinary.utils.private_download_url(publicId, format || '', {
        resource_type: resourceType,
        type: 'authenticated',
        expires_at: expiresAt,
      });
    },

    async destroy({ publicId, resourceType, deliveryType }) {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
        type: deliveryType,
        invalidate: true,
      });
    },
  };
}

interface CategoryPolicy {
  folderPrefix: string;
  deliveryType: StorageDeliveryType;
  maxBytes: number;
  allowedMimes: Set<string>;
  allowedExts: Set<string>;
}

const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

const DOC_MIMES = new Set([
  ...IMAGE_MIMES,
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const DOC_EXTS = new Set([
  ...IMAGE_EXTS,
  '.pdf', '.txt', '.md', '.csv', '.json', '.zip',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.py', '.sh', '.sql', '.js', '.ts', '.tsx', '.jsx', '.yaml', '.yml',
]);

// Notice: SVG & HTML are intentionally excluded to prevent stored XSS / executable script uploads!
export const CATEGORY_POLICIES: Record<StorageCategory, CategoryPolicy> = {
  PROFILE_AVATAR: {
    folderPrefix: 'cloudhub/avatars',
    deliveryType: 'PUBLIC',
    maxBytes: 5 * 1024 * 1024,
    allowedMimes: IMAGE_MIMES,
    allowedExts: IMAGE_EXTS,
  },
  COURSE_IMAGE: {
    folderPrefix: 'cloudhub/courses',
    deliveryType: 'PUBLIC',
    maxBytes: 8 * 1024 * 1024,
    allowedMimes: new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']),
    allowedExts: new Set(['.png', '.jpg', '.jpeg', '.webp']),
  },
  TASK_ATTACHMENT: {
    folderPrefix: 'cloudhub/tasks',
    deliveryType: 'AUTHENTICATED',
    maxBytes: 15 * 1024 * 1024,
    allowedMimes: DOC_MIMES,
    allowedExts: DOC_EXTS,
  },
  PROJECT_ATTACHMENT: {
    folderPrefix: 'cloudhub/projects',
    deliveryType: 'AUTHENTICATED',
    maxBytes: 20 * 1024 * 1024,
    allowedMimes: DOC_MIMES,
    allowedExts: DOC_EXTS,
  },
  PROJECT_SUBMISSION: {
    folderPrefix: 'cloudhub/submissions',
    deliveryType: 'AUTHENTICATED',
    maxBytes: 20 * 1024 * 1024,
    allowedMimes: DOC_MIMES,
    allowedExts: DOC_EXTS,
  },
  LEARNING_MATERIAL: {
    folderPrefix: 'cloudhub/materials',
    deliveryType: 'AUTHENTICATED',
    maxBytes: 25 * 1024 * 1024,
    allowedMimes: DOC_MIMES,
    allowedExts: DOC_EXTS,
  },
};

export function inferCloudinaryResourceType(mimeType: string, ext: string): StorageResourceType {
  const m = mimeType.toLowerCase();
  if (IMAGE_MIMES.has(m) || IMAGE_EXTS.has(ext) || m === 'application/pdf' || ext === '.pdf') {
    return 'IMAGE';
  }
  return 'RAW';
}

export class StorageError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'StorageError';
  }
}

export class CloudinaryStorageService {
  private readonly prisma: PrismaClient;
  private readonly customProvider?: CloudinaryProvider | null;

  constructor(prisma: PrismaClient, opts?: { provider?: CloudinaryProvider | null }) {
    this.prisma = prisma;
    this.customProvider = opts?.provider;
  }

  private getProvider(): CloudinaryProvider {
    const provider =
      this.customProvider !== undefined
        ? this.customProvider
        : createLiveCloudinaryProvider(getEnv());
    if (!provider) {
      throw new StorageError(
        503,
        'CLOUDINARY_NOT_CONFIGURED',
        'Cloudinary storage is not configured on this server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
      );
    }
    return provider;
  }

  private async assertUploadTargetAuthorized(
    user: User,
    category: StorageCategory,
    targetId: string | null | undefined,
  ): Promise<void> {
    if (category === 'COURSE_IMAGE') {
      if (!['ADMIN', 'SUPERVISOR', 'TRACK_LEADER'].includes(user.role)) {
        throw new StorageError(403, 'FORBIDDEN', 'Only Admin, Supervisor, or Track Leader can update course cover images.');
      }
      if (!targetId) {
        throw new StorageError(400, 'MISSING_TARGET', 'Course slug is required.');
      }
      return;
    }

    if (category === 'TASK_ATTACHMENT') {
      if (!targetId) throw new StorageError(400, 'MISSING_TARGET', 'Task ID is required.');
      const task = await this.prisma.task.findUnique({ where: { id: targetId } });
      if (!task) throw new StorageError(404, 'NOT_FOUND', 'Task not found.');
      const assignees = Array.isArray(task.assigneeIds) ? (task.assigneeIds as string[]) : [];
      const canAccess =
        task.visibility === 'COHORT' ||
        task.visibility === 'OFFICIAL' ||
        isStaffRole(user.role) ||
        task.ownerId === user.id ||
        assignees.includes(user.id);
      if (!canAccess) {
        throw new StorageError(403, 'FORBIDDEN', 'You are not authorized to upload to this private task.');
      }
      return;
    }

    if (category === 'PROJECT_ATTACHMENT' || category === 'PROJECT_SUBMISSION') {
      if (!targetId) throw new StorageError(400, 'MISSING_TARGET', 'Project ID is required.');
      const project = await this.prisma.project.findUnique({
        where: { id: targetId },
        include: { memberships: { select: { memberId: true } } },
      });
      if (!project) throw new StorageError(404, 'NOT_FOUND', 'Project not found.');
      if (category === 'PROJECT_ATTACHMENT') {
        if (!['ADMIN', 'SUPERVISOR', 'TRACK_LEADER'].includes(user.role)) {
          throw new StorageError(403, 'FORBIDDEN', 'Only project managers can upload official project attachments.');
        }
        return;
      }
      // PROJECT_SUBMISSION: allowed for staff or any member assigned to a team in this project
      const isProjectMember =
        Boolean(user.rosterMemberId) &&
        project.memberships.some((m) => m.memberId === user.rosterMemberId);
      if (!isStaffRole(user.role) && !isProjectMember && project.createdById !== user.id) {
        throw new StorageError(403, 'FORBIDDEN', 'Only assigned project team members or managers can upload project submissions.');
      }
      return;
    }

    if (category === 'LEARNING_MATERIAL' && targetId) {
      const resource = await this.prisma.resource.findUnique({ where: { id: targetId } });
      if (!resource) throw new StorageError(404, 'NOT_FOUND', 'Learning material record not found.');
    }
  }

  async authorizeUpload(params: {
    user: User;
    category: StorageCategory;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    targetId?: string | null;
  }) {
    const provider = this.getProvider();
    const policy = CATEGORY_POLICIES[params.category];
    const ext = extname(params.filename).toLowerCase();
    const mime = params.mimeType.toLowerCase();

    if (!policy.allowedExts.has(ext) || (!policy.allowedMimes.has(mime) && mime !== 'application/octet-stream')) {
      throw new StorageError(
        400,
        'UNSUPPORTED_FILE_TYPE',
        `File "${params.filename}" (${mime}) is not allowed for ${params.category}.`,
      );
    }

    if (params.sizeBytes <= 0 || params.sizeBytes > policy.maxBytes) {
      const maxMb = Math.round(policy.maxBytes / (1024 * 1024));
      throw new StorageError(
        400,
        'FILE_TOO_LARGE',
        `File exceeds the ${maxMb} MB limit for ${params.category}.`,
      );
    }

    await this.assertUploadTargetAuthorized(params.user, params.category, params.targetId);

    // Per-user quota guard: max 25 upload authorizations in 15 minutes
    const recentCutoff = new Date(Date.now() - 15 * 60 * 1000);
    const recentIntents = await this.prisma.storageUploadIntent.count({
      where: { userId: params.user.id, createdAt: { gte: recentCutoff } },
    });
    if (recentIntents >= 25) {
      throw new StorageError(429, 'UPLOAD_QUOTA_EXCEEDED', 'Too many uploads in a short time. Please wait a few minutes.');
    }

    const resourceType = inferCloudinaryResourceType(mime, ext);
    const safeTarget = (params.targetId || params.user.id).replace(/[^a-zA-Z0-9_-]/g, '');
    const folder = `${policy.folderPrefix}/${safeTarget}`;
    const shortId = randomUUID().replace(/-/g, '').slice(0, 20);
    const publicId = `${folder}/${shortId}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const cldResource = resourceType === 'IMAGE' ? 'image' : 'raw';
    const cldDelivery = policy.deliveryType === 'PUBLIC' ? 'upload' : 'authenticated';

    const signed = provider.signUpload({
      folder,
      publicId: shortId,
      timestamp,
      resourceType: cldResource,
      deliveryType: cldDelivery,
    });

    const intent = await this.prisma.storageUploadIntent.create({
      data: {
        userId: params.user.id,
        category: params.category,
        targetId: params.targetId ?? null,
        folder,
        publicId,
        resourceType,
        deliveryType: policy.deliveryType,
        originalFilename: params.filename.slice(0, 220),
        expectedMime: mime,
        maxBytes: policy.maxBytes,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    return {
      intentId: intent.id,
      uploadUrl: signed.uploadUrl,
      cloudName: signed.cloudName,
      apiKey: signed.apiKey,
      signature: signed.signature,
      timestamp,
      folder,
      publicId: shortId,
      fullPublicId: publicId,
      resourceType: cldResource,
      deliveryType: cldDelivery,
      maxBytes: policy.maxBytes,
    };
  }

  async verifyAndRegisterUpload(params: {
    user: User;
    intentId: string;
    title?: string | null;
  }) {
    const provider = this.getProvider();
    const intent = await this.prisma.storageUploadIntent.findUnique({
      where: { id: params.intentId },
    });

    if (!intent) {
      throw new StorageError(404, 'INTENT_NOT_FOUND', 'Upload authorization ticket not found.');
    }
    if (intent.userId !== params.user.id) {
      throw new StorageError(403, 'FORBIDDEN', 'You cannot consume another user’s upload ticket.');
    }
    if (intent.consumedAt) {
      throw new StorageError(409, 'INTENT_ALREADY_CONSUMED', 'This upload authorization was already used.');
    }
    if (intent.expiresAt.getTime() < Date.now()) {
      throw new StorageError(410, 'INTENT_EXPIRED', 'Upload authorization expired. Please retry the upload.');
    }

    const cldResource = intent.resourceType === 'IMAGE' ? 'image' : 'raw';
    const cldDelivery = intent.deliveryType === 'PUBLIC' ? 'upload' : 'authenticated';

    let verified: CloudinaryResourceMeta;
    try {
      verified = await provider.verifyResource({
        publicId: intent.publicId,
        resourceType: cldResource,
        deliveryType: cldDelivery,
      });
    } catch {
      throw new StorageError(
        422,
        'ASSET_VERIFICATION_FAILED',
        'Uploaded asset could not be verified on Cloudinary.',
      );
    }

    if (verified.bytes <= 0 || verified.bytes > intent.maxBytes) {
      await provider
        .destroy({ publicId: intent.publicId, resourceType: cldResource, deliveryType: cldDelivery })
        .catch(() => {});
      throw new StorageError(400, 'VERIFIED_SIZE_INVALID', 'Verified file size exceeds allowed limits.');
    }

    // Never persist raw public URLs for AUTHENTICATED private assets
    const storedSecureUrl = intent.deliveryType === 'PUBLIC' ? verified.secureUrl : null;

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const consumed = await tx.storageUploadIntent.updateMany({
          where: { id: intent.id, consumedAt: null },
          data: { consumedAt: new Date() },
        });
        if (consumed.count === 0) {
          throw new StorageError(409, 'INTENT_ALREADY_CONSUMED', 'Upload ticket already consumed.');
        }

        const asset = await tx.storageAsset.create({
          data: {
            publicId: intent.publicId,
            folder: intent.folder,
            resourceType: intent.resourceType,
            deliveryType: intent.deliveryType,
            category: intent.category,
            status: 'VERIFIED',
            originalFilename: intent.originalFilename,
            mimeType: intent.expectedMime,
            format: verified.format || null,
            sizeBytes: verified.bytes,
            width: verified.width ?? null,
            height: verified.height ?? null,
            secureUrl: storedSecureUrl,
            uploaderId: params.user.id,
            taskId: intent.category === 'TASK_ATTACHMENT' ? intent.targetId : null,
            projectId:
              intent.category === 'PROJECT_ATTACHMENT' || intent.category === 'PROJECT_SUBMISSION'
                ? intent.targetId
                : null,
            resourceId: intent.category === 'LEARNING_MATERIAL' ? intent.targetId : null,
            courseSlug: intent.category === 'COURSE_IMAGE' ? intent.targetId : null,
          },
        });

        let taskAttachmentId: string | null = null;

        if (intent.category === 'PROFILE_AVATAR' && storedSecureUrl) {
          await tx.user.update({
            where: { id: params.user.id },
            data: { avatarUrl: storedSecureUrl, avatarAssetId: asset.id },
          });
        } else if (intent.category === 'TASK_ATTACHMENT' && intent.targetId) {
          const att = await tx.taskAttachment.create({
            data: {
              taskId: intent.targetId,
              assetId: asset.id,
              uploaderId: params.user.id,
              uploaderName: params.user.nickname,
              kind: 'UPLOAD',
              title: params.title?.trim() || intent.originalFilename,
              filename: intent.originalFilename,
              storageKey: asset.publicId,
              mimeType: intent.expectedMime,
              sizeBytes: verified.bytes,
            },
          });
          taskAttachmentId = att.id;
        }

        return { asset, taskAttachmentId };
      });

      return result;
    } catch (err) {
      // Orphan prevention: if DB persistence failed after Cloudinary upload, clean up Cloudinary!
      await provider
        .destroy({ publicId: intent.publicId, resourceType: cldResource, deliveryType: cldDelivery })
        .catch(() => {});
      throw err;
    }
  }

  async canUserAccessAsset(user: User | null, asset: StorageAsset): Promise<boolean> {
    if (asset.status === 'DELETED') return false;
    if (asset.deliveryType === 'PUBLIC') return true;
    if (!user) return false;
    if (isStaffRole(user.role) || asset.uploaderId === user.id) return true;

    if (asset.taskId) {
      const task = await this.prisma.task.findUnique({ where: { id: asset.taskId } });
      if (!task) return false;
      if (task.visibility === 'COHORT' || task.visibility === 'OFFICIAL') return true;
      const assignees = Array.isArray(task.assigneeIds) ? (task.assigneeIds as string[]) : [];
      return task.ownerId === user.id || assignees.includes(user.id);
    }

    if (asset.projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: asset.projectId },
        include: { memberships: { select: { memberId: true } } },
      });
      if (!project) return false;
      if (asset.category === 'PROJECT_ATTACHMENT') return true;
      // PROJECT_SUBMISSION: only uploader, project creator, staff, or same-project team members
      if (project.createdById === user.id) return true;
      return Boolean(
        user.rosterMemberId && project.memberships.some((m) => m.memberId === user.rosterMemberId),
      );
    }

    if (asset.category === 'LEARNING_MATERIAL') return true;

    return false;
  }

  async getAuthorizedDeliveryUrl(user: User | null, assetId: string): Promise<{ url: string; asset: StorageAsset }> {
    const asset = await this.prisma.storageAsset.findUnique({ where: { id: assetId } });
    if (!asset || asset.status === 'DELETED') {
      throw new StorageError(404, 'NOT_FOUND', 'Asset not found.');
    }
    const allowed = await this.canUserAccessAsset(user, asset);
    if (!allowed) {
      throw new StorageError(403, 'FORBIDDEN', 'You are not authorized to access this private file.');
    }
    if (asset.deliveryType === 'PUBLIC' && asset.secureUrl) {
      return { url: asset.secureUrl, asset };
    }
    const provider = this.getProvider();
    const url = provider.generateSignedUrl({
      publicId: asset.publicId,
      resourceType: asset.resourceType === 'IMAGE' ? 'image' : 'raw',
      deliveryType: asset.deliveryType === 'PUBLIC' ? 'upload' : 'authenticated',
      format: asset.format,
      expiresInSeconds: 300,
    });
    return { url, asset };
  }

  async deleteAsset(user: User, assetId: string): Promise<void> {
    const asset = await this.prisma.storageAsset.findUnique({ where: { id: assetId } });
    if (!asset || asset.status === 'DELETED') {
      throw new StorageError(404, 'NOT_FOUND', 'Asset not found.');
    }
    if (asset.uploaderId !== user.id && !isStaffRole(user.role)) {
      throw new StorageError(403, 'FORBIDDEN', 'Only the owner or an administrator can delete this asset.');
    }

    const provider = this.getProvider();
    const cldResource = asset.resourceType === 'IMAGE' ? 'image' : 'raw';
    const cldDelivery = asset.deliveryType === 'PUBLIC' ? 'upload' : 'authenticated';

    // Retry transient Cloudinary destroy up to 2 times
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await provider.destroy({
          publicId: asset.publicId,
          resourceType: cldResource,
          deliveryType: cldDelivery,
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (lastErr) {
      throw new StorageError(502, 'STORAGE_DELETE_FAILED', 'Could not delete asset from Cloudinary. Please retry.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.taskAttachment.deleteMany({ where: { assetId: asset.id } });
      await tx.user.updateMany({
        where: { avatarAssetId: asset.id },
        data: { avatarAssetId: null, avatarUrl: null },
      });
      await tx.storageAsset.update({
        where: { id: asset.id },
        data: { status: 'DELETED', secureUrl: null },
      });
    });
  }
}
