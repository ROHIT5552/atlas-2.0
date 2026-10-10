FROM node:24-bookworm-slim AS frontend
WORKDIR /build/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8000
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node server/atlas/ ./server/atlas/
COPY --chown=node:node server/platform/ ./server/platform/
COPY --chown=node:node server/db/seedData/ ./server/db/seedData/
COPY --chown=node:node server/reference/ ./server/reference/
COPY --chown=node:node server/server.js ./server/server.js
COPY --from=frontend --chown=node:node /build/client/dist ./client/dist
RUN mkdir -p /app/server/data && chown node:node /app/server/data
USER node
EXPOSE 8000
VOLUME ["/app/server/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8000)+'/api/v2/atlas/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/server.js"]
