import { getEnv } from './config/index.js';
import { prisma } from './lib/prisma.js';
import { buildApp } from './app.js';

async function main() {
  const env = getEnv();
  const app = await buildApp({ prisma, env });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down CloudHub server...');
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: env.API_PORT, host: env.API_HOST });
  app.log.info(`CloudHub API listening on http://${env.API_HOST}:${env.API_PORT}`);
}

main().catch((err) => {
  console.error('Failed to start CloudHub API server:', err);
  process.exit(1);
});
