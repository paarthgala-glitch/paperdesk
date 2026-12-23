FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:backend

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/.server ./.server
COPY scripts/backend-server.mjs ./scripts/backend-server.mjs
EXPOSE 8080
CMD ["node", "scripts/backend-server.mjs"]
