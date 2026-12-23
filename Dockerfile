# CapCut Web Studio — Production Docker Image
# Includes Node 22, FFmpeg, espeak-ng (local TTS), built Vite frontend, and isolated multi-workspace server.

FROM node:22-bookworm-slim AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable && corepack prepare pnpm@10.32.1 --activate

COPY package.json pnpm-lock.yaml ./
COPY app/package.json app/pnpm-lock.yaml ./app/

RUN pnpm --dir app install --frozen-lockfile --ignore-scripts

COPY app ./app
RUN pnpm --dir app build && pnpm install --prod --frozen-lockfile --ignore-scripts

FROM node:22-bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg espeak-ng ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd -r capcut && useradd -r -g capcut -m capcut

COPY package.json pnpm-lock.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY server ./server
COPY --from=builder /app/app/dist ./app/dist

RUN mkdir -p /app/data/media /app/data/exports /app/data/workspaces /tmp/capcut-data \
  && chown -R capcut:capcut /app /tmp/capcut-data \
  && chmod 1777 /tmp

USER capcut

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4177
ENV DATA_DIR=/app/data
ENV ALLOWED_ORIGIN=*
ENV MAX_UPLOAD_MB=512
ENV MAX_CONCURRENT_EXPORTS=2
ENV MAX_QUEUED_EXPORTS=4
ENV EXPORT_TTL_HOURS=0

EXPOSE 4177

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4177) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/server.mjs"]
