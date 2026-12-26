import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { storageAuthorizeSchema, storageRegisterSchema } from '@cloudhub/validation';
import { getCloudinaryStatus, type AppEnv } from '../config/index.js';
import { requireAuth } from '../lib/auth.js';
import { CloudinaryStorageService, StorageError } from '../lib/cloudinaryStorage.js';

export async function registerStorageRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  env: AppEnv,
) {
  const storage = new CloudinaryStorageService(prisma);

  app.get('/storage/status', async () => {
    const status = getCloudinaryStatus(env);
    return {
      ok: true,
      data: {
        configured: status.configured,
        cloudName: status.cloudName,
        reason: status.reason,
      },
    };
  });

  app.post('/storage/authorize', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = storageAuthorizeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid upload authorization request.',
        },
      });
    }

    try {
      const auth = await storage.authorizeUpload({
        user: request.user!,
        category: parsed.data.category,
        filename: parsed.data.filename,
        mimeType: parsed.data.mimeType,
        sizeBytes: parsed.data.sizeBytes,
        targetId: parsed.data.targetId ?? null,
      });
      return { ok: true, data: auth };
    } catch (err) {
      if (err instanceof StorageError) {
        return reply.status(err.statusCode).send({
          ok: false,
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });

  app.post('/storage/register', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = storageRegisterSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid upload registration payload.' },
      });
    }

    try {
      const registered = await storage.verifyAndRegisterUpload({
        user: request.user!,
        intentId: parsed.data.intentId,
        title: parsed.data.title ?? null,
      });
      return reply.status(201).send({ ok: true, data: registered });
    } catch (err) {
      if (err instanceof StorageError) {
        return reply.status(err.statusCode).send({
          ok: false,
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });

  app.get('/storage/assets/:id/access', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const { url, asset } = await storage.getAuthorizedDeliveryUrl(request.user, id);
      return {
        ok: true,
        data: {
          url,
          asset: {
            id: asset.id,
            originalFilename: asset.originalFilename,
            mimeType: asset.mimeType,
            format: asset.format,
            sizeBytes: asset.sizeBytes,
            deliveryType: asset.deliveryType,
          },
        },
      };
    } catch (err) {
      if (err instanceof StorageError) {
        return reply.status(err.statusCode).send({
          ok: false,
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });

  app.get('/storage/assets', async (request) => {
    const query = request.query as { projectId?: string; category?: string; courseSlug?: string };
    const assets = await prisma.storageAsset.findMany({
      where: {
        status: 'VERIFIED',
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.category ? { category: query.category as never } : {}),
        ...(query.courseSlug ? { courseSlug: query.courseSlug } : {}),
      },
      include: {
        uploader: { select: { id: true, nickname: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const visible: typeof assets = [];
    for (const asset of assets) {
      if (await storage.canUserAccessAsset(request.user, asset)) {
        visible.push(asset);
      }
    }

    return {
      ok: true,
      data: {
        assets: visible.map((a) => ({
          id: a.id,
          category: a.category,
          deliveryType: a.deliveryType,
          resourceType: a.resourceType,
          originalFilename: a.originalFilename,
          mimeType: a.mimeType,
          format: a.format,
          sizeBytes: a.sizeBytes,
          width: a.width,
          height: a.height,
          // Never return raw URLs for AUTHENTICATED assets; clients fetch short-lived URLs via /access
          secureUrl: a.deliveryType === 'PUBLIC' ? a.secureUrl : null,
          courseSlug: a.courseSlug,
          projectId: a.projectId,
          taskId: a.taskId,
          uploader: a.uploader,
          createdAt: a.createdAt.toISOString(),
        })),
      },
    };
  });

  app.delete('/storage/assets/:id', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    try {
      await storage.deleteAsset(request.user!, id);
      return { ok: true, data: { deleted: true } };
    } catch (err) {
      if (err instanceof StorageError) {
        return reply.status(err.statusCode).send({
          ok: false,
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });
}
