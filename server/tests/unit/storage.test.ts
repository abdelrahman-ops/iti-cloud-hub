import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient, StorageAsset, StorageUploadIntent, User } from '@prisma/client';
import {
  CloudinaryStorageService,
  StorageError,
  type CloudinaryProvider,
} from '../../src/lib/cloudinaryStorage.js';

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    nickname: 'alice',
    avatar: 'penguin',
    avatarUrl: null,
    avatarAssetId: null,
    title: 'Cloud Apprentice',
    role: 'MEMBER',
    favoriteTech: 'Docker',
    bio: null,
    isPublic: true,
    recoveryCodeHash: 'hash',
    rosterMemberId: 'member-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeMockProvider(overrides: Partial<CloudinaryProvider> = {}): CloudinaryProvider {
  return {
    signUpload: vi.fn(({ folder, publicId, resourceType }) => ({
      cloudName: 'cloudhub-test',
      apiKey: 'test-key',
      signature: 'signed-sig',
      uploadUrl: `https://api.cloudinary.com/v1_1/cloudhub-test/${resourceType}/upload`,
      folder,
      publicId,
    })),
    verifyResource: vi.fn(async ({ publicId, resourceType, deliveryType }) => ({
      publicId,
      resourceType,
      deliveryType,
      format: 'png',
      bytes: 120_000,
      width: 512,
      height: 512,
      secureUrl: `https://res.cloudinary.com/cloudhub-test/${resourceType}/${deliveryType}/${publicId}.png`,
    })),
    generateSignedUrl: vi.fn(({ publicId, resourceType, deliveryType }) =>
      `https://res.cloudinary.com/cloudhub-test/${resourceType}/${deliveryType}/s--sig--/${publicId}`,
    ),
    destroy: vi.fn(async () => undefined),
    ...overrides,
  };
}

function makeMockPrisma() {
  const intents = new Map<string, StorageUploadIntent>();
  const assets = new Map<string, StorageAsset>();
  const users = new Map<string, User>();
  const tasks = new Map<string, Record<string, unknown>>();
  const projects = new Map<string, Record<string, unknown>>();
  const taskAttachments = new Map<string, Record<string, unknown>>();
  let seq = 1;

  const prisma = {
    storageUploadIntent: {
      count: vi.fn(async () => 0),
      create: vi.fn(async ({ data }: { data: Omit<StorageUploadIntent, 'id' | 'createdAt' | 'consumedAt'> }) => {
        const record: StorageUploadIntent = {
          id: `intent-${seq++}`,
          ...data,
          consumedAt: null,
          createdAt: new Date(),
        };
        intents.set(record.id, record);
        return record;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => intents.get(where.id) ?? null),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string; consumedAt: null }; data: { consumedAt: Date } }) => {
        const existing = intents.get(where.id);
        if (!existing || existing.consumedAt !== null) return { count: 0 };
        intents.set(where.id, { ...existing, consumedAt: data.consumedAt });
        return { count: 1 };
      }),
    },
    storageAsset: {
      create: vi.fn(async ({ data }: { data: Omit<StorageAsset, 'id' | 'createdAt' | 'updatedAt'> }) => {
        const record: StorageAsset = {
          id: `asset-${seq++}`,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        assets.set(record.id, record);
        return record;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => assets.get(where.id) ?? null),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<StorageAsset> }) => {
        const existing = assets.get(where.id);
        if (!existing) throw new Error('Asset not found');
        const next = { ...existing, ...data, updatedAt: new Date() };
        assets.set(where.id, next);
        return next;
      }),
    },
    user: {
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<User> }) => {
        const u = users.get(where.id) ?? makeUser({ id: where.id });
        const next = { ...u, ...data };
        users.set(where.id, next);
        return next;
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    task: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => tasks.get(where.id) ?? null),
    },
    project: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => projects.get(where.id) ?? null),
    },
    taskAttachment: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `att-${seq++}`, ...data, createdAt: new Date() };
        taskAttachments.set(rec.id, rec);
        return rec;
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };

  return {
    prisma: prisma as unknown as PrismaClient,
    intents,
    assets,
    tasks,
    projects,
    taskAttachments,
    users,
  };
}

describe('CloudinaryStorageService', () => {
  it('1. Allows authorized user to upload and register a profile image', async () => {
    const { prisma, assets, users } = makeMockPrisma();
    const provider = makeMockProvider();
    const storage = new CloudinaryStorageService(prisma, { provider });
    const user = makeUser();

    const auth = await storage.authorizeUpload({
      user,
      category: 'PROFILE_AVATAR',
      filename: 'avatar.png',
      mimeType: 'image/png',
      sizeBytes: 120_000,
    });

    expect(auth.resourceType).toBe('image');
    expect(auth.deliveryType).toBe('upload');
    expect(auth.folder).toBe('cloudhub/avatars/user-1');

    const reg = await storage.verifyAndRegisterUpload({ user, intentId: auth.intentId });
    expect(reg.asset.status).toBe('VERIFIED');
    expect(reg.asset.secureUrl).toContain('https://res.cloudinary.com/');
    expect(assets.size).toBe(1);
    expect(users.get(user.id)?.avatarUrl).toBe(reg.asset.secureUrl);
  });

  it('2. Allows authorized user to upload a PDF task attachment as authenticated asset', async () => {
    const { prisma, tasks, taskAttachments } = makeMockPrisma();
    tasks.set('task-1', { id: 'task-1', ownerId: 'user-1', visibility: 'PERSONAL', assigneeIds: [] });

    const provider = makeMockProvider({
      verifyResource: vi.fn(async ({ publicId, resourceType, deliveryType }) => ({
        publicId,
        resourceType,
        deliveryType,
        format: 'pdf',
        bytes: 450_000,
        secureUrl: `https://res.cloudinary.com/cloudhub-test/${resourceType}/${deliveryType}/${publicId}.pdf`,
      })),
    });
    const storage = new CloudinaryStorageService(prisma, { provider });
    const user = makeUser();

    const auth = await storage.authorizeUpload({
      user,
      category: 'TASK_ATTACHMENT',
      filename: 'lab-brief.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 450_000,
      targetId: 'task-1',
    });

    expect(auth.resourceType).toBe('image');
    expect(auth.deliveryType).toBe('authenticated');

    const reg = await storage.verifyAndRegisterUpload({ user, intentId: auth.intentId });
    // Private authenticated assets never store public secureUrl
    expect(reg.asset.secureUrl).toBeNull();
    expect(reg.asset.deliveryType).toBe('AUTHENTICATED');
    expect(taskAttachments.size).toBe(1);
  });

  it('3. Allows team member to upload a supported ZIP project submission as raw authenticated asset', async () => {
    const { prisma, projects } = makeMockPrisma();
    projects.set('proj-1', {
      id: 'proj-1',
      createdById: 'admin-1',
      memberships: [{ memberId: 'member-1' }],
    });
    const provider = makeMockProvider({
      verifyResource: vi.fn(async ({ publicId, resourceType, deliveryType }) => ({
        publicId,
        resourceType,
        deliveryType,
        format: 'zip',
        bytes: 2_500_000,
        secureUrl: `https://res.cloudinary.com/cloudhub-test/raw/authenticated/${publicId}.zip`,
      })),
    });
    const storage = new CloudinaryStorageService(prisma, { provider });
    const user = makeUser({ rosterMemberId: 'member-1' });

    const auth = await storage.authorizeUpload({
      user,
      category: 'PROJECT_SUBMISSION',
      filename: 'capstone.zip',
      mimeType: 'application/zip',
      sizeBytes: 2_500_000,
      targetId: 'proj-1',
    });

    expect(auth.resourceType).toBe('raw');
    expect(auth.deliveryType).toBe('authenticated');

    const reg = await storage.verifyAndRegisterUpload({ user, intentId: auth.intentId });
    expect(reg.asset.resourceType).toBe('RAW');
    expect(reg.asset.sizeBytes).toBe(2_500_000);
  });

  it('4. Rejects invalid MIME types (SVG/HTML) and oversized files', async () => {
    const { prisma } = makeMockPrisma();
    const provider = makeMockProvider();
    const storage = new CloudinaryStorageService(prisma, { provider });
    const user = makeUser();

    await expect(
      storage.authorizeUpload({
        user,
        category: 'PROFILE_AVATAR',
        filename: 'evil.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 1024,
      }),
    ).rejects.toThrow(StorageError);

    await expect(
      storage.authorizeUpload({
        user,
        category: 'PROFILE_AVATAR',
        filename: 'huge.png',
        mimeType: 'image/png',
        sizeBytes: 10 * 1024 * 1024, // > 5 MB avatar limit
      }),
    ).rejects.toThrow(/5 MB limit/);
  });

  it('5. Rejects upload to an unauthorized project (non-member)', async () => {
    const { prisma, projects } = makeMockPrisma();
    projects.set('proj-1', {
      id: 'proj-1',
      createdById: 'admin-1',
      memberships: [{ memberId: 'other-member' }],
    });
    const storage = new CloudinaryStorageService(prisma, { provider: makeMockProvider() });
    const outsider = makeUser({ id: 'outsider', rosterMemberId: 'outsider-member' });

    await expect(
      storage.authorizeUpload({
        user: outsider,
        category: 'PROJECT_SUBMISSION',
        filename: 'report.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1000,
        targetId: 'proj-1',
      }),
    ).rejects.toThrow(/Only assigned project team members/);
  });

  it('6. Prevents unauthorized user from accessing another user’s private submission or private task asset', async () => {
    const { prisma, projects, tasks } = makeMockPrisma();
    projects.set('proj-1', {
      id: 'proj-1',
      createdById: 'admin-1',
      memberships: [{ memberId: 'member-1' }],
    });
    tasks.set('task-priv', { id: 'task-priv', ownerId: 'user-1', visibility: 'PERSONAL', assigneeIds: [] });

    const provider = makeMockProvider();
    const storage = new CloudinaryStorageService(prisma, { provider });
    const owner = makeUser({ id: 'user-1', rosterMemberId: 'member-1' });
    const outsider = makeUser({ id: 'user-2', nickname: 'bob', rosterMemberId: 'member-2' });

    const subAuth = await storage.authorizeUpload({
      user: owner,
      category: 'PROJECT_SUBMISSION',
      filename: 'final.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1000,
      targetId: 'proj-1',
    });
    const subReg = await storage.verifyAndRegisterUpload({ user: owner, intentId: subAuth.intentId });

    await expect(storage.getAuthorizedDeliveryUrl(outsider, subReg.asset.id)).rejects.toThrow(
      /not authorized/i,
    );
    const signed = await storage.getAuthorizedDeliveryUrl(owner, subReg.asset.id);
    expect(signed.url).toContain('s--sig--');

    const taskAuth = await storage.authorizeUpload({
      user: owner,
      category: 'TASK_ATTACHMENT',
      filename: 'notes.md',
      mimeType: 'text/markdown',
      sizeBytes: 512,
      targetId: 'task-priv',
    });
    const taskReg = await storage.verifyAndRegisterUpload({ user: owner, intentId: taskAuth.intentId });
    await expect(storage.getAuthorizedDeliveryUrl(outsider, taskReg.asset.id)).rejects.toThrow(
      /not authorized/i,
    );
  });

  it('7. Prevents non-owner non-admin from deleting another user’s attachment', async () => {
    const { prisma, tasks } = makeMockPrisma();
    tasks.set('task-1', { id: 'task-1', ownerId: 'user-1', visibility: 'COHORT', assigneeIds: [] });
    const storage = new CloudinaryStorageService(prisma, { provider: makeMockProvider() });
    const owner = makeUser({ id: 'user-1' });
    const other = makeUser({ id: 'user-2', role: 'MEMBER' });

    const auth = await storage.authorizeUpload({
      user: owner,
      category: 'TASK_ATTACHMENT',
      filename: 'doc.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      targetId: 'task-1',
    });
    const reg = await storage.verifyAndRegisterUpload({ user: owner, intentId: auth.intentId });

    await expect(storage.deleteAsset(other, reg.asset.id)).rejects.toThrow(/Only the owner or an administrator/);
  });

  it('8. Failed Cloudinary verification does not create misleading DB asset records and prevents ticket reuse', async () => {
    const { prisma, assets } = makeMockPrisma();
    const provider = makeMockProvider({
      verifyResource: vi.fn(async () => {
        throw new Error('404 not found on Cloudinary');
      }),
    });
    const storage = new CloudinaryStorageService(prisma, { provider });
    const user = makeUser();

    const auth = await storage.authorizeUpload({
      user,
      category: 'PROFILE_AVATAR',
      filename: 'pic.png',
      mimeType: 'image/png',
      sizeBytes: 10_000,
    });

    await expect(storage.verifyAndRegisterUpload({ user, intentId: auth.intentId })).rejects.toThrow(
      /could not be verified/,
    );
    expect(assets.size).toBe(0);
  });

  it('9. Failed DB persistence cleans up orphaned Cloudinary upload', async () => {
    const { prisma } = makeMockPrisma();
    const destroyMock = vi.fn(async () => undefined);
    const provider = makeMockProvider({ destroy: destroyMock });
    (prisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction = vi.fn(async () => {
      throw new Error('Simulated PostgreSQL constraint failure');
    });

    const storage = new CloudinaryStorageService(prisma, { provider });
    const user = makeUser();
    const auth = await storage.authorizeUpload({
      user,
      category: 'PROFILE_AVATAR',
      filename: 'pic.png',
      mimeType: 'image/png',
      sizeBytes: 10_000,
    });

    await expect(storage.verifyAndRegisterUpload({ user, intentId: auth.intentId })).rejects.toThrow(
      /Simulated PostgreSQL/,
    );
    expect(destroyMock).toHaveBeenCalledTimes(1);
  });

  it('10. Asset deletion retries transient Cloudinary errors and marks asset DELETED', async () => {
    const { prisma, assets } = makeMockPrisma();
    let calls = 0;
    const destroyMock = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error('Transient network timeout');
    });
    const provider = makeMockProvider({ destroy: destroyMock });
    const storage = new CloudinaryStorageService(prisma, { provider });
    const user = makeUser();

    const auth = await storage.authorizeUpload({
      user,
      category: 'PROFILE_AVATAR',
      filename: 'pic.png',
      mimeType: 'image/png',
      sizeBytes: 10_000,
    });
    const reg = await storage.verifyAndRegisterUpload({ user, intentId: auth.intentId });

    await storage.deleteAsset(user, reg.asset.id);
    expect(destroyMock).toHaveBeenCalledTimes(2);
    expect(assets.get(reg.asset.id)?.status).toBe('DELETED');
  });
});
