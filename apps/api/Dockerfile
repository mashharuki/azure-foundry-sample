FROM oven/bun:1.3.13
WORKDIR /service
COPY package.json bun.lock ./
COPY packages/api-specs/package.json packages/api-specs/
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN bun install --production --frozen-lockfile --filter @foundry/api
COPY packages/api-specs/*.ts packages/api-specs/
COPY packages/shared/index.ts packages/shared/
COPY apps/api/src apps/api/src
ENV HOST=0.0.0.0 PORT=3000 CHAT_MODE=azure
USER bun
EXPOSE 3000
CMD ["bun", "apps/api/src/server.ts"]
