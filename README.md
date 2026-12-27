# Supreme App

Standalone React/TypeScript application for Supreme Services. The Express API and database live in the separate `supreme-api` repository. This repository has its own npm dependencies and lockfile and builds without the API checkout.

## Setup

Use Node.js 22.12 or newer. Run all commands from this repository's root.

```sh
npm ci
cp .env.example .env
npm run dev
```

Set `VITE_API_BASE_URL` in `.env`. Authentication uses API-owned RS256 access and refresh tokens with Bearer requests; no provider keys or browser SDK are required. Run `supreme-api` separately and configure its `CORS_ORIGIN` to allow this frontend. Default local URLs are http://localhost:5173 for the app and http://localhost:3000 for the API.

## Commands

Local quality checks use `just check`; `just` lists the `check` and `app` groups. See [local checks and explicit releases](docs/operations/local-ci.md) for setup, browser prerequisites and production release commands. GitHub retains manual production deployment only.

- `npm run dev`: Vite development server.
- `npm run build`: TypeScript check and production build in `dist/`.
- `npm run preview`: preview the production build.
- `npm run typecheck`: TypeScript checks.
- `npm test`: browser transport unit tests.
- `npm run test:e2e`: browser workflow tests using mocked API responses. Uses installed Edge on Windows; install Playwright Chromium on other platforms.
- `npm run contract:generate`: regenerate types from the committed contract snapshot.

The canonical contract belongs to `supreme-api`. With both repositories checked out side by side, refresh the app's snapshot and generated types with:

```sh
npm run contract:generate -- ../supreme-api/contracts/supremeservices.yaml
```

Commit the snapshot and generated types together. The `@supreme/api-client` imports resolve to the local typed transport in `src/shared/api`; they require no private npm package or cross-repository workspace link.

Keep feature modules, small composed components, existing permission checks and typed transport. Preserve DRY, KISS, YAGNI and narrow interfaces. Authentication and database authorization remain server-owned.

Configure static hosting to serve `index.html` for application routes such as `/sales`, `/catalogue` and `/profile`. Browser tests mock backend responses and do not verify a live deployment.

## Customers and payments

The Customers screen at /customers manages customer details, receivable statements, opening balances and payments. Debit entries open their linked sale invoice; manual opening balances show entry details. Unknown posting outcomes retain the original payload across reloads for safe retries. Customer and shopkeeper contacts share the API's accounts table with a CUSTOMER/SHOPKEEPER kind; filtered views and separate ledger tables retain their financial workflows. The shared contact form requires customer address with optional shop name, and shopkeeper shop name with optional address; both require person name and contact number. Authentication credentials remain in auth_accounts.

LPG amount entry preserves the entered amount to two decimal places. The API derives stock quantity to three decimal places using the current daily rate; quantity-only sales retain normal line rounding.

LPG rates are managed on the Dashboard. The welcome shortcut publishes a rate in a modal, and the rate card offers same-day editing and publication history according to pricing permissions. Pricing staff can open this Dashboard without access to administrator financial figures. Legacy `/pricing` links redirect to the Dashboard; rate history remains available separately.

## Password recovery

Login's Remember me option stores access and refresh tokens in localStorage; otherwise sessionStorage is used. Expired access tokens are refreshed once before retrying a request. Ordinary logout clears browser credentials; account-wide logout and password changes invalidate previous token pairs.

Forgot password requests an email without revealing whether an account exists. The API sends a private single-use token link when authentication email delivery is enabled. The browser removes the fragment after opening the form; reloading then requires opening the private link again. Passwords require 15 to 128 characters and matching confirmation. Reset and password changes invalidate sessions.

Static hosting must serve the app for recovery and administrator setup routes. Browser tests mock the owned API. Verify real email delivery, HTTPS Bearer requests, token refresh, expired links and password changes on the deployed application.

Dashboard figures refresh automatically every five seconds while the page is visible, and immediately on returning to the tab or reconnecting. Retail and supply totals use the existing authorized dashboard API. Background failures retain the last figures and retry; authorization failures clear the figures and stop automatic requests. This is periodic refresh, not a push subscription.

## Local browser checks

Run the complete quality pipeline with `just check`, or both Playwright suites with `just check browser`. This runs every test from the former three GitHub shards plus the local authentication suite. No tests are skipped. `just check auth` runs only authentication. Local runs keep one browser worker and retain failure artifacts under test-results/.

Use installed Edge on Windows. On other platforms install browsers and operating-system dependencies with `npm exec -- playwright install --with-deps chromium`. See [local checks and explicit releases](docs/operations/local-ci.md). GitHub retains only the manual production deployment workflow.
