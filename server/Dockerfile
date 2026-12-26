FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY server/package.json server/
COPY packages/shared/package.json packages/shared/
COPY packages/validation/package.json packages/validation/
RUN pnpm install --frozen-lockfile || pnpm install

FROM deps AS builder
COPY tsconfig.base.json ./
COPY packages ./packages
COPY server ./server
RUN pnpm --filter @cloudhub/server db:generate
RUN pnpm --filter @cloudhub/shared build && pnpm --filter @cloudhub/validation build && pnpm --filter @cloudhub/server build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/server ./server
USER node
EXPOSE 4000
CMD ["node", "server/dist/index.js"]
