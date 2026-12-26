import type { FastifyInstance } from 'fastify';
import type { PrismaClient, Prisma } from '@prisma/client';
import { createCommandSchema } from '@cloudhub/validation';
import { requireRole } from '../lib/auth.js';

export async function registerCommandRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/commands', async (request) => {
    const query = request.query as { category?: string; search?: string };
    const where: Prisma.CommandEntryWhereInput = {};
    if (query.category && query.category !== 'ALL') {
      where.category = { equals: query.category, mode: 'insensitive' };
    }
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { command: { contains: s, mode: 'insensitive' } },
        { explanation: { contains: s, mode: 'insensitive' } },
        { category: { contains: s, mode: 'insensitive' } },
      ];
    }

    const commands = await prisma.commandEntry.findMany({
      where,
      orderBy: [{ category: 'asc' }, { title: 'asc' }],
    });
    return { ok: true, data: { commands } };
  });

  app.post('/commands', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const parsed = createCommandSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid command entry.', details: parsed.error.flatten() },
      });
    }

    const command = await prisma.commandEntry.create({
      data: {
        ...parsed.data,
        authorId: request.user!.id,
      },
    });
    return reply.status(201).send({ ok: true, data: { command } });
  });
}
