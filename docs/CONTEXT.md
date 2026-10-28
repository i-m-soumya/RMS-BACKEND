# RMS context (read this instead of exploring)

## Layout
- backend/  Express + Knex + MySQL 8 + Redis + Socket.IO (own git repo)
- console/  React + Vite admin/staff console (own git repo)
  - src/consoleApp.tsx, src/console/authApi.ts (API client),
    src/console/components/views/{platform,restaurant}/*
- client/   customer QR ordering app (own git repo)
- landing/  static Astro site
- Root docs/ is outside all repos; project docs live in backend/docs/.

## Commands (run from backend/ unless noted)
- npm test  -> resets disposable DB, loads schema baseline, migrates, seeds,
  runs node --test src/tests/*.test.js serially
- Run one file: set the same test env as scripts/test.js and run
  node --test src/tests/<file>.test.js
- npm run openapi:generate / openapi:check (method + path coverage)
- npm run db:bootstrap (empty DB -> schema baseline + migrations)
- node scripts/api-smoke.js (needs server on PORT=3010 with test env; 157 cases)
- Console build: npm --prefix console run build; client build: in client/
- Test stack: docker-compose.test.yml at repo root; MySQL 127.0.0.1:3307,
  Redis 127.0.0.1:6380, DB rms_test. Seed: scripts/test-seed.js
  (guards: NODE_ENV=test, localhost only). Never point anything at production.

## Rules
- Every restaurant-scoped query filters by restaurant_id (tenant isolation).
  Platform routes (platform_admin) are global by design.
- Money is computed on the server only, from billable lines only.
- Billable item statuses: confirmed, preparing, ready, served.
  NOT billable: pending, rejected, orders with status excluded_from_bill.
- Validation errors return 422 (shared validate middleware).
- Schema has CHECK constraints (notifications.type, staff_activity_log
  action/reference types, order/item statuses, payment methods); new values
  need a migration that alters the constraint.
- No new env vars except SMTP ones; other settings go in committed config.
- Do not open, print, stage or commit console/DEMO_CREDENTIALS.md.
- No copying of third-party/AGPL code. Own design only.
- Commit per step, per repo, small messages. Do not push.
- One full test run per step at the end; during work run only the test file
  you touched.

## Launch gate (v1)
Onboarding -> menu -> staff -> customer QR order -> waiter confirm -> chef
KDS -> sessions -> bill/amend/manual payment -> rating -> manual stock ->
platform console. Out: reservations, loyalty, refunds, split bill, payroll,
gateway collection, recipe auto-deduction.
