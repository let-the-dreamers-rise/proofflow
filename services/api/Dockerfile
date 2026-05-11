FROM node:20.10.0-alpine AS builder
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /workspace

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* tsconfig.base.json ./
COPY packages ./packages
COPY services/api ./services/api

RUN pnpm install --frozen-lockfile=false
RUN pnpm --filter @proofflow/api build

FROM node:20.10.0-alpine AS runner
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /workspace .
EXPOSE 8787
CMD ["pnpm", "--filter", "@proofflow/api", "start"]
