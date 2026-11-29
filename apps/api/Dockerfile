FROM node:22-bookworm-slim

WORKDIR /app

# Prisma's engine needs the OpenSSL libraries available in the image.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

# Install from the committed lockfile while keeping the npm workspace manifests intact.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN npm ci --include=dev

COPY . .
RUN npm run db:generate && npm run build

ENV NODE_ENV=production

EXPOSE 3000
CMD ["npm", "--workspace", "apps/api", "run", "start"]
