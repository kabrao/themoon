# TheMoon app server (API + realtime + the built web app).
# Built on your server by: docker compose up -d --build

# Pinned to a Node minor version (still gets its security fixes). Bump it now and then.
FROM node:24.24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund
COPY shared shared
COPY server server
COPY client client
RUN npm run build \
  && npm prune --omit=dev --no-audit --no-fund \
  && mkdir -p server/node_modules

FROM node:24.24-slim
# ffmpeg: strips location metadata from uploaded videos. tini: clean shutdowns.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg tini ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    UPLOAD_DIR=/data/uploads \
    DOWNLOADS_DIR=/data/downloads
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/package.json ./server/
COPY --from=build /app/server/node_modules ./server/node_modules
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/migrations ./server/migrations
COPY --from=build /app/client/dist ./client/dist
# Only for the version number shown by the API.
COPY desktop/package.json ./desktop/package.json
RUN mkdir -p /data/uploads /data/downloads && chown -R node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["tini", "--"]
CMD ["node", "server/dist/index.js"]
