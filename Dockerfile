# Web-Version mit Sync-Server für den eigenen Server.
FROM node:26-slim AS build
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
ARG GIT_COMMIT=""
RUN GIT_COMMIT=$GIT_COMMIT npm run build:server

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data WEB_ROOT=/app/dist-web NODE_NO_WARNINGS=1
COPY --from=build /app/dist-server ./dist-server
COPY --from=build /app/dist-web ./dist-web
# Claude Code für das optionale KI-Review über das eigene Claude-Abo (REVIEW_VIA_CLAUDE=1, siehe README).
# Ohne diesen Schalter wird es nie aufgerufen.
ARG CLAUDE_CODE=1
RUN if [ "$CLAUDE_CODE" = "1" ]; then npm install -g @anthropic-ai/claude-code && npm cache clean --force; fi
ENV DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 CLAUDE_CODE_SKIP_PROMPT_HISTORY=1
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist-server/index.mjs"]
