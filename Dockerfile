# syntax=docker/dockerfile:1

# 1. Build React/Vite frontend
FROM node:22-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2. Production runtime (Node 22+)
FROM node:22-slim AS runtime
WORKDIR /app/backend
ENV NODE_ENV=production

COPY backend/package*.json ./
RUN npm ci --omit=dev

COPY backend/assets ./assets
COPY backend/src ./src
COPY backend/scripts ./scripts
COPY --from=frontend-build /app/frontend/dist /app/frontend/dist

ENV PORT=4000
EXPOSE 4000

CMD ["node", "src/server.js"]
