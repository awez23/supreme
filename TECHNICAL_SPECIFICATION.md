# LPG Distribution POS and Supply System

## Current scope amendment

Standalone delivery management, sale refunds and physical returns are excluded from the active scope. Supply checkout remains the customer goods workflow. Implement multi-invoice customer collections and customer running-balance payments next. Retain immutable history and existing audited payment correction. The operations implementation plan is the current delivery sequence.

## 1. Purpose

This document defines an implementation-ready design for a single-shop LPG distribution system with:

- A point-of-sale workflow for LPG, cylinders, water, and shop accessories.
- Product categories and nested subcategories.
- Daily LPG selling rates, with protected pricing for LPG and purified water.
- Negotiable, sale-time pricing for eligible products.
- Inventory tracking and stock movement history.
- Cash-on-delivery (COD) sales and payment recording.
- Permanent supply customers, Supply sale history, collections, and customer statements.
- Stock suppliers, purchase orders, goods receiving, payments, and payable statements.
- An administrator account and one employee account, with employee access restricted by role.

It is designed to start as a single shop and allow additional employees, locations, and delivery staff later without redesigning the core data model.

## 2. Decisions and Assumptions

### 2.1 MERN and Supabase

**Recommended stack:** React + TypeScript (`admin-app`), Node.js + Express + TypeScript (`admin-api`), and Supabase Postgres/Auth/Storage. This preserves the Express/React/Node parts of MERN and intentionally replaces MongoDB with Postgres. PostgreSQL transactions and constraints are a better fit for stock, COD payments, receivables, and accounting-style ledgers that must stay consistent.

### 2.2 Business rules

- POS walk-in sales are paid in full at the counter by default. Payment method is cash unless a future payment method is explicitly enabled.
- Supply deliveries are also COD by default. The system must nevertheless represent unpaid or partially collected delivery invoices because the requested customer ledger needs to show pending amounts. These amounts are receivables, not an implicit promise of credit. The admin can configure whether to block the next delivery when a customer has a balance due; recommended default is to block or require an admin override.
- LPG and water use an effective-dated, locked price. A cashier cannot override these prices at checkout.
- Other products can use their catalogue price or an authorized sale-time price. The system records the catalogue price, actual unit price, user, reason, and timestamp for an override.
- Currency, tax rules, timezone, units, and receipt numbering are shop configuration, not hard-coded values. Tax behavior must be confirmed for the shop’s jurisdiction before launch.
- Walk-in customers need not be identified. Supply customers must be stored as named accounts.

## 3. System Architecture

```text
admin-app (React + TypeScript)
       | HTTPS / JSON, access token
       v
admin-api (Node.js + Express + TypeScript)
       | Supabase server client / Postgres transactions
       v
Supabase: PostgreSQL, Auth, optional Storage
```

### 3.1 End-to-end system workflow

The diagram shows shared authentication and pricing rules, the separate POS and supply paths, and the transactional records that feed customer statements and daily close.

```mermaid
flowchart TD
  Admin[Admin] --> SignIn[Sign in]
  Employee[Employee] --> SignIn
  SignIn --> Auth[Supabase Auth]
  Auth --> App[admin-app]
  App --> RoleCheck[admin-api: validate identity, role, and permission]

  RoleCheck --> AdminOps[Admin operations]
  AdminOps --> MasterData[Maintain categories, products, water price, LPG rates]
  AdminOps --> StockIn[Receive stock or record authorized adjustment]
  MasterData --> Db[(Supabase Postgres)]
  StockIn --> Db

  RoleCheck --> POS[POS: build cart]
  RoleCheck --> Supply[Supply: select permanent customer and build delivery]
  POS --> Pricing[API applies product pricing policy]
  Supply --> Pricing
  Pricing --> GasPrice[LPG: current effective daily rate, locked]
  Pricing --> WaterPrice[Water: fixed catalogue price, locked]
  Pricing --> OtherPrice[Other goods: catalogue price or authorized override with reason]
  GasPrice --> Validate
  WaterPrice --> Validate
  OtherPrice --> Validate[API validates current rate, permissions, stock, and totals]

  Validate -->|POS checkout| POSPost[Atomic POS posting]
  POSPost --> POSRecords[Sale and item snapshots + COD payment + stock-out movements + ledger + audit]
  POSRecords --> Db
  POSPost --> Receipt[Print sale receipt]

  Validate -->|Supply delivery| SupplyPost[Atomic delivery posting]
  SupplyPost --> SupplyRecords[Delivery and item snapshots + stock-out movements + receivable + audit]
  SupplyRecords --> Db
  SupplyPost --> COD{Payment collected at delivery?}
  COD -->|Yes| Collect[Record cash collection and allocate to invoice]
  COD -->|No or partial| Due[Keep unpaid amount as customer receivable]
  Collect --> Db
  Due --> Db
  Collect --> Statement[Update customer statement and running balance]
  Due --> Statement
  SupplyPost --> DeliveryReceipt[Print delivery receipt]

  Statement --> Later[Later collection, if balance remains]
  Later --> CollectionPost[Post payment allocation and cash/receivable ledger entries]
  CollectionPost --> Db
  CollectionPost --> Statement

  Db --> Close[Daily close: reconcile POS cash, supply collections, and counted cash]
  Close --> Reports[Sales, stock, customer balances, ledger, and variance reports]
```

All posted changes go through `admin-api`; the database transaction either records the financial, inventory, and audit effects together or records none of them. A supply balance that remains unpaid is visible on the customer statement and subject to the configured delivery-block/override rule.

### 3.2 Repository responsibilities

**`admin-app`**

- Admin and employee web application: POS, catalogue, rates, inventory, supply customers, collections, ledgers, and reports.
- Calls only the API for business operations; it must not calculate authoritative totals or write financial/stock rows directly to Supabase.
- May use Supabase Auth client for sign-in and session refresh. The API validates the resulting JWT.
- Keeps UI permissions for usability, but the API is the security boundary.

**`admin-api`**

- Authentication/role enforcement, validation, business rules, transaction boundaries, audit events, and reporting endpoints.
- Uses a server-only Supabase service credential where needed. Never expose a service-role key to the browser.
- Owns database migrations and a versioned OpenAPI contract.
- All operations that change sales, payments, inventory, rates, or ledgers execute transactionally in Postgres, preferably through narrowly scoped SQL functions/RPCs called by the API or a transaction-capable Postgres client.

No third shared repository is required initially. Keep request/response schemas in the API’s OpenAPI definition and generate or maintain typed client definitions in `admin-app`.

### 3.3 Maintainable workflow-based repository structure

Use a monorepo so the application, API, database migrations, generated API client, and shared configuration evolve together. Organize business code by workflow/feature rather than by technical file type. Each feature owns its HTTP adapter, application use cases, domain rules, persistence adapter, validation, and tests. Cross-feature imports must go through the feature's public entry point.

```text
apps/
  admin-app/
    src/
      app/                         # router, providers, layouts, session bootstrap
      features/
        pos/                       # cart, quote, checkout, receipt
        sales/                     # history, detail, reprint
        catalogue/                 # categories and products
        pricing/                   # LPG rates and protected prices
        inventory/                 # balances, movements, stocktake
        suppliers/                 # vendor accounts and statements
        purchasing/                # purchase orders, receiving
        supply-customers/          # permanent delivery customers
        cash-management/           # shifts and daily close
        reports/
        users/
        settings/
      shared/
        api/                       # generated client; no business rules
        components/                # reusable presentational components
        hooks/
        lib/
        types/
      main.tsx
    tests/e2e/

  admin-api/
    src/
      bootstrap/                   # config, logger, app/server startup
      platform/                    # DB, auth, clock, IDs, observability
      middleware/                  # JWT, permission, validation, error mapping
      features/
        catalogue/
        pricing/
        inventory/
        pos-sales/
        suppliers/
        purchasing/
        supply-customers/
        accounting/
        cash-management/
        reporting/
        users/
      shared/                      # small technical primitives only
      app.ts
      server.ts
    tests/
      integration/
      contract/

    # Standard internal layout for every API feature:
    # <feature>/
    #   domain/                    entities, value objects, pure policies
    #   application/               commands, queries, use cases, ports
    #   infrastructure/            Postgres repositories, external adapters
    #   http/                      routes, request schemas, presenters
    #   index.ts                   explicit public API
    #   __tests__/

packages/
  api-client/                      # generated from OpenAPI
  ui/                              # shared UI primitives when reuse is proven
  config-eslint/
  config-typescript/

database/
  migrations/                      # ordered schema/functions/RLS migrations
  functions/                       # transaction-owning SQL/RPC functions
  seeds/                           # deterministic development/reference data
  tests/                           # database invariant tests

contracts/
  supremeservices.yaml                     # canonical HTTP contract
  examples/                        # versioned requests and responses

docs/
  decisions/                       # ADRs for costing, cylinders, tax, etc.
  operations/                      # backup, restore, close, reconciliation runbooks

scripts/                           # migration, seed, reconciliation, code generation
.github/workflows/                 # lint, test, migration check, build, deploy
package.json
pnpm-workspace.yaml
turbo.json                         # optional task orchestration/cache
```

Dependency direction is `http -> application -> domain`; infrastructure implements application ports and is wired at bootstrap. Domain code must not import Express, Supabase, React, or environment configuration. Reporting may read normalized views but may not mutate transactional tables. Avoid generic `utils` or `services` dumping grounds.

### 3.4 Implementation conventions

- Enable TypeScript strict mode. Validate environment variables at startup and every HTTP payload at the request boundary.
- Treat OpenAPI as the HTTP source of truth. Generate the frontend client and fail CI when generated output is stale.
- Name application use cases after workflows, for example `FinalizePosSale`, `ReceivePurchaseOrder`, `PostDelivery`, and `AllocateCustomerPayment`.
- Define repository interfaces in application modules and implement them under infrastructure.
- Coordinate all stock, cash, receivable/payable, ledger, and audit effects through one transaction-owning use case or narrowly scoped PostgreSQL function. Never implement one business transaction as several independent API calls.
- Use a transactional outbox for email, receipt delivery, and future integrations. Commit the business record and outbox message together; process messages asynchronously with retry and deduplication.
- Inject the clock and ID generator so application tests remain deterministic.
- Use explicit commands for status changes instead of unrestricted PATCH requests on posted documents.

## 4. Users, Roles, and Access

### 4.1 Roles

- **Admin (owner):** receives Create, Read, Update, and Delete permissions for every feature. Sensitive actions still require a reason and an audit event.
- **Employee (salesman):** receives Read permission for every operational feature. The employee also receives Create permission for sales workflows: POS sales, supply deliveries, customer payment collections, and cash-session opening/closing actions needed to complete those sales.
- Employee access is limited to the employee's shop. Read access excludes secrets, password data, authentication tokens, private configuration, and unrestricted audit payloads.

Use RBAC rather than a hard-coded user-count check. Seed the Admin and Employee roles, assign users through role membership, and evaluate permissions on the API for every request. Employee permissions below are role defaults. Administrators can grant or deny individual employee permissions through the Permissions page without changing other employees' role defaults.

### 4.2 CRUD permission model

Use permission keys in the form `<feature>.<action>`, where action is `create`, `read`, `update`, or `delete`.

| Feature | Admin | Employee | Notes |
|---|---|---|---|
| Dashboard and reports | CRUD | Read | Writes apply only to saved definitions or exports. |
| Categories | CRUD | Read | Delete means deactivate when referenced. |
| Products | CRUD | Read | Delete means deactivate when referenced. |
| LPG and water pricing | CRUD | Read | Historical rates are append-only. |
| Inventory | CRUD | Read | Writes use receipt, stocktake, transfer, or adjustment workflows. |
| Suppliers | CRUD | Read | Referenced suppliers are deactivated. |
| Purchasing and receiving | CRUD | Read | Posted receipts retain immutable history. |
| Supplier invoices and payments | CRUD | Read | Posted financial records remain immutable. |
| Supply customers | CRUD | Read | Referenced customers are deactivated. |
| POS sales | CRUD | Create, Read | Employee cannot edit, void, or delete posted sales. |
| Supply deliveries | CRUD | Create, Read | Employee creation remains subject to stock and balance rules. |
| Customer collections | CRUD | Create, Read | Employee may collect/allocate payments; reversal is Admin-only. |
| Cash sessions and daily close | CRUD | Create, Read | Employee may open/close only their assigned/current register session. |
| Ledgers and statements | CRUD | Read | Admin CRUD uses posting/reversal, never direct ledger editing. |
| Users, roles, and permissions | CRUD | Read | Employee sees their profile and safe coworker display data only. |
| Shop settings | CRUD | Read | Employee receives operational, non-secret settings only. |
| Audit log | CRUD | Read | Employee receives safe operational events; rows are append-only. |

The matrix defines authorization, not unrestricted row mutation:

- `update` means an explicit command such as amend draft, approve, close, reverse, or correct.
- `delete` means cancel an eligible draft, deactivate master data, or create an audited reversal. Posted sales, payments, movements, receipts, invoices, journals, and audit events are never hard-deleted.
- Read responses are field-filtered; feature Read does not expose protected fields.
- Sales Create does not include price override, stock adjustment, balance waiver, delivery-block override, or backdating.

### 4.3 Granular permissions and enforcement

Seed these additional workflow permissions:

- `sales.override_price`
- `sales.backdate`
- `inventory.adjust`
- `purchasing.approve`
- `purchasing.override_variance`
- `deliveries.override_balance_block`
- `payments.reverse`
- `cash_sessions.correct`
- `users.assign_role`
- `audit.export`

Every API route declares its required permission, and application use cases repeat conditional checks. For example, `sales.create` permits a normal employee sale, while `sales.override_price` is additionally required for a negotiated price. Checks use the authenticated user's server-side role assignment and never browser-supplied authorization values.

The frontend uses effective permissions from `GET /me` to hide or disable unavailable controls, but the API remains authoritative and returns `403 FORBIDDEN` when permission is absent.

### 4.4 Authentication and security

- Supabase Auth handles password-based sign-in and password reset.
- `profiles` maps `auth.users.id` to shop, display name, and active status; `profile_roles` and `role_permissions` determine effective permissions.
- Require authenticated API access except health checks and approved auth callbacks.
- Validate JWT signature, issuer, audience, expiry, and user active status on every protected request.
- Check the effective feature/action permission in the API for every request, including reads. Apply shop scope and field-level redaction after authorization.
- Use HTTPS, secure HTTP-only refresh/session handling where applicable, rate limits on sign-in and sensitive endpoints, request validation, and structured logs with secrets and tokens redacted.
- If browser access to Postgres is enabled for Auth-related reads, enforce RLS. Prefer routing business data through the API and deny browser writes to ledger, payment, sale, and inventory tables.
- Store secrets in deployment environment configuration. Rotate credentials and use separate development, staging, and production Supabase projects.

Permission edits use `profiles.permission_version` for stale-write detection. The administrator selects an employee, sets Create/Read/Update/Delete checkboxes and separately labelled special permissions, then saves. Changes are atomic and audited. Admin accounts and role/permission administration remain protected. Active users can retrieve their own `GET /me` profile even with no feature permissions.

## 5. Core Modules and Workflows

### 5.1 Catalogue

- Manage categories with `parent_id` to support category/subcategory and deeper nesting.
- Products belong to a category and have a SKU, name, description, unit, active flag, and stock mode.
- Use product pricing policy values such as `LOCKED_DAILY_RATE`, `LOCKED_FIXED`, and `NEGOTIABLE`.
- LPG products use `LOCKED_DAILY_RATE`; water gallon/can products use `LOCKED_FIXED`; pipe, stove, regulators, and other accessories usually use `NEGOTIABLE`.
- Catalogue price is the standard/default sell price. A negotiable product may receive an authorized unit-price override on a sale.
- Keep inactive products for historical receipts; never delete products referenced by posted transactions.

### 5.2 Rates and protected prices

- Admin records each LPG rate with product, currency, amount per sale unit, effective start time, optional end time, creator, and note.
- Only one active rate per LPG product at a given time. Changes are append-only; correcting a rate means adding a new rate, not rewriting historical sales.
- Water price is an admin-managed fixed catalogue price. A change affects future sales only and is audited.
- When a cart is created or checkout begins, the API resolves locked prices and returns them with a rate/version identifier. At finalization, the API resolves and validates them again so a stale browser cart cannot sell at a superseded rate.
- For a posted sale, persist a price snapshot (unit price, pricing policy, rate ID/version, and description/SKU snapshot). Historical receipts and ledgers never change when a rate or catalogue item changes.
- API rejects any submitted price override for LPG or water, regardless of client UI state.

### 5.3 POS sale

1. Employee scans/searches products and enters quantities.
2. API supplies current locked prices and catalogue prices.
3. For negotiable goods, employee may enter a new price only if permitted; a reason is required and the system records who entered it. Optionally require admin approval below a configurable margin/floor.
4. Checkout validates active products, current rates, stock availability, quantities, user permissions, and any configured customer balance rule.
5. Employee confirms the cash received. For standard cash POS sales, the tendered amount must be greater than or equal to the total. The API calculates change, records the tendered amount for the receipt, and posts only the net cash retained to the cash ledger.
6. API posts the sale, line snapshots, inventory movements, payment, ledger postings, and audit event atomically.
7. API returns a receipt number and printable receipt data. A retry with the same idempotency key returns the original result rather than making a duplicate sale.


### 5.4 Inventory and purchasing/receiving

- Track stock quantities by product and location (initially one location called Shop).
- Every stock change has an immutable movement: opening balance, supplier receipt, sale, waste/damage, transfer, or admin adjustment.
- Stock balance is derived from movements or maintained as a transactionally updated balance row reconciled against movements. Never permit an untracked edit to a quantity.
- Configure whether negative stock is allowed; recommended default is disallowed. Admin adjustment requires a reason and audit record.
- Support decimal quantities only for units that need them (for example kilograms). Define precision and conversion rules explicitly; do not assume cylinders, water containers, and kilograms are interchangeable units.
- Record cost on receipts to support margin and cost-of-goods reporting. Choose weighted-average cost for the initial implementation unless the accountant specifies FIFO; do not mix methods.


### 5.5 Supplier procurement and accounts payable

A supplier is a vendor from whom the shop purchases LPG, cylinders, water, or accessories. Supplier procurement is separate from supply-customer delivery.

1. Admin creates an active supplier with contact, address, tax/reference data, payment terms, and optional opening payable balance.
2. An authorized user creates a draft purchase order with supplier, location, expected date, products, quantities, agreed unit costs, tax, and notes.
3. Approval changes the order to `APPROVED`; approval permission may be separated from creation. An approved order is immutable except through a recorded amendment or cancellation.
4. At arrival, the receiver posts one or more goods receipts against the order. The API locks relevant rows, prevents over-receipt unless explicitly authorized, records accepted/rejected quantities, creates stock-in movements, updates weighted-average cost, and records audit data atomically.
5. A supplier invoice is matched to the purchase order and receipts. Differences in quantity, cost, or tax require an authorized variance reason. Posting creates Accounts Payable; receiving stock alone does not silently create a supplier payment.
6. Supplier payments are immutable payment documents allocated to one or more posted supplier invoices. Partial payment, advance/unallocated credit, reversal, and overpayment rules must be explicit.
8. Supplier statements derive from opening balance, posted invoices, debit/credit notes, payments, and allocations. Do not store a manually editable payable balance.

Purchase order states are `DRAFT -> APPROVED -> PARTIALLY_RECEIVED -> RECEIVED -> CLOSED`, with `CANCELLED` allowed only before disallowed downstream activity. Supplier invoice states are `DRAFT -> POSTED -> PARTIALLY_PAID -> PAID`, plus `REVERSED`. Enforce transitions in application logic and database functions.
### 5.6 Supply customers, checkout and collections

- Supply customers have name, phone, address and active status; operational screens hide internal account codes.
- Supply checkout reuses POS product/rate snapshots and stock posting. Cash, Online or Pending records payment or the full/partial receivable atomically.
- Receive payment can settle one or multiple unpaid invoices, with one Cash/Online method and a preview of allocations. Payments cannot exceed the selected outstanding amount; unallocated advances remain deferred.
- Customer balances derive from immutable invoice/payment entries. Account locking serializes collections and Supply posting.
- Supply customers may buy while a balance is outstanding and pay later; unpaid amounts accumulate in the running ledger.
- Standalone delivery management is excluded; do not introduce duplicate delivery stock/invoice workflows.
- Date-range ledger queries, opening/closing balances and PDF/export remain planned.

### 5.7 Cash sessions, daily close, and reports

- A cashier opens a cash session for one location/register with an opening float. Only one open session per register is allowed.
- Cash sales, customer collections, supplier cash payments, and authorized cash movements reference the active session.
- Closing records expected cash, counted cash, variance, closer, timestamps, and mandatory variance reason. A closed session is immutable; corrections use audited adjustments.
- Daily cash summary: opening cash, POS cash receipts, supply collections, supplier cash payments, authorized cash paid out, expected cash, counted cash, and variance.
- Sales by date, product/category, user, and payment state.
- Current stock, low stock, movement history, stock valuation, and adjustment report.
- LPG rate history and sales at each rate.
- Supply customer balances, overdue/uncollected invoices, customer statements, and collection history.
- Gross margin report based on the configured costing method; clearly label estimates if purchase cost data is incomplete.
- Reports must derive from posted transactions and be timezone-aware.

## 6. Data Model

Use UUID primary keys, `timestamptz` timestamps in UTC, and configured shop timezone for display and business-day boundaries. Store money as `numeric(12,2)` or suitable configured precision, never floating point. Quantity precision should be explicit per unit. Use soft deactivation for master records; financial records are append-only.

### 6.1 Main tables

| Table | Important fields and constraints |
|---|---|
| `shops` | `id`, name, currency, timezone, settings JSON; one shop initially. |
| `profiles` | `user_id` FK to Supabase Auth, `shop_id`, name, active; unique user/shop. |
| `roles` | `id`, `shop_id` nullable for system roles, code, name, active; seed `ADMIN` and `EMPLOYEE`. |
| `permissions` | `id`, feature, action, key unique, description; seed CRUD and granular workflow permissions. |
| `role_permissions` | role, permission, allowed; unique role/permission. |
| `profile_roles` | profile user/shop, role; unique active assignment unless multi-role support is enabled. |
| `profile_permission_overrides` | profile user/shop, permission, allowed; stores individual grants or denials against Employee role defaults. |
| `categories` | `id`, `shop_id`, `parent_id` nullable, name, active, sort order; prevent parent cycles in API. |
| `products` | `id`, `shop_id`, category, SKU unique per shop, name, unit, pricing policy, fixed price nullable, stock mode, reorder level, active. |
| `product_rates` | `id`, product, amount, currency, `effective_from`, `effective_to` nullable, created by, note; no overlapping active periods per product. |
| `inventory_locations` | `id`, shop, name, active; seed Shop. |
| `inventory_movements` | `id`, product, location, quantity delta, movement type, source type/id, unit cost where applicable, reason, created by/time; immutable. |
| `inventory_balances` | product/location unique pair and quantity; update only in same DB transaction as movement. Reconcile to movement sum. |
| `customers` | `id`, shop, customer type (`WALK_IN`/`SUPPLY`), name, phone, address, active, notes, collection limit/config. Walk-in identity may be null. |
| `sales` | `id`, shop, receipt number unique, customer nullable, sale type, status, subtotal, discount, tax, total, amount received, change due, user, sold at, idempotency key. |
| `sale_items` | sale, product, SKU/name/unit snapshots, quantity, catalogue price, actual unit price, line total, pricing policy, rate reference, override reason/user. |
| `suppliers` | `id`, `shop_id`, code, name, phone, address, tax/reference fields, payment terms, active; code unique per shop. |
| `purchase_orders` | `id`, `shop_id`, supplier, location, order number, status, expected date, currency, subtotal/tax/total snapshots, created/approved by and time, idempotency key. |
| `purchase_order_items` | purchase order, product, ordered/received/cancelled quantities, agreed unit cost and tax snapshot. |
| `goods_receipts` | `id`, purchase order, supplier, location, receipt number, received by/time, status, supplier reference, idempotency key; immutable when posted. |
| `goods_receipt_items` | goods receipt, order item, product snapshot, accepted/rejected quantity, unit cost, lot/expiry fields when applicable. |
| `supplier_invoices` | `id`, supplier, purchase order nullable, supplier invoice reference, invoice/due dates, status, subtotal/tax/total, posted by/time; unique supplier/reference per shop. |
| `supplier_invoice_items` | supplier invoice, product/expense account, receipt reference nullable, quantity, unit cost, tax, line total. |
| `supplier_payments` | `id`, supplier, amount, method, reference, paid by/time, cash session nullable, idempotency key; immutable when posted. |
| `supplier_payment_allocations` | supplier payment, supplier invoice, allocated amount; cannot exceed available payment or invoice outstanding amount. |
| `payments` | `id`, customer nullable, sale nullable, delivery nullable, amount, method, payment type, reference, received by/time, idempotency key; enforce valid source/allocation. |
| `payment_allocations` | payment, delivery/invoice, allocated amount; total allocations cannot exceed payment or outstanding invoice amount. |
| `ledger_accounts` | chart of accounts: cash, inventory, sales revenue, COGS, accounts receivable, and optional tax payable. |
| `ledger_journals` | `id`, shop, source type/id, reference, posted at, created by, reversal-of nullable; immutable. |
| `ledger_postings` | journal, account, customer nullable, debit, credit, currency; each journal balances (debits = credits). |
| `cash_registers` | `id`, shop, location, name, active; unique name per location. |
| `cash_sessions` | register, opened by/time, opening float, closed by/time nullable, expected/count/variance snapshots, variance reason, status; only one open session per register. |
| `cash_movements` | session, type, amount, source type/id, reason, created by/time; immutable. |
| `document_sequences` | shop, document type, optional business date, next number; allocated transactionally with an explicit gap policy. |
| `opening_balance_batches` | shop, type, effective date, status, imported/posted by and time, source file/hash, reason. |
| `opening_balance_entries` | batch, customer/supplier/product/account reference, debit/credit or quantity/cost; posting produces normal immutable movements/journals. |
| `outbox_messages` | topic, aggregate type/id, payload, attempts, available/processed time, last error; unique event key for deduplication. |
| `audit_events` | actor, action, entity type/id, before/after or safe change payload, reason, request id, timestamp. Append-only; redact secrets and sensitive auth data. |

Add indexes for shop/date queries, product SKU, category parent, customer phone/name, customer/date ledger, sales receipt/date, delivery/date, and movement product/location/date. Add foreign keys and check constraints for positive prices/quantities/amounts, valid statuses, and nonnegative balances where enforced.

### 6.2 Financial posting examples

- **Paid POS sale:** debit Cash for the sale total retained after returning change; credit Sales Revenue for the net sale value and Tax Payable where applicable. Store tendered amount and change on the receipt, not as inflated ledger cash. Separately debit COGS and credit Inventory for stock cost.
- **Supply delivery:** debit Accounts Receivable for invoice total; credit Sales Revenue (and Tax Payable if applicable). Separately debit COGS and credit Inventory.
- **Supply cash collection:** debit Cash; credit Accounts Receivable for the amount allocated to customer invoices; any permitted unallocated amount remains customer credit.
- **Posted supplier invoice:** debit Inventory Received Not Invoiced/Inventory or the relevant expense and tax input account; credit Accounts Payable.
- **Supplier payment:** debit Accounts Payable for allocated amounts; credit Cash/Bank. Any approved advance remains a supplier prepayment asset.
- **Supplier return/credit:** reverse inventory or expense and reduce Accounts Payable through a posted supplier credit note.

Every journal must balance before commit. If full double-entry accounting is beyond initial reporting needs, retain immutable customer subledger entries and cash transaction records; do not use a mutable `customer.balance` as the sole ledger.

## 7. API Design

Base path: `/api/v1`. Use JSON, ISO-8601 timestamps, decimal monetary values serialized as strings or a documented decimal-safe format, and consistent errors (`code`, `message`, optional field details, `requestId`). All write endpoints accept an `Idempotency-Key` header.

### 7.1 Endpoint groups

- `GET /me` - current profile, assigned role, and effective permission keys.
- `GET /roles`; `GET /permissions`; `PUT /users/:id/role` - Admin-only role and permission administration.
- `GET/POST/PATCH /categories`; `GET/POST/PATCH /products` - catalogue management.
- `GET /rates/current`; `GET /rates/history`; `POST /rates` - admin-only rate creation.
- `GET /inventory`; `GET /inventory/movements`; `POST /inventory/opening-balances`; `POST /inventory/adjustments`; `POST /inventory/stocktakes` - permissioned inventory workflows.
- `GET/POST/PATCH /suppliers`; `GET /suppliers/:id/statement` - supplier master data and payable statement.
- `GET/POST /purchase-orders`; `POST /purchase-orders/:id/approve`; `POST /purchase-orders/:id/cancel` - explicit order commands.
- `POST /purchase-orders/:id/receipts`; `GET /goods-receipts/:id` - partial receiving.
- `POST /supplier-invoices`; `POST /supplier-invoices/:id/post`; `POST /supplier-payments`; `POST /supplier-payments/:id/reverse` - payable posting and settlement.
- `POST /sales/quote` - validate cart and return canonical pricing; quote is not a posted sale.
- `POST /sales` - finalize POS sale and payment atomically.
- `GET /sales`; `GET /sales/:id` - immutable sale detail and reprint.
- `GET/POST/PATCH /supply/customers`; `GET /supply/customers/:id/statement`.
- `POST /sales/checkout` with saleType SUPPLY; `POST /accounts/:id/entries` for customer collections; `POST /accounts/:id/supply-policy` for balance controls.
- `POST /cash-sessions/open`; `GET /cash-sessions/current`; `POST /cash-sessions/:id/movements`; `POST /cash-sessions/:id/close`.
- `GET /reports/daily-close`; `GET /reports/purchases`; `GET /reports/supplier-balances`; `GET /reports/inventory-valuation`.

Use pagination, filtering, and deterministic sorting on list endpoints. Validate all IDs belong to the caller’s shop. The API computes all totals and never trusts client-submitted totals, rate values, permissions, or stock balances.

### 7.2 Example sale request

```json
{
  "customerId": null,
  "items": [
    { "productId": "uuid", "quantity": "1" },
    {
      "productId": "uuid",
      "quantity": "2",
      "requestedUnitPrice": "850.00",
      "overrideReason": "Customer negotiated"
    }
  ],
  "payment": { "method": "CASH", "amountReceived": "2500.00" }
}
```

The API resolves the LPG/water price itself, rejects overrides for locked products, checks negotiable-price permission/floor, computes totals/change, and returns the persisted receipt. The example does not authorize arbitrary discounts.

## 8. Transaction and Consistency Requirements

For sale or delivery posting, one database transaction must:

1. Lock/check relevant inventory balance rows and re-check current locked rates.
2. Validate product state, quantities, permissions, sale price, customer status, and idempotency key.
3. Insert the sale/delivery and immutable item snapshots.
4. Insert stock movements and update balance rows.
5. Insert payment and allocations where applicable.
6. Insert balanced ledger journal/postings and audit event.
7. Commit, then return the receipt/statement reference.

A failure at any step rolls back all records. Use unique constraints to enforce receipt numbers and idempotency. Protect concurrent checkouts from overselling with row locks or atomic conditional balance updates. Postgres functions are a practical boundary for these multi-row invariants; keep business access narrow and test them directly.
For purchase receiving and supplier invoice posting, a database transaction must lock the purchase order and relevant inventory rows, validate remaining quantities and costs, insert the receipt/invoice snapshots, create stock and cost updates, create balanced payable journals when invoiced, write the audit/outbox records, and commit once. Payment allocation must lock the payment and target invoices in deterministic ID order to prevent double allocation.

Database invariants must include:

- Composite foreign keys or equivalent constraints that prevent cross-shop references.
- A PostgreSQL exclusion constraint preventing overlapping LPG rate ranges per product.
- Partial unique indexes for one open cash session per register and one active idempotency result per operation/shop.
- Deferred constraint triggers or transaction functions that reject unbalanced journals and over-allocated customer or supplier payments.
- Check constraints for nonnegative monetary values and valid debit/credit rows; quantity signs are controlled by movement type.
- Optimistic version columns on editable drafts and row locks on posting paths.

## 9. Frontend Requirements

### 9.1 Main navigation

- POS
- Sales
- Catalogue
- Rates
- Inventory
- Suppliers
- Purchasing and receiving
- Supply customers
- Customer collections
- Ledgers/statements
- Reports/daily close
- Settings and users (admin only)

### 9.2 POS behavior

- Fast product search/scanning, cart quantity edits, line totals, total due, cash received, and change due.
- Visibly distinguish locked LPG/water prices from negotiable prices. Locked lines have no price editor.
- Make overrides explicit with an editable price and required reason; show both default and final line price where useful.
- Prevent duplicate submission while posting; preserve cart safely on network failure and retry using the same idempotency key.
- Receipt view supports print and reprint. Reprint is not a new sale.
- Provide keyboard-friendly operation and responsive layout for the shop’s actual device.

### 9.3 Supplier and purchasing behavior

Supplier detail shows orders, receipts, invoices, payments, credits, and a running payable statement. Purchase-order receiving supports partial quantities, clearly displays ordered/received/remaining values, and requires a variance reason when permitted tolerances are exceeded. Posted supplier documents are read-only and expose explicit payment or audited correction actions according to permission.

### 9.4 Supply account behavior

Customer detail should show contact/delivery information, current balance, last activity, and a chronological statement. Supply checkout should reuse the same catalogue and locked-rate rules as POS. Collections should support allocation to one or multiple outstanding invoices and print a receipt.

## 10. Non-Functional Requirements

- **Correctness:** financial and inventory posting is atomic, idempotent, and auditable.
- **Availability:** define hosting and backup objectives; show a clear offline/network failure state. Do not silently claim a sale succeeded until the API confirms commit.
- **Performance:** ordinary catalogue search and POS quote should feel immediate on shop connectivity; paginate history and reports.
- **Security:** least privilege, server-side authorization, input validation, RLS where applicable, secret management, audit sensitive operations, and regular dependency updates.
- **Recovery:** automated database backups and a documented restore drill. Test migration rollback/forward strategy in staging.
- **Privacy:** collect only required customer data, restrict statement access, and define retention/export procedures according to local law.
- **Observability:** structured server logs, request IDs, error monitoring, and alerts for failed migrations, repeated payment errors, and inventory/ledger reconciliation mismatches.

## 11. Testing Strategy

- Unit tests: locked-price policy, sale-time override policy, tax/rounding, COD/change, outstanding balance, payment allocation, and ledger balancing.
- API integration tests against a disposable Supabase/Postgres project or local Supabase: successful sale, stale rate rejection, forbidden override, insufficient stock, duplicate idempotency key, concurrent sale, supply delivery, partial collection, purchase approval, partial goods receipt, over-receipt rejection, supplier invoice posting, partial supplier payment, cash close, and role restrictions.
- Database tests: seeded Admin/Employee role matrix, unique role assignments, same-shop foreign keys, checks, journal balancing, no overlapping effective rate periods, one open cash session per register, allocation limits, purchase receipt limits, idempotency uniqueness, and inventory reconciliation.
- Frontend tests: permission-driven routes/actions, POS locked/negotiable controls, employee Create/Read sales access, denied update/delete controls, failure/retry UX, customer statement, and receipt rendering.
- End-to-end smoke test: sign in; create catalogue, supplier, and rate; approve and receive a purchase; post its supplier invoice/payment; post a cash sale and supply delivery; collect customer cash; verify stock, payable/receivable statements, and ledger; then close the cash session.
- Before launch, compare test receipts/statements with manually calculated examples and reconcile opening stock/cash/customer balances.

## 12. Delivery Plan

1. **Confirm operations:** currency/timezone/tax, LPG pricing unit and schedule, water units/prices, whether cylinder exchanges/deposits are used, stock costing policy, opening balances, and supply overdue/block rule.
2. **Foundation:** create `admin-app` and `admin-api`, Supabase environments, migrations, auth, profiles/roles, audit logging, CI, and API contract.
3. **Catalogue and rates:** category tree, products, locked pricing policies, daily LPG rates, and water price administration.
4. **Inventory foundation:** auditable opening stock, movements, balances, costing, reconciliation, and low-stock reporting.
5. **Supplier procurement:** supplier accounts, purchase orders, approvals, partial receiving, supplier invoices, payments, allocations, and payable statements.
6. **POS:** quote, sale posting, cash session, COD receipt, negotiable-price controls, printable receipt.
7. **Customer supply:** customer accounts, Supply checkout, payments/allocations, receivable statement, due-balance controls, and receipt printing.
8. **Reports and launch:** cash close, sales/purchase/stock/customer/supplier reports, data migration, staff training, backup/restore test, and production release.

Deliver each stage behind migrations and focused tests. Do not start with dashboards before the transactional workflows are correct.

## 13. Launch Acceptance Criteria

- Admin and employee sign in; Admin receives CRUD across features, Employee receives scoped Read across operational features plus Create for sales, delivery, collection, and assigned cash-session workflows; unauthorized employee update/delete requests return `403 FORBIDDEN`.
- Admin can create nested categories/products, set water prices, and publish dated LPG rates.
- An employee can complete a COD sale, receive change calculation, and print/reprint the receipt.
- LPG and water prices cannot be changed in the UI or bypassed through direct API requests.
- An authorized negotiable product price is recorded with actor and reason; unauthorized override is rejected.
- Posted sale updates stock, payment/cash records, and ledger in one transaction; duplicate retry does not duplicate the sale.
- An approved purchase can be partially received; each receipt updates stock and costing once, and over-receipt is rejected unless an authorized tolerance override is recorded.
- A posted supplier invoice creates a payable; supplier payments/credits update the supplier statement without rewriting the original invoice.
- Supply delivery decrements stock and creates a customer statement debit; collection creates a credit and correct running balance.
- Outstanding balances are visible and delivery policy is enforced consistently.
- Refunds, adjustments, and rate changes retain complete audit history and do not rewrite posted records.
- Each register can have only one open cash session; closing records expected cash, count, variance, and reason, and reconciles sales, collections, supplier cash payments, cash movements, and ledger postings.

## 14. Decisions Required Before Coding

1. Confirm that Supabase Postgres replaces MongoDB as the authoritative database.
2. Confirm currency, timezone, tax requirements, receipt format, and monetary precision.
3. Define LPG unit/rate (per cylinder, kilogram, or both) and when daily rates become effective.
5. Confirm supply COD exception policy: block additional deliveries while balance is due, allow admin override, or allow a defined credit limit.
6. Confirm supplier payment terms, purchase approval roles, quantity/cost variance tolerances, supplier invoice/tax requirements, and whether supplier advances are allowed.
7. Confirm whether delivery expenses, general expenses, cash payouts, bank payments, and formal tax invoices are in initial scope; these remain separate additions unless confirmed.

## 15. Updated Technical Implementation

### 15.1 Runtime and library baseline

Use current supported/LTS releases at implementation time and pin exact versions in the lockfile. The baseline is:

- React with TypeScript and a route-level code-split application shell.
- TanStack Query or an equivalent server-state library for API caching, invalidation, and mutation state. Financial mutations must never use optimistic success.
- React Hook Form plus a schema validator such as Zod for forms; the API repeats validation independently.
- Node.js LTS, Express, TypeScript strict mode, and structured JSON logging.
- PostgreSQL through a transaction-capable driver for multi-query application transactions, or Supabase RPC functions for transaction-owned posting. Do not assume separate Supabase client calls share a transaction.
- Supabase Auth for identity. Business authorization remains in the API and database policies.
- Decimal values transported as strings. Convert to PostgreSQL `numeric`; never perform authoritative money arithmetic with JavaScript floating point.
- Vitest or equivalent for unit tests, Supertest for HTTP integration, Playwright for critical browser flows, and database invariant tests against real PostgreSQL.

Record selected packages and significant choices in architecture decision records. Upgrades must pass contract, database, integration, and end-to-end tests before deployment.

### 15.2 API request lifecycle

For every protected request:

1. Attach or accept a request ID and bind it to structured logs.
2. Verify the Supabase JWT using cached JWKS and validate issuer, audience, expiry, subject, and active profile.
3. Resolve `shop_id`, role, and permissions from the server-side profile; never accept them from the request body.
4. Validate path, query, headers, and body against the API schema.
5. Execute one application command/query. The command opens one transaction when it changes protected state.
6. Map expected domain failures to stable error codes such as `RATE_CHANGED`, `INSUFFICIENT_STOCK`, `IDEMPOTENCY_CONFLICT`, or `PAYMENT_OVER_ALLOCATED`.
7. Commit, persist the idempotent response, and return. Unexpected errors are logged with redacted context and return a generic response containing the request ID.

### 15.3 Idempotency and document numbering

Every posting command requires `Idempotency-Key`. Store its shop, operation, request hash, response status/body, and created/expiry timestamps. Reusing a key with an identical request returns the stored response; reuse with a different hash returns `409 IDEMPOTENCY_CONFLICT`. Create the idempotency record and business transaction in the same transaction.

Allocate receipt, delivery, purchase-order, goods-receipt, payment, and close numbers through locked sequence rows. Configure prefixes and reset policy per shop/document type. Numbers may contain gaps after a rolled-back or legally required reservation only if the selected policy explicitly permits it; never derive the next number with `MAX(number) + 1`.

### 15.4 Database access and tenancy

- Include `shop_id` on all shop-owned tables, including line items and allocations where it enables enforceable composite foreign keys.
- Create unique constraints as `(shop_id, id)` where needed and reference both columns to prevent cross-shop linkage.
- The API database role may execute only required queries/functions. Browser roles cannot write financial, inventory, procurement, or audit tables.
- Use RLS as defense in depth when browser-accessible Supabase APIs exist. Service credentials remain server-only.
- Apply migrations forward in CI to an empty database and to a copy of the previous schema. Destructive migrations use expand/migrate/contract releases rather than one-step column removal.
- Reconciliation jobs compare inventory balances to movement sums, customer/supplier subledgers to control accounts, and journal debit totals to credit totals.

### 15.5 State, concurrency, and reversals

Drafts may be edited with an integer `version`; updates require the last-seen version and return `409 VERSION_CONFLICT` when stale. Posting locks the aggregate and relevant inventory/payment rows in deterministic order. Posted records are immutable. A correction creates a linked reversal, return, debit note, credit note, or adjustment with actor, timestamp, reason, and original reference.

Quote responses include a short-lived quote ID or canonical rate versions. Finalization always recomputes totals and returns `409 RATE_CHANGED` with refreshed pricing when a protected rate changed. A client must show the change and obtain confirmation rather than silently retrying at a new price.

### 15.6 Background work and integrations

The initial system may run an outbox worker in the API deployment, provided only one logical message is claimed at a time using `FOR UPDATE SKIP LOCKED`. Handlers are idempotent and use exponential backoff with a dead-letter state after a configured retry limit. Financial posting never waits for email, printing, analytics, or webhook delivery. The committed API response remains the source of truth.

### 15.7 Frontend implementation boundaries

Each frontend feature contains `api`, `components`, `hooks`, `pages`, `schemas`, and `tests` only when needed. Pages compose feature components; they do not call `fetch` directly. The generated API client owns transport types. UI display models may wrap generated types but must not redefine API contracts manually.

Keep POS cart state local and persist a recoverable draft plus idempotency key before final submission. On an unknown network outcome, query by idempotency key or retry the identical request. Do not generate a new key until the API confirms failure or the user intentionally starts a new sale.

### 15.8 CI/CD and environments

Pull-request checks must run formatting, lint, type checking, unit tests, OpenAPI validation/client generation checks, database migration/invariant tests, API integration tests, production builds, and focused end-to-end tests. Deploy in this order: compatible database expansion, API, then frontend. Run smoke tests after deployment and retain an application rollback path; database rollback normally uses a tested forward-fix.

Maintain separate development, staging, and production Supabase projects and secrets. Seed scripts are deterministic and must refuse to run destructive development data in production. Production deployment requires automated backups, a verified restore procedure, migration logs, error monitoring, and reconciliation alerts.

### 15.9 Definition of done for each workflow

A workflow is complete only when its domain rules, migration/constraints, application use case, authorization, API contract, generated client, UI states, audit event, ledger/stock effects, idempotency behavior, tests, observability, and operational documentation are complete. A screen backed by mock data or an endpoint without transactional invariants is not considered delivered.


### Confirmed addition: shop expenses

General shop expenses are included in the current scope. Record date, description, category (Rent, Salaries, Utilities, Transport, Maintenance or Other), amount and one Cash/Online payment method. Posted expenses are immutable, shop-scoped and audited atomically. Grant expenses.read and expenses.create through the existing role system; administrators receive both by default. Provide date/category filters, pagination and filtered expense totals. Retry the same submission without duplication. No expense deletion/reversal, attachments, cash-session reconciliation or profit calculation is included in this initial module.
