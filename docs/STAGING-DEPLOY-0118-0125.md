# Staging deploy plan: migrations 0118 to 0125 (prepared, NOT run)

Staging only. Needs a fresh explicit GO from the coordinator for this deploy. No production. No merge to main.

## Before (read-only)
1. CI green on the exact tip (run on that commit), clean working tree at that tip.
2. Record the D1 Time Travel bookmark (read-only) and write it in the deploy note with the UTC time:
   `npx wrangler d1 time-travel info wahy-staging --env staging`
3. Confirm 0118 to 0125 are not in staging's d1_migrations: `npx wrangler d1 migrations list DB --remote --env staging`.
4. Confirm SUPPRESSION_PEPPER is NOT set (the keyed hash stays off). Setting it needs its own GO and an offline backup of the value first.

## Apply (after GO)
5. `npm run db:migrate:staging` (applies 0118 to 0125 in order). If the tool refuses because of hand-applied rows, **do not** insert `d1_migrations` rows by hand: that marks a migration applied without running it and leaves the environment missing columns. Instead check compatibility (does the code deployed there already need the new columns?) and fix the bookkeeping with the owner before retrying; never edit an applied migration.
6. Deploy the Worker and Pages from the clean tip only.

## Verify
7. 5xx watch for the first minutes (an invalid SUPPRESSION_PEPPER would 500 everything).
8. Smoke: login, families list, opt-out toggle (ads and messages), expenses drafts list, overdue screen on a phone, POST /billing/expenses draft flow with fake data.
9. Fail-closed outbound: with STAGING_OUTBOUND_ENABLED unset, Meta, Drive and email stay blocked.
10. Plan rows س1 (CPU on heavy routes) and س7 (CSP in a real browser) are measured here after the deploy.

## Rollback
11. `npx wrangler d1 time-travel restore wahy-staging --env staging --bookmark=<recorded bookmark>`. Save the "before restore" bookmark it prints. Redeploy the previous Worker version.
