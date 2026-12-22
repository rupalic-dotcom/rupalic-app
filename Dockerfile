# syntax=docker/dockerfile:1

# 1. Build React/Vite frontend
FROM node:22-slim AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# 2. Production runtime (Node 22+ required for built-in node:sqlite)
FROM node:22-slim AS runtime
WORKDIR /app/server
ENV NODE_ENV=production

COPY server/package*.json ./
RUN npm ci --omit=dev

COPY server/assets ./assets
COPY server/src ./src
COPY --from=client-build /app/client/dist /app/client/dist

ENV PORT=4000
EXPOSE 4000

CMD ["node", "src/index.js"]
