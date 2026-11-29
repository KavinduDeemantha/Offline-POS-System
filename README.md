# Darimac Offline-First POS

Darimac is a clothing-store point of sale designed to keep cash checkout available during internet outages. A completed local cash sale, its receipt snapshots, local inventory movement and synchronization event are committed together in IndexedDB. When a connection returns, the API applies the event transactionally and safely accepts retries.

## What is included

- React/TypeScript PWA with a fast local SKU, barcode and name catalog search.
- Cash checkout using integer cents, percentage/fixed line discounts, configurable tax, tender and change.
- Persistent offline receipts and a retryable local outbox; printed receipt layouts support 58 mm and 80 mm paper.
- PostgreSQL/Prisma catalog, terminal-scoped sales, append-only inventory movements, stock projections, negative-stock alerts, return audit records, sync events and cursors.
- Argon2id password and terminal-secret hashes, short-lived JWTs, role checks, per-request active-user/terminal validation, DTO validation, rate limits, CORS and Swagger.
- Product and category management with cursor paging, product/variant create/edit/archive/restore, unique SKU/barcode checks, stock adjustments, sales/receipt lookup, returns, users, terminal setup, sync monitoring and a data-backed dashboard.
- Seeded two-terminal scenario and Playwright test for simultaneous last-unit offline sales, reload, sync retry, payload tampering and a sellable return.

The database also contains promotion and loyalty foundation tables. BOGO calculation and loyalty operations are not active checkout features.

## Architecture

```text
React PWA ── Dexie / IndexedDB (catalog, sales, inventory, returns, outbox)
    │ online sync over REST
NestJS modular monolith ── Prisma ── PostgreSQL
                                   └── durable sale, return, movement, alert, acknowledgement
```

Each terminal has a separate IndexedDB database. Cloud stock uses an append-only movement ledger and a balance projection. When two disconnected terminals sell the final unit, both paid sales are retained; the cloud projection may become negative and creates an alert for reconciliation. Offline operation prioritizes preserving checkout over globally reserving stock.

## Requirements

- Node.js 22 and npm 10 (the committed `package-lock.json` is the package-manager source of truth).
- Docker Desktop with Compose, or a PostgreSQL 16+ database.
- Windows PowerShell examples below; npm commands also work in macOS/Linux shells.

## Local setup (PowerShell)

From the repository root:

```powershell
Copy-Item .env.example .env
Copy-Item .env.example apps/api/.env
# Edit both files if you change the database URL or demo credentials.
npm.cmd ci
docker compose up -d postgres
npm.cmd run db:generate
npm.cmd run db:deploy
npm.cmd run db:seed
npm.cmd run dev
```

The example database URL and Compose service agree: `postgresql://darimac:darimac_dev_only@localhost:5433/darimac?schema=public`. Port 5433 avoids colliding with a PostgreSQL server already installed on Windows. If using an external database, set the same `DATABASE_URL` in both `.env` files and ensure the database is reachable before migrations. Keep the `.env` files local; they are ignored by Git.

Open <http://localhost:5173>. API health is at <http://localhost:3000/api/health>; interactive API docs are at <http://localhost:3000/api/docs>.

`db:deploy` applies committed migrations and is suitable for a fresh database. For schema development, `npm.cmd run db:migrate` runs Prisma's development migration workflow. `db:seed` is repeatable and creates the development sample store, two terminals and three tee variants.

### Development login

The seed defaults are for local development only:

| Field | Value |
|---|---|
| Email | `admin@darimac.local` |
| Password | `ChangeMe123!` |
| Terminal | `T01` or `T02` |
| Terminal setup secret | `Terminal123!` |

Override `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` and `DEMO_TERMINAL_SECRET` before seeding a shared environment. Do not deploy the sample credentials.

## Commands

```powershell
npm.cmd run dev                   # API and web dev servers
npm.cmd run build                 # production builds for all workspaces
npm.cmd run typecheck
npm.cmd test                      # shared/API/web unit tests
npm.cmd run test:integration      # PostgreSQL integration tests
npm.cmd run e2e                   # Playwright end-to-end flow
npm.cmd run db:generate
npm.cmd run db:deploy
npm.cmd run db:seed
```

The integration and browser tests load `apps/api/.env`; set `DATABASE_URL` there and apply migrations/seed first. Playwright installs/uses Chromium; if it is missing, run `npx playwright install chromium` (Linux CI uses `--with-deps`). Test output is under `apps/web/test-results/` and is ignored by Git.

## Offline and two-terminal walkthrough

1. Start both servers and sign into `T01` online. Wait for catalog download to finish. Repeat in a separate browser profile for `T02`.
2. Once the app shell and catalog have loaded, use browser DevTools Network to set each profile offline. Search `TEE-NVY-M` or scan barcode `200000000002`, complete a cash sale and verify that a receipt appears only after the local transaction succeeds.
3. Refresh while still offline. Open the same terminal's receipt and sync-status screens. The sale and pending event should remain in that profile's IndexedDB.
4. Reconnect both profiles. Sync status should show server acknowledgement. If both sold the final unit, inventory can be `-1`; the discrepancy is visible as an alert.
5. The automated version of this scenario is `npm.cmd run e2e`; it creates two independent Playwright browser contexts and database-backed terminal sessions.

To print, open a receipt and use **Print receipt**. The print stylesheet selects 58 mm or 80 mm from Settings. A browser/device print preview is still required to confirm a particular thermal printer's driver and paper configuration.

## Deployment

Deployment files are provided, but this workspace has **not** been deployed to external services. The repository is prepared for a **$0 demo/staging deployment** using Cloudflare Pages Free, Render Free, and Neon Free. Render explicitly says its free services are not for production use: the API sleeps after 15 minutes without traffic and can take about a minute to wake. Do not use this free setup for real store sales or customer data. For store operations, use an always-on paid API plan and confirm database backup and recovery first. See [Render free service limits](https://render.com/docs/free).

### Free demo deployment (PowerShell)

1. Create a private GitHub repository. This workspace currently has no Git repository, so initialize and push the project from PowerShell:

   ```powershell
   git init -b main
   git add .
   git commit -m "Prepare Darimac POS for deployment"
   git remote add origin https://github.com/<your-account>/<your-repository>.git
   git push -u origin main
   ```

   `.env` files are ignored by Git; do not force-add them.

2. Create a Neon Free PostgreSQL project, preferably in the same region as Render (Singapore). Copy its pooled connection string for the API and its direct connection string for Prisma migrations. Neon documents why these are separate [here](https://neon.com/docs/guides/prisma#why-two-connection-strings).

3. Before deploying the API, run migrations and seed a fresh Neon database from the repository root. Use the direct connection string as `DATABASE_URL`, and set unique production-only `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD`, and `DEMO_TERMINAL_SECRET` values before seeding. The defaults in the seed script are public development credentials and must not be used on a shared deployment. Then run:

   ```powershell
   npm.cmd run db:generate
   npm.cmd run db:deploy
   npm.cmd run db:seed
   ```

   Clear those temporary environment variables when finished. Never paste database URLs or passwords into chat, commits, or screenshots.

4. In Render, create a **Blueprint** from the GitHub repository. The root `render.yaml` selects the Free plan and Singapore. Set `DATABASE_URL` to Neon's pooled string and set `WEB_ORIGIN` to the exact future Pages origin, for example `https://<project>.pages.dev`. Render Free does not support pre-deploy commands, so migrations are run manually in step 3 and after future schema changes. Keep Render's generated `JWT_SECRET` private.

5. In Cloudflare Pages, connect the same GitHub repository and set:

   - Root directory: repository root
   - Build command: `npm ci && npm run build --workspace @darimac/shared && npm run build --workspace @darimac/web`
   - Build output directory: `apps/web/dist`
   - Build variables: `NODE_VERSION=22` and `VITE_API_URL=https://<your-api-host>.onrender.com/api`

   Pages is static hosting; the Nest API remains on Render. See [Pages monorepo build settings](https://developers.cloudflare.com/pages/configuration/build-configuration/).

6. After both deploys finish, update Render's `WEB_ORIGIN` to the actual `https://<project>.pages.dev` URL if needed, then redeploy the API. Confirm `https://<your-api-host>.onrender.com/api/health` returns `status: ok` and `database: connected`. Open the Pages URL and sign in with the unique admin and terminal credentials used during seeding. Do not share these credentials publicly.

Free-tier limits and quotas can change. Check [Render Free](https://render.com/docs/free), [Neon pricing](https://neon.com/pricing), [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/), and [R2 pricing](https://developers.cloudflare.com/r2/pricing/) before launch. This free setup has no high-availability or uptime guarantee. The daily encrypted backup workflow is separate; configure its GitHub Actions secrets and a private R2 bucket before storing important data.

## Encrypted backup and restore

The daily GitHub Actions workflow runs `infra/scripts/backup-postgres.sh`: it creates a PostgreSQL custom archive, encrypts it with `age`, uploads to an S3-compatible private bucket, downloads and checks the uploaded bytes, then retains the newest seven daily and four weekly objects. Retention runs only after upload verification. The weekly copy is produced on Sundays (UTC). Configure these repository Actions secrets:

- `BACKUP_DATABASE_URL` — a restricted read-only backup role where supported.
- `AGE_BACKUP_RECIPIENT` — public age recipient; keep its private identity offline and separately protected.
- `BACKUP_BUCKET`, `BACKUP_ENDPOINT`, `BACKUP_ACCESS_KEY_ID`, `BACKUP_SECRET_ACCESS_KEY` — private R2/S3 bucket and scoped credentials.

To restore, install PostgreSQL client tools, `age` and AWS CLI, set those storage variables plus `AGE_BACKUP_IDENTITY` to the protected private-key file and `BACKUP_OBJECT_KEY` to the selected object, then point `DATABASE_URL` at a **new empty restore database**:

```bash
bash infra/scripts/restore-postgres.sh
```

The restore script decrypts and validates the archive before loading it. It does not drop existing tables; use a new empty database. After restore, run the health endpoint, compare sale/inventory totals, and exercise login, receipt lookup and sync in a staging copy. The scripts are implemented, but no cloud bucket is configured and no external restore drill has been performed yet.

## Known limitations

- Cash is the only payment flow. Card is intentionally disabled; there is no processor, authorization or refund integration and no card credentials are stored.
- There is no refresh-token/session revocation table. JWTs expire after eight hours; user and terminal active state is rechecked online on each request. A disconnected terminal cannot immediately know its access has been revoked.
- Product, category and variant management is online-only. Bulk import and supplier/purchase workflows remain future work.
- Promotions and loyalty are schema foundations only; BOGO and points earn/redeem are not implemented. No offline points redemption is allowed.
- This is an MVP modular monolith, with features separated in source directories but currently registered in one Nest application module. It has one seeded store; store IDs scope the data model for extension.
- Dashboard and catalog need a live API for cloud-wide data. Offline checkout and cached receipts continue locally, but cloud administration is not an offline replica.
- Browser storage can be cleared or evicted by the device. The app requests persistent storage, but a regularly connected backup/sync routine and device backup policy are still needed.
- The Cloudflare/Render/Neon/R2 deployment and scheduled backup require accounts, secrets, domain/CORS setup and an external restore drill.
- `npm audit --omit=dev` currently reports five high-severity transitive advisories in Prisma configuration dependencies and `picomatch`; a full audit also flags development tooling. Review dependency upgrades before production.

## Repository map

```text
apps/api/       NestJS REST API, Prisma schema/migrations, seed and Dockerfile
apps/web/       React PWA, screens, IndexedDB workflows, unit and Playwright tests
packages/shared shared contracts and validation
infra/scripts/  encrypted PostgreSQL backup and restore
.github/        CI and scheduled backup workflows
render.yaml     Render API blueprint
ARCHITECTURE.md architecture decisions and implementation notes
```
