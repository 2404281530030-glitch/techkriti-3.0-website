# Techkriti 3.0 deployment

This project retains the existing TanStack Start/Vite application. Preview and production must use separate Supabase projects and Razorpay environments.

1. Install Node 24 and Bun, then run `bun install --frozen-lockfile` and `bun test`.
2. For a local run, copy `.env.example` to a local `.env` and fill it with test values. Run `bun run dev`.
3. Configure the Vercel Preview environment from `.env.example`; add only the public Supabase URL/publishable key to the VITE variables. Keep the Supabase service-role key and all Razorpay secrets server-side.
4. Apply the Drizzle SQL migrations in sequence to the dedicated preview Supabase database, then verify public browsing, admin permissions and the test payment flow before any production migration. Migration 0002 sets the general pass to ₹149/up to three events without modifying existing orders or payments.
5. Deploy from a review branch to Vercel Preview. For a local production-format packaging check without deployment, use `NITRO_PRESET=vercel bun run build` in a POSIX shell.
6. Only after verifying the intended production project and preview checks, back up production data and apply the new migrations there. Keep test and live Razorpay keys, account redirects and databases isolated.

Set `RAZORPAY_MODE=test` with the test key pair for local development or a dedicated checkout staging deployment. Read-only review branches keep checkout and its webhook disabled even if keys are present. Set `RAZORPAY_MODE=live` and the live key pair only in the intended Vercel Production environment. Set a separate webhook signing secret per mode. Never reuse keys found in a shared ZIP; rotate them if the ZIP was distributed.

Provider docs: [TanStack Start hosting](https://tanstack.com/start/latest/docs/framework/react/guide/hosting), [Nitro on Vercel](https://nitro.build/deploy/providers/vercel).

## Pending checkout integration

0010 adds a service-only, time-bound seat reservation database layer. It does not alter real checkout yet. Before launch, bind each payment attempt to its reserved event set and amount, reconcile delayed captures after expiry without consuming another participant’s seat, and run verified end-to-end Razorpay test-mode checkout. Do not enable production checkout based on the isolated SQL tests alone.

0011 adds the database layer for individual general-pass checkout: reserve approved events, save a price/expiry, bind exactly one gateway order, and atomically claim seats for a matching captured payment. No events are opted in by default. Pending manual review is recorded for late, mismatched and extra captures; it never grants a seat or issues a refund. The legacy checkout and webhook remain unchanged. Before integration, prevent legacy and new creation paths from overlapping, route browser verification, refresh and signed webhooks through the same capture function for the new order, add authorized reconciliation/refund handling, and verify on isolated provider staging.

The SQL checks use an in-memory database and synthetic records only. With `@electric-sql/pglite` available locally, run `node scripts/test-checkout-db.mjs`. For a separately installed copy, set `PGLITE_TEST_ENTRY` to its absolute `dist/index.js` path.
