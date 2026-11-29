FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

# Install from the committed lockfile while keeping the npm workspace manifests intact.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN npm ci

COPY . .
RUN npm run db:generate && npm run build

EXPOSE 3000
CMD ["npm", "--workspace", "apps/api", "run", "start"]
