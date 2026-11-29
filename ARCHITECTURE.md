# Darimac Offline-First POS
## Architecture, Database Design, Synchronization Strategy & Cost Breakdown

Application - Offline-first clothing retail POS
Initial deployment - 1 store, 2 POS terminals, approximately 4,000 product variants
Frontend - React + TypeScript + Vite
Local persistence - IndexedDB + Dexie.js
Backend - NestJS + Node.js
Cloud database - PostgreSQL
Architecture style - Modular Monolith + Offline-First PWA

---

# 1. Executive Summary

Darimac POS is an offline-first Point of Sale application for a boutique clothing store with unreliable internet connectivity. The system must allow cashiers to search products, scan barcodes, manage carts, complete supported payments, issue receipts and record returns while disconnected from the internet.

The application must continue operating locally during an outage and synchronize completed business operations with the cloud after connectivity returns.

The primary design goals are:

1. **Checkout availability:** a network outage must not prevent an eligible local cash sale.
2. **No lost paid sales:** a sale committed locally must remain recoverable until the cloud acknowledges it.
3. **No duplicate receipts:** retries and browser refreshes must not create duplicate cloud sales.
4. **Auditable inventory:** all stock changes must be traceable through inventory movements.
5. **Honest conflict handling:** disconnected terminals cannot know each other's sales; overselling must be recorded and surfaced rather than silently losing a paid sale.
6. **Low operational complexity:** use a modular monolith rather than introducing microservices for a two-terminal MVP.
7. **Future extensibility:** support additional stores, promotions and loyalty without replacing the core schema.

The initial solution is a React Progressive Web App (PWA) with a separate IndexedDB database on each terminal. A NestJS REST API and PostgreSQL database provide centralized processing and reporting.

# 2. Business Scope and Assumptions

## 2.1 Initial scope

- One clothing store.
- Two independent POS terminals.
- Approximately 4,000 product variants.
- Products with size and color variants.
- Unique SKU and/or barcode per variant.
- Cash checkout while offline.
- Card checkout only when the configured payment provider and terminal can authorize the transaction.
- Local receipt lookup and return recording.
- Automatic synchronization when connectivity returns.
- Printable receipts.

## 2.2 Important assumptions

- Each POS terminal has its own browser profile and local IndexedDB database.
- The catalog and required reference data are downloaded to each terminal before it is expected to work offline.
- A browser application cannot guarantee offline operation before its first successful load and initial data download.
- Browser storage is persistent only subject to browser/device policies. The application will request persistent storage where supported and use managed, dedicated POS devices.
- The initial implementation supports offline cash sales. An offline card payment must not be marked paid unless the payment provider explicitly supports and confirms an offline authorization flow.
- The cloud database is the centralized record for consolidated store data. A terminal's local database is the operational record for that terminal's pending work.
- The initial target is a cost-constrained MVP. Free-tier hosting is not equivalent to a contractual high-availability production service.

# 3. Technology Stack and Rationale

| Layer | Selected technology | Reason |
|---|---|---|
| Frontend | React + TypeScript | Component-based UI, typed domain contracts and maintainability |
| Build tooling | Vite | Fast development and static production build |
| UI state | Zustand | Lightweight transient UI/cart state |
| Local database | IndexedDB | Browser-native persistent structured storage |
| IndexedDB wrapper | Dexie.js | Indexed queries, schema versions and transactions |
| Offline app shell | Service Worker + Workbox | Cache the application shell and static assets |
| Backend | NestJS + Node.js | Modular structure, dependency injection and testability |
| API | REST over HTTPS | Simple, explicit request/response contract |
| Cloud database | PostgreSQL | ACID transactions, relational constraints, indexes and reporting |
| ORM/migrations | Prisma | Typed database access and versioned migrations |
| Backend validation | DTOs + class-validator | Validate untrusted API input |
| Frontend validation | Zod | Validate forms and shared client-side data contracts |
| Unit tests | Vitest / Jest | Domain and service tests |
| API integration tests | Jest + Supertest | Verify HTTP and transaction behavior |
| End-to-end tests | Playwright | Exercise checkout and offline workflows |

## 3.1 Why IndexedDB for local storage?

The POS needs more than a small key/value cache. It must store a searchable catalog, product variants, stock snapshots, completed sales, line items, returns and pending synchronization events.

IndexedDB is appropriate because it:

- Stores structured objects rather than only strings.
- Supports indexes for SKU, barcode and product lookup.
- Supports transactions across multiple object stores.
- Persists data across page refreshes and browser restarts, subject to browser storage policy.
- Runs locally without a network request.
- Is available in modern browsers.

Dexie.js is used to make IndexedDB schema management, indexed queries and transaction handling easier.

The local database is not a replacement for PostgreSQL. It is a per-terminal operational store and synchronization buffer.

### Local storage safeguards

- Request persistent storage using the browser Storage API where supported.
- Monitor storage quota and available space.
- Keep the catalog payload compact; cache only fields required by POS workflows.
- Do not store card PAN, CVV or other prohibited payment credentials.
- Do not store authentication secrets as plaintext in IndexedDB.
- Use a dedicated, managed browser/device profile.
- Provide a visible warning if storage persistence is unavailable or local storage is critically low.
- Do not clear pending outbox events during application upgrades or logout.
- Include local database schema migrations and recovery diagnostics.

## 3.2 Why PostgreSQL for the cloud database?

PostgreSQL is selected because the cloud system needs strong transactional integrity across sales, sale items, payments, inventory movements and synchronization acknowledgements.

Useful capabilities include:

- ACID transactions.
- Foreign-key and unique constraints.
- Row-level locking for concurrent inventory updates.
- Numeric/decimal types for financial values.
- Indexes for SKU, barcode, receipt and store-level queries.
- Reliable relational modeling for returns and promotions.

The backend is the only application component that writes to the cloud database. POS terminals never connect directly to PostgreSQL.

# 4. High-Level Architecture

![High-Level Architecture](image.png)

Each terminal owns an independent local database. Terminals do not synchronize directly with each other. Both send events to the cloud API when connectivity is available.

## 4.1 Architectural style: Modular Monolith

The backend will be one deployable NestJS application divided into business modules:

- AuthenticationModule
- StoresModule
- TerminalsModule
- ProductsModule
- VariantsModule
- InventoryModule
- SalesModule
- PaymentsModule
- ReceiptsModule
- ReturnsModule
- PromotionsModule
- CustomersModule
- LoyaltyModule
- SynchronizationModule

This is preferable to microservices for the initial workload because there are only two terminals and one store. A modular monolith reduces deployment, networking, observability and distributed-transaction complexity while preserving clear module boundaries.

Modules communicate through application services and explicit interfaces. One module should not reach into another module's private repository implementation.

# 5. Offline Checkout and Synchronization Engine

## 5.1 Core rule: local commit first

A normal offline cash sale is committed to IndexedDB before any cloud synchronization attempt.

The checkout operation must not wait for the API. The local sale, its line items, payment record, local stock movement and outbox event must be written in one IndexedDB transaction.

![Flow Chart](image-1.png)

If any local write fails, the entire transaction rolls back. This prevents a sale being saved without its outbox event or stock update.

The receipt is generated from the committed local sale snapshot. A unique sale ID is generated before the transaction and is never regenerated when retrying synchronization.

## 5.2 Transactional Outbox Pattern

The local outbox is a durable queue stored in IndexedDB. It is not an in-memory JavaScript array.

Each business operation that needs cloud synchronization writes an outbox event in the same local transaction as the business operation.

Example event envelope:

```json
{
  "eventId": "7b3f4c6e-1e6f-4a8e-a0e3-7d3c9f9c2d10",
  "eventType": "SALE_COMPLETED",
  "terminalId": "terminal-01",
  "sequenceNumber": 104,
  "aggregateId": "sale-uuid",
  "schemaVersion": 1,
  "occurredAt": "2026-11-29T06:30:00.000Z",
  "payload": {
    "saleId": "sale-uuid",
    "receiptNumber": "STORE01-T01-000104"
  }
}
```

The real payload includes the immutable sale snapshot, line items, payment details and the references required to process the operation. The example is abbreviated.

Recommended local outbox fields:

| Field | Purpose |
|---|---|
| event_id | Globally unique event identifier |
| terminal_id | Originating terminal |
| sequence_number | Monotonic order within a terminal |
| event_type | Sale completed, return recorded, etc. |
| aggregate_id | Related sale or return ID |
| schema_version | Payload compatibility |
| payload | Immutable event data |
| status | PENDING, IN_FLIGHT, SYNCED, or NEEDS_REVIEW |
| attempt_count | Retry tracking |
| next_attempt_at | Retry scheduling |
| created_at | Local event creation timestamp |
| last_error | Diagnostic information |

The outbox status `IN_FLIGHT` is not proof that the server committed the event. If the browser closes while an event is in flight, it must become eligible for retry after a lease/timeout.

## 5.3 Sync process

The synchronization engine:

1. Runs on application startup.
2. Listens for the browser's online event as a connectivity hint.
3. Performs an API health/connectivity check; `navigator.onLine` alone is not proof that the API is reachable.
4. Reads pending events in sequence order for the terminal.
5. Sends a bounded batch to the authenticated API.
6. Waits for a durable server acknowledgement.
7. Marks only acknowledged events as SYNCED.
8. Continues with the next event.
9. Retries transient failures using exponential backoff with jitter.
10. Stops or marks an event for review when the server returns a permanent business validation error.

Background Sync may be used where supported, but it is an enhancement, not a dependency. The application must also synchronize during foreground startup, reconnection and periodic foreground checks.

### Retry policy

- Network timeout, connection reset, HTTP 429 or temporary 5xx: retry.
- Authentication expiry: pause sync, request re-authentication, retain pending events.
- Invalid payload or unsupported schema version: mark for review; do not silently discard.
- Duplicate event: accept the server's original result and mark the local event synchronized.
- Retry delay: exponential backoff with jitter and a maximum delay, for example 1 second, 2 seconds, 4 seconds, 8 seconds, then capped at 5 minutes.

The event remains in the outbox until the backend acknowledges its durable result.

## 5.4 How duplicate receipts are prevented

A browser refresh or lost HTTP response can cause the same event to be sent more than once. Network delivery cannot reliably guarantee exactly-once transmission.

The design therefore uses **at-least-once delivery with idempotent server-side processing**.

The following identifiers are distinct:

- `sale_id`: permanent UUID identifying the business sale.
- `event_id`: permanent UUID identifying the synchronization event.
- `receipt_number`: human-readable receipt identifier.
- `terminal_id`: registered POS terminal identity.

The client must reuse the same IDs for every retry.

### Server-side idempotency

The backend processes each event inside a PostgreSQL transaction:

1. Authenticate the terminal and verify its store assignment.
2. Validate the event envelope and payload.
3. Insert an idempotency record with a unique `(terminal_id, event_id)` constraint.
4. If the unique key already exists, return the previously stored processing result.
5. For a new event, insert the sale, sale items, payment and inventory movements.
6. Update the inventory projection.
7. Save the event result/acknowledgement in the same transaction.
8. Commit.
9. Return the durable acknowledgement.

A concurrent duplicate insert is handled by the unique constraint and transaction logic. The server must not create a second sale.

A second unique constraint on `sales.id` provides another layer of protection. Receipt numbers also have a database uniqueness constraint within their defined scope.

If the database transaction rolls back, neither the sale nor its idempotency result is committed. The client retries the same event. If the transaction commits but the response is lost, the retry returns the existing result.

**Guarantee:** exactly-once business effect for a given event ID, built on at-least-once delivery. This is not a claim that the network delivers a request exactly once.

## 5.5 Chronological synchronization

Each terminal maintains a durable monotonically increasing `sequence_number`. The next sequence is allocated within the same local transaction that creates the outbox event.

The server tracks the last accepted sequence for each terminal and enforces per-terminal ordering. If sequence 105 arrives before 104, the server returns a retryable ordering response rather than applying 105 first.

Two disconnected terminals have no reliable shared clock or communication channel. Therefore, the system can guarantee ordering within each terminal, but cannot infer a perfect global chronological order across terminals. The server also records `received_at` for audit and reporting.

# 6. Inventory Conflict Resolution

## 6.1 Required scenario

Cloud inventory initially shows one unit of:

`Medium / Black Linen Shirt`

Two independent POS terminals disconnect from the internet. Each terminal has a local stock snapshot showing one unit. Both sell one unit and collect payment while offline.

Each terminal records its own completed sale and a `SALE_COMPLETED` event.

When both reconnect, both sales must be preserved. Rejecting the second paid receipt because the cloud stock is now zero would lose a legitimate customer transaction.

## 6.2 Chosen policy: preserve sales, expose overselling

The cloud accepts both valid sale events and records both inventory movements.

| Operation | Cloud stock |
|---|---:|
| Initial stock | 1 |
| POS 01 sale of 1 | 0 |
| POS 02 sale of 1 | -1 |

The stock projection is allowed to become negative. A negative balance is an explicit discrepancy signal, not a reason to delete or reject an already completed offline sale.

The backend transaction for each accepted sale:

1. Inserts the sale and line items.
2. Inserts the immutable inventory movement (`SALE`, quantity delta `-1`).
3. Updates the store/variant stock projection.
4. Creates a low-stock/oversold alert when the resulting balance is below zero.
5. Stores the idempotency result.
6. Commits all records atomically.

The system must not silently clamp the balance to zero because that would hide the discrepancy.

## 6.3 Inventory ledger and projection

`inventory_movements` is the audit ledger. Each movement records why stock changed.

Examples:

| Movement type | Quantity delta |
|---|---:|
| Supplier receipt | +10 |
| Sale | -1 |
| Customer return accepted into sellable stock | +1 |
| Stock adjustment | -2 |
| Transfer in | +5 |
| Transfer out | -5 |

`store_inventory` is a current-balance projection maintained transactionally with ledger inserts. The ledger is the historical explanation for the balance.

A stock adjustment requires an authorized reason and actor. It must create a movement rather than overwriting history.

## 6.4 Operational mitigation

- Show an oversold/negative-stock alert on the admin dashboard.
- Prioritize replenishment or a physical stock count.
- Preserve the original receipt and payment details.
- Do not automatically cancel a paid sale.
- For future deployments, optionally allocate terminal-specific stock quotas or require online stock authorization for scarce items.

A key distributed-systems limitation must be acknowledged: two isolated terminals cannot guarantee that they will never sell the same final unit unless the business sacrifices offline availability for that stock (for example, pre-allocating stock quotas). This design prioritizes offline checkout availability and records the resulting discrepancy.

# 7. Apparel and POS Database Schema

## 7.1 Data modeling principles

- Parent products are separate from sellable variants.
- Each sellable size/color combination is a product variant.
- SKU and barcode identify a variant, not a parent product.
- Inventory belongs to a store and variant.
- Sales and returns preserve historical price and tax snapshots.
- Financial values use PostgreSQL `NUMERIC`, not floating-point types.
- Cloud records use UUID primary keys.
- Timestamps are stored in UTC (`TIMESTAMPTZ`).
- Store and terminal ownership are explicit.
- Critical relationships are enforced with foreign keys and unique constraints.

## 7.2 Entity relationship diagram

```mermaid
erDiagram
    STORES ||--o{ TERMINALS : has
    STORES ||--o{ STORE_INVENTORY : holds
    PRODUCTS ||--o{ PRODUCT_VARIANTS : has
    CATEGORIES ||--o{ PRODUCTS : categorizes
    PRODUCT_VARIANTS ||--o{ STORE_INVENTORY : stocked_as
    PRODUCT_VARIANTS ||--o{ INVENTORY_MOVEMENTS : moves
    STORES ||--o{ SALES : records
    TERMINALS ||--o{ SALES : creates
    SALES ||--|{ SALE_ITEMS : contains
    PRODUCT_VARIANTS ||--o{ SALE_ITEMS : sold_as
    SALES ||--o{ PAYMENTS : paid_by
    SALES ||--o{ RETURNS : may_have
    RETURNS ||--|{ RETURN_ITEMS : contains
    SALE_ITEMS ||--o{ RETURN_ITEMS : returned_from
    STORES ||--o{ RETURNS : receives
    TERMINALS ||--o{ SYNC_EVENTS : submits
```

## 7.3 Core tables

### `stores`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| code | VARCHAR(30) | Unique store code |
| name | VARCHAR(150) | Store name |
| address | TEXT | Nullable |
| status | VARCHAR(20) | ACTIVE / INACTIVE |
| created_at | TIMESTAMPTZ | Creation time |
| updated_at | TIMESTAMPTZ | Last update |

### `terminals`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| store_id | UUID | FK to stores |
| terminal_code | VARCHAR(30) | Unique within store |
| name | VARCHAR(100) | Display name |
| status | VARCHAR(20) | ACTIVE / REVOKED |
| last_seen_at | TIMESTAMPTZ | Nullable |
| created_at | TIMESTAMPTZ | Registration time |

Unique constraint: `(store_id, terminal_code)`.

### `categories`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| name | VARCHAR(100) | Category name |
| parent_id | UUID | Nullable self-reference |
| created_at | TIMESTAMPTZ | Creation time |

### `products`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| category_id | UUID | FK to categories |
| name | VARCHAR(200) | Parent product name |
| description | TEXT | Nullable |
| brand | VARCHAR(100) | Nullable |
| status | VARCHAR(20) | ACTIVE / ARCHIVED |
| created_at | TIMESTAMPTZ | Creation time |
| updated_at | TIMESTAMPTZ | Last update |

Example: `Nike Shirt`.

### `product_variants`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| product_id | UUID | FK to products |
| sku | VARCHAR(80) | Unique SKU |
| barcode | VARCHAR(100) | Nullable, unique when present |
| size | VARCHAR(30) | E.g. Medium |
| color | VARCHAR(50) | E.g. Black |
| retail_price | NUMERIC(12,2) | Current selling price |
| cost_price | NUMERIC(12,2) | Optional |
| status | VARCHAR(20) | ACTIVE / ARCHIVED |
| created_at | TIMESTAMPTZ | Creation time |
| updated_at | TIMESTAMPTZ | Last update |

Example variants:

- Nike Shirt / Medium / Black
- Nike Shirt / Large / Black
- Nike Shirt / Medium / White

Use a unique SKU constraint and a partial unique barcode constraint for non-null barcodes. If a barcode is allowed to identify more than one package or unit type, model that explicitly rather than weakening uniqueness accidentally.

### `store_inventory`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| store_id | UUID | FK to stores |
| variant_id | UUID | FK to product_variants |
| quantity_on_hand | INTEGER | Current projection; may be negative |
| updated_at | TIMESTAMPTZ | Last update |

Unique constraint: `(store_id, variant_id)`.

### `inventory_movements`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| store_id | UUID | FK to stores |
| variant_id | UUID | FK to product_variants |
| movement_type | VARCHAR(30) | SALE, RETURN, PURCHASE, ADJUSTMENT, TRANSFER |
| quantity_delta | INTEGER | Signed quantity |
| reference_type | VARCHAR(30) | SALE, RETURN, PURCHASE, etc. |
| reference_id | UUID | Related business record |
| terminal_id | UUID | Nullable originating terminal |
| occurred_at | TIMESTAMPTZ | Device event time |
| recorded_at | TIMESTAMPTZ | Server time |
| reason | TEXT | Optional explanation |

Inventory movements should be append-only. Corrections are represented by compensating movements, not by editing historical movement rows.

### `sales`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key; stable sale UUID |
| store_id | UUID | FK to stores |
| terminal_id | UUID | FK to terminals |
| receipt_number | VARCHAR(80) | Unique within defined store scope |
| terminal_sequence | BIGINT | Per-terminal sequence |
| status | VARCHAR(20) | COMPLETED, VOIDED, etc. |
| subtotal | NUMERIC(12,2) | Before discounts/tax |
| discount_total | NUMERIC(12,2) | Total discount |
| tax_total | NUMERIC(12,2) | Total tax |
| grand_total | NUMERIC(12,2) | Amount due |
| currency_code | CHAR(3) | ISO currency code |
| cashier_id | UUID | User who completed sale |
| occurred_at | TIMESTAMPTZ | Terminal time |
| created_at | TIMESTAMPTZ | Server creation time |

Unique constraints:
- `id`
- `(store_id, receipt_number)`
- `(terminal_id, terminal_sequence)`

Receipt numbers can be generated from a terminal-scoped sequence, for example `STORE01-T01-000104`. The sale UUID remains the canonical machine identifier.

### `sale_items`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| sale_id | UUID | FK to sales |
| variant_id | UUID | FK to product_variants |
| sku_snapshot | VARCHAR(80) | SKU at sale time |
| product_name_snapshot | VARCHAR(200) | Name at sale time |
| variant_description_snapshot | VARCHAR(150) | Size/color at sale time |
| quantity | INTEGER | Positive sold quantity |
| unit_price | NUMERIC(12,2) | Price at sale time |
| discount_amount | NUMERIC(12,2) | Applied discount |
| tax_rate | NUMERIC(7,4) | Applied tax rate |
| tax_amount | NUMERIC(12,2) | Applied tax |
| line_total | NUMERIC(12,2) | Final line total |

The snapshot columns ensure that a later catalog rename or price change does not rewrite an old receipt.

### `payments`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| sale_id | UUID | FK to sales |
| method | VARCHAR(20) | CASH / CARD |
| amount | NUMERIC(12,2) | Amount tendered/charged |
| change_amount | NUMERIC(12,2) | Cash change, default zero |
| status | VARCHAR(20) | RECORDED / AUTHORIZED / FAILED / REFUNDED |
| provider_reference | VARCHAR(150) | Nullable |
| created_at | TIMESTAMPTZ | Creation time |

A cash payment recorded offline is a local business record. Card authorization must be confirmed by the configured payment provider before being represented as an authorized card payment.

### `returns`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| original_sale_id | UUID | FK to sales |
| store_id | UUID | FK to stores |
| terminal_id | UUID | FK to terminals |
| return_number | VARCHAR(80) | Unique within store |
| status | VARCHAR(20) | RECORDED, APPROVED, REJECTED |
| refund_total | NUMERIC(12,2) | Refund amount |
| reason | TEXT | Return reason |
| occurred_at | TIMESTAMPTZ | Terminal time |
| created_at | TIMESTAMPTZ | Server time |

### `return_items`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| return_id | UUID | FK to returns |
| sale_item_id | UUID | FK to sale_items |
| quantity | INTEGER | Positive returned quantity |
| refund_amount | NUMERIC(12,2) | Refund for this line |
| restock_condition | VARCHAR(20) | SELLABLE / DAMAGED / DISPOSED |

A returned item is not automatically added to sellable stock. Only an item classified as sellable creates a positive inventory movement.

The backend must enforce that the total accepted returned quantity for a sale item cannot exceed the original sold quantity. This check must be concurrency-safe, using a transaction and appropriate row locking or an equivalent atomic constraint strategy.

### `sync_events`

| Column | Type | Notes |
|---|---|---|
| id | UUID | Primary key |
| terminal_id | UUID | FK to terminals |
| event_id | UUID | Client-generated event UUID |
| sequence_number | BIGINT | Terminal event sequence |
| event_type | VARCHAR(40) | SALE_COMPLETED, RETURN_RECORDED |
| payload_hash | VARCHAR(128) | Detect event ID reuse with changed payload |
| status | VARCHAR(20) | PROCESSED / NEEDS_REVIEW |
| result | JSONB | Durable processing result |
| received_at | TIMESTAMPTZ | Server receipt time |
| processed_at | TIMESTAMPTZ | Processing time |

Unique constraint: `(terminal_id, event_id)`.

A repeated event ID with a different payload hash is a protocol/security error. It must not be treated as an ordinary retry.

### `sync_cursors`

| Column | Type | Notes |
|---|---|---|
| terminal_id | UUID | Primary key and FK |
| last_sequence_number | BIGINT | Last successfully processed event |
| updated_at | TIMESTAMPTZ | Last update |

The cursor is updated in the same transaction as the event's business effects.

## 7.4 Important database indexes and constraints

At minimum:

- Unique index on `product_variants.sku`.
- Partial unique index on `product_variants.barcode` where barcode is not null.
- Unique index on `(store_id, variant_id)` in `store_inventory`.
- Unique index on `(store_id, receipt_number)` in `sales`.
- Unique index on `(terminal_id, terminal_sequence)` in `sales`.
- Unique index on `(terminal_id, event_id)` in `sync_events`.
- Index on `sales(store_id, occurred_at)`.
- Index on `sale_items(sale_id)`.
- Index on `returns(original_sale_id)`.
- Index on `inventory_movements(store_id, variant_id, recorded_at)`.
- Index on `product_variants(product_id)`.
- Indexes on SKU and barcode lookup paths.

Use foreign keys and check constraints for positive sale quantities, valid amounts and supported status values. Do not use floating-point data types for money.

# 8. Returns, Voids and Refunds

A return is a new business transaction referencing the original sale. It does not delete or rewrite the original receipt.

Offline return flow:

1. Cashier looks up a locally available receipt.
2. The application checks the original sale and quantities already returned locally.
3. The cashier selects items and quantities.
4. The cashier records the return reason and item condition.
5. A local IndexedDB transaction saves the return, return items, any local restock movement and a `RETURN_RECORDED` outbox event.
6. The receipt/return confirmation is displayed.
7. The event synchronizes when connectivity returns.

The cloud revalidates return quantities against all previously accepted returns. Two disconnected terminals might attempt to return the same sold unit. The server must not over-refund: it accepts valid quantities and marks an excess/conflicting return for review. The original return request and audit trail remain visible.

Cash refunds can be recorded offline when cash is actually handed back. A card refund is not complete merely because the POS recorded a request; it must be confirmed by the payment provider.

A void is only permitted under the store's business policy. A completed paid sale should generally be reversed through a traceable void/refund workflow rather than deleted.

# 9. Security and Data Integrity

- All cloud communication uses HTTPS.
- Users authenticate and are assigned roles.
- Each terminal is registered to a store and has a revocable identity.
- Every sync request is authenticated and authorized for that terminal/store.
- The server validates variant IDs, sale structure, quantities, monetary arithmetic and allowed operations.
- Client-supplied totals and discounts are not blindly trusted.
- Sensitive operations are audited with user, terminal, store and timestamps.
- Secrets are stored in hosting-provider secret settings, not in source control.
- Payment card data is handled by a compliant payment provider; the POS should not store PAN or CVV.
- Database credentials use least privilege.
- Production backups are encrypted and access-controlled.
- A terminal can be revoked if lost or compromised.

Offline authorization is a deliberate risk boundary. A previously authenticated terminal can be allowed to perform approved offline operations under a documented policy. If credentials expire or a terminal is revoked while disconnected, the device cannot learn that fact until it reconnects. The business must define the acceptable offline session duration and cashier permissions.

# 10. Business Empathy: Checkout Under 10 Seconds

The cashier may have a long queue while Wi-Fi is unavailable. The checkout path must avoid network dependencies and unnecessary navigation.

## Decision 1: Indexed local barcode lookup and immediate cart insertion

- Preload the active catalog and variants into IndexedDB.
- Index SKU and barcode fields.
- On scanner input, perform a local indexed lookup.
- Add the matching variant to the cart immediately.
- Focus the scanner input after each scan.
- Provide clear feedback for unknown or inactive barcodes.
- Avoid a server round trip for each scanned item.

For the expected catalog of approximately 4,000 variants, local indexed lookup is a practical way to keep search responsive.

## Decision 2: One-screen checkout with atomic local commit

- Keep cart, discount, tax and payment summary visible together.
- Use clear quantity controls and prevent accidental repeated submissions.
- Calculate cash change immediately.
- Require a deliberate confirmation for destructive actions such as removing a line or voiding a sale.
- Commit the sale, payment, stock movement and outbox event atomically in IndexedDB.
- Display the receipt immediately after the local transaction commits.
- Show an obvious Online/Offline indicator and the number of pending events.

The under-10-second target applies to the normal local interaction for a prepared cart and cash payment. It is a measurable UX target, not a guarantee for every hardware, printer or payment-provider condition.

# 11. Future-Proofing and Scalability

## 11.1 Second store location

The schema already separates the shared catalog from store-specific stock.

- `products` and `product_variants` are shared catalog entities.
- `stores` represents each physical location.
- `store_inventory` stores quantity per store and variant.
- `sales`, `returns` and `inventory_movements` include `store_id`.
- `terminals` belong to a store.

Adding a second store means creating a new store record, registering its terminals and initializing its inventory. The same catalog can be distributed to both locations while each store maintains its own stock.

Inventory transfers between stores can be modeled as linked transfer-out and transfer-in movements, with a transfer record tracking the operation.

## 11.2 BOGO promotions

Promotions will be a separate domain module rather than hard-coded into checkout components.

Suggested tables:

### `promotions`

- id
- name
- promotion_type
- starts_at
- ends_at
- status
- priority
- stackable

### `promotion_rules`

- id
- promotion_id
- buy_quantity
- reward_quantity
- reward_type
- reward_value
- minimum_spend
- qualifying conditions

### `promotion_products`

- promotion_id
- variant_id or product/category reference
- qualification role

A BOGO promotion can be represented as a rule such as: buy one qualifying item and receive one eligible item free.

The promotion engine evaluates eligible cart lines and returns explicit discount allocations. The applied promotion ID, rule version and discount amount are stored in the sale snapshot so historical receipts remain explainable even after a promotion changes.

The same deterministic promotion rules must be available offline. The terminal downloads active promotion definitions and validity periods during catalog synchronization. The backend validates the submitted promotion result and policy when the sale synchronizes.

## 11.3 Customer loyalty program

Suggested tables:

- `customers`
- `loyalty_accounts`
- `loyalty_transactions`

Loyalty transactions are immutable point accrual/redemption records linked to sales or returns.

Points earned from an offline sale can be recorded as pending until the sale synchronizes. Offline redemption is more difficult because two disconnected terminals may spend the same balance. To avoid double spending, either restrict redemption to online authorization or allocate a controlled offline points allowance to each terminal. This trade-off must be explicit.

# 12. Deployment Architecture and Monthly Cost Breakdown

## 12.1 Target deployment

| Component | Proposed service | Purpose |
|---|---|---|
| Frontend | Cloudflare Pages | Static React PWA hosting and CDN |
| Backend | Render Starter web service | Always-on NestJS API |
| PostgreSQL | Neon Free | Managed PostgreSQL for constrained MVP |
| Backup storage | Cloudflare R2 | Store encrypted daily database dumps |
| Backup scheduler | GitHub Actions | Run daily backup workflow |
| Domain | Provider subdomain initially | Avoid optional domain cost in MVP |
| Monitoring | Provider health checks and application logs | Basic availability/error visibility |

The POS terminals communicate with the backend over HTTPS. The frontend static assets are delivered through the CDN. PostgreSQL is not exposed to browser clients.

## 12.2 Estimated monthly cost

Indicative USD estimate for a low-volume MVP, using published plan allowances:

| Cost item | Service / allowance | Estimated monthly cost |
|---|---|---:|
| Frontend hosting | Cloudflare Pages Free | $0.00 |
| Backend compute | Render Starter, less than 1 CPU / 512 MB | $7.00 |
| PostgreSQL | Neon Free, within free quotas | $0.00 |
| Backup object storage | Cloudflare R2, within free allowance | $0.00 |
| Backup automation | GitHub Actions for a public repository, within applicable free usage | $0.00 |
| Frontend bandwidth | Cloudflare Pages free static hosting allowance | $0.00 |
| Backup egress | R2 has no egress charge | $0.00 |
| TLS | Included with hosting providers | $0.00 |
| **Estimated total** | **Within stated usage assumptions** | **$7.00/month** |

This estimate excludes taxes, optional paid domain registration, payment-provider fees, email/SMS, paid monitoring, usage over free allowances and any additional database or compute capacity.

### Free-tier assumptions and limits

- As checked for this implementation on 2026-11-29, Neon Free advertises up to 100 projects, 100 CU-hours and 1 GB storage per project; compute scales to zero after inactivity, so the first sync after an idle period may experience a cold start. Check current [Neon plan details](https://neon.com/pricing) before deployment.
- Cloudflare R2 includes 10 GB-month Standard storage, 1 million Class A operations and 10 million Class B operations in its free allowance; actual usage is metered.
- GitHub Actions usage is free for standard runners in public repositories. Private repository usage depends on the GitHub plan and included minutes.
- Render's $7 service is a small compute instance with 512 MB RAM. It is suitable only for a small MVP workload and must be load-tested.
- Provider pricing and free-tier policies can change. Verify the plan limits before production launch.

## 12.3 Automated daily backups

A scheduled GitHub Actions workflow will run daily:

1. Connect to PostgreSQL using a restricted backup credential.
2. Run `pg_dump` in a consistent custom-format export.
3. Encrypt the backup before upload.
4. Upload the encrypted artifact to a private Cloudflare R2 bucket.
5. Verify the upload and record the backup timestamp and checksum.
6. Apply a retention policy of 7 daily and 4 weekly backups after verification.
7. Mark the workflow failed (and retain logs) if the job fails.

Do not place database passwords or R2 credentials in the repository. Store them as GitHub Actions secrets. Restrict the workflow permissions and R2 token to the required bucket operations.

A backup is not proven until it has been restored successfully. Perform a restore test at least monthly and document the result.

The backup workflow should also alert if no successful backup has completed within the expected window. Retention and deletion must be implemented carefully so that the newest known-good backup is not deleted after a failed run.

## 12.4 Reliability and budget trade-off

The architecture keeps checkout available during an internet outage because local sales do not depend on the cloud. This is the most important availability feature for the shop floor.

However, a $7/month configuration does **not** provide high-availability cloud infrastructure, a contractual uptime SLA, redundant application instances or managed point-in-time recovery.

The proposed configuration improves resilience through:

- Local-first checkout.
- Durable local outbox events.
- Retryable idempotent synchronization.
- Independent terminal databases.
- Daily encrypted external backups.
- Restore testing.
- Monitoring of sync failures and backup failures.

For a business-critical production rollout, upgrade the database to a paid plan with managed backups/PITR, increase backend compute, add monitoring and define recovery objectives. The cost may exceed $25/month. It would be misleading to promise enterprise-grade cloud reliability for a strict $25 ceiling.

# 13. Testing and Acceptance Criteria

The architecture is not complete until the following behaviors are demonstrated.

| Scenario | Expected result |
|---|---|
| Load the app, then disable Wi-Fi | Cached PWA shell loads |
| Search by SKU/barcode offline | Product is found locally |
| Complete a cash sale offline | Sale, payment, stock movement and outbox event commit locally |
| Refresh after local commit | Receipt remains available; event remains pending |
| Reconnect to the internet | Pending events synchronize |
| Drop connection after server commit but before response | Retry returns existing result; no duplicate sale |
| Send the same event twice concurrently | One business sale and one inventory effect |
| Reuse an event ID with changed payload | Reject as protocol conflict |
| Send terminal sequence 105 before 104 | 105 is not applied before 104 |
| Two terminals sell the last unit offline | Both paid sales are preserved; cloud stock can become -1 and alert is raised |
| Return an item offline | Return is locally recorded and queued |
| Attempt to return more than sold quantity | Cloud prevents over-refund; conflict is visible |
| Restart browser with pending events | Events remain recoverable and retry |
| Restore a daily backup | Database can be recovered and verified |

Additional tests:

- Tax, percentage discount and fixed discount calculations.
- Cash tender and change calculation.
- Receipt printing layout.
- Catalog update/version handling.
- Local database schema migration.
- Expired authentication and revoked terminal behavior.
- Browser storage quota and persistence failure handling.

# 14. Operational Monitoring

The MVP should expose enough operational information to diagnose failures:

- Last successful synchronization time per terminal.
- Pending outbox count.
- Oldest pending event age.
- Failed/permanent event count.
- Last successful backup time.
- Backup job failure status.
- Negative inventory balance alerts.
- API health and error rate.

The POS UI should show at least:

- Online / Offline / Connecting.
- Number of unsynchronized sales and returns.
- Last successful sync time.
- A clear warning when an event needs administrator review.

Do not show an event as synchronized until the server has durably acknowledged it.

# 15. Architectural Decisions Summary

| Concern | Decision | Reason |
|---|---|---|
| Application architecture | Modular Monolith | Appropriate complexity for one store and two terminals |
| Offline application | React PWA + Service Worker | Reloadable application shell while offline |
| Local persistence | IndexedDB + Dexie | Structured local data and atomic transactions |
| Cloud database | PostgreSQL | ACID transactions and relational integrity |
| Sync queue | Transactional local outbox | No lost event between sale commit and queue insertion |
| Delivery | At-least-once | Safe retries after uncertain network outcomes |
| Duplicate protection | Unique event ID + idempotent transaction | Prevent duplicate business effects |
| Inventory | Append-only movement ledger + balance projection | Auditability and discrepancy tracking |
| Overselling | Preserve paid sale; allow negative projection and alert | Offline availability without losing receipts |
| Multi-store | Store-scoped inventory and transactions | Shared catalog with separate stock |
| Promotions | Separate promotion/rule engine | Add BOGO without rewriting checkout |
| Loyalty | Immutable loyalty transactions | Auditable points and controlled redemption |
| Deployment | Low-cost managed services | Fit MVP budget with documented limitations |

# 16. Conclusion

The proposed architecture prioritizes reliable checkout during network interruptions, durable local records, safe synchronization and traceable inventory changes.

The most important design decision is that a completed offline sale is a committed business operation, not a temporary UI state. It is persisted locally with its synchronization event in one transaction. The cloud processes that event idempotently, so retries cannot create duplicate receipts.

When independent terminals sell the same last item while disconnected, the system preserves both paid sales, records both inventory movements and exposes the resulting negative stock for reconciliation. This is an explicit availability-versus-global-consistency trade-off.

The Modular Monolith, shared product catalog, store-scoped inventory, immutable transaction snapshots and separate promotion/loyalty modules provide a maintainable foundation for the initial store and future expansion.

---

# References

Pricing and platform limits should be rechecked before deployment because provider plans can change.

- Cloudflare Pages: https://pages.cloudflare.com/
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Render pricing: https://render.com/pricing
- Neon pricing: https://neon.com/pricing
- GitHub Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- MDN IndexedDB API: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API
- MDN Service Worker API: https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
- PostgreSQL documentation: https://www.postgresql.org/docs/
- NestJS documentation: https://docs.nestjs.com/
- Dexie.js documentation: https://dexie.org/docs/

# 17. As-built implementation status

The implementation lives in `apps/web`, `apps/api`, and `packages/shared`. The API is a NestJS modular monolith organized by feature folders and registered in the application root module. The database schema includes store-scoped inventory, immutable sale snapshots, returns, durable sync events/cursors, stock alerts, audit rows, and promotion/loyalty foundation tables.

Implemented behavior includes:

- Local cash sales atomically write receipt snapshots, payment, stock movement, terminal sequence and outbox event into the terminal's Dexie database before showing the receipt.
- The PWA caches its app shell and downloads a paginated catalog for offline search. Each terminal has an independent browser database.
- The sync API verifies canonical payload hashes, enforces per-terminal sequence ordering, records a durable result, applies stock and sale/return changes in a database transaction, and acknowledges duplicate retries without repeating effects.
- Cash refunds use original sale snapshots; the server checks cumulative returned quantity in the transaction. Only SELLABLE items create positive stock movements.
- Inventory adjustments and cloud sales/returns use append-only movement rows and transactional stock projections. Negative balance creates a stock alert instead of rejecting an already-paid offline sale.
- Basic users/terminals/catalog/inventory/sales/returns/dashboard/sync/settings screens and API routes are wired to local or cloud data.
- Migrations, development seed, unit/integration/browser tests, CI, Render/Cloudflare deployment configuration and encrypted backup/restore scripts are included.

Acceptance scope still limited or not implemented:

- Card processing, card refunds, payment-provider webhooks, refresh-token/session records, online session revocation while offline, BOGO application, and loyalty earn/redeem endpoints are not implemented.
- Product management supports initial product-plus-variant creation and archiving; complete editing/bulk import and category administration are not yet included.
- Promotion and loyalty are database foundations only. No production-quality sync administration or audit log UI is included.
- External hosting, object-storage secrets, scheduled backup execution and an external restore drill are not configured or claimed as completed.

See `README.md` for fresh setup, test commands, offline/two-terminal walkthrough, deployment requirements and operating limitations. Earlier architecture sections describe the target where marked as future scope; this status section distinguishes those plans from working behavior.
