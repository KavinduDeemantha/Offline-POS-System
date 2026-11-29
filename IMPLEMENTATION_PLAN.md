# Darimac POS implementation plan

The repository began with only `ARCHITECTURE.md`; no application code, package manager lockfile, database migrations, or automated tests were present. The existing architecture is the source of truth for the modular monolith and offline-first behavior.

## Milestone 1: Project foundation

- Create an npm workspace monorepo with independently runnable `apps/web` and `apps/api`.
- Add TypeScript, lint/typecheck/build/test scripts, Docker Compose, health endpoint, and developer setup documentation.
- Acceptance: both apps have a real entry point; configuration uses safe placeholders; PostgreSQL can be started with Compose.

## Milestone 2: Database

- Model stores, terminals, users/roles, catalog, inventory ledger/projection, immutable sales/payments, returns, synchronization, promotions, customers, and loyalty in Prisma.
- Add indexes, unique SKU/barcode and terminal event/sequence constraints, UTC timestamps, Decimal money, migration and seed workflow.
- Acceptance: Prisma validates and migrations can initialize an empty PostgreSQL database.

## Milestone 3: Backend core

- Add Nest modules, DTO validation, authentication/roles/store and terminal checks, catalog search, inventory, sales/receipt, returns, and sync processing.
- Make sync idempotent with canonical payload hashes, ordered terminal sequences, durable acknowledgement, transactional inventory effects, and negative stock support.
- Acceptance: API health, login, catalog and sync endpoints are documented and build; core business rules have automated tests.

## Milestone 4: Frontend core

- Add React Router, Zustand, responsive navigation, dashboard, catalog/product/variant/inventory/sales/returns/settings/sync screens.
- Acceptance: cashier and manager workflows use typed API/local data and have loading, empty, error, and offline states.

## Milestone 5: Local database and PWA

- Add a versioned Dexie database for catalog, inventory, sales, returns, movements, payments, outbox, and terminal state.
- Add indexed local SKU/barcode/name search, persistent-storage request, service-worker shell caching, and update handling.
- Acceptance: initial cached app shell/catalog can reload offline; pending business records survive reload and upgrades.

## Milestone 6: Checkout and receipts

- Implement integer-minor-unit financial calculations, cart operations, cash tender/change validation, atomic local checkout, immutable receipt snapshots, and thermal print layouts.
- Acceptance: a cash sale commits sale/items/payment/inventory/outbox/sequence atomically and renders a receipt only after commit.

## Milestone 7: Synchronization

- Implement reachability-aware startup/online/manual sync, ordered bounded batches, timeout, retry/backoff/lease, auth-expiry, review states, and idempotent server acknowledgement.
- Acceptance: same event retry has one business effect; a changed payload under an existing event ID is rejected; failed events remain visible.

## Milestone 8: Returns and inventory conflicts

- Implement offline receipt lookup, return quantities based on sale snapshots, reason/condition/cash confirmation, sellable restock, append-only movements, and sync.
- Acceptance: over-return is blocked locally and rechecked on server; disconnected last-unit sales are both retained and can create a negative stock alert.

## Milestone 9: Admin and polish

- Implement data-backed dashboard, product/variant management, low/negative stock alerts, sync monitoring, accessibility and security hardening.
- Acceptance: privileged actions are role-checked; no business dashboard values are hard-coded.

## Milestone 10: Verification and deployment

- Add CI, Playwright smoke coverage, deployment configs, encrypted backup/retention/restore scripts, and complete setup/operations docs.
- Acceptance: builds and requested automated checks pass; deployment/backup claims reflect actual state; external credentials are documented as requirements.

## Implementation status

- Initial inspection: complete. Only the architecture document existed.
- Milestones 1–9: implemented, including PostgreSQL schema/migrations, store-scoped APIs, local atomic checkout and returns, outbox sync, catalog administration, inventory alerts, and the manager screens.
- Milestone 10 local work: implemented and verified. `npm test` passed (3 API unit tests and 7 web tests), `npm run test:integration` passed (4 tests across catalog and sync suites), `npm run lint`, `npm run typecheck`, production build, and the two-terminal Playwright scenario passed.
- Provider activation remains external: Docker Desktop was unavailable in this workspace, and no cloud accounts/secrets were provided. Render/Pages/Neon/R2 configuration and encrypted backup workflows are present, but the application is not deployed and no external restore drill has been completed.
- Known scoped features: card processing, BOGO/loyalty behavior, refresh-token revocation, bulk import, and supplier purchasing are not implemented; see README limitations.
