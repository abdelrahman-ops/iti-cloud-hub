FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY client/package.json client/
COPY packages/shared/package.json packages/shared/
COPY packages/validation/package.json packages/validation/
RUN pnpm install --frozen-lockfile || pnpm install

FROM deps AS builder
COPY tsconfig.base.json ./
COPY packages ./packages
COPY client ./client
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
RUN pnpm --filter @cloudhub/shared build && pnpm --filter @cloudhub/validation build && pnpm --filter @cloudhub/client build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/client ./client
USER node
EXPOSE 3001
CMD ["pnpm", "--filter", "@cloudhub/client", "start"]
