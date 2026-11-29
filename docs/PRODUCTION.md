# Production (29 Nov 2026, Ahmed's go: "system للحقيقي")

| Part | Production | Staging |
|---|---|---|
| Address | https://system.wahyacademy.online | https://staging.wahyacademy.online |
| Pages project | `wahy-ui` (service binding `API` → `wahy-api-production`) | `wahy-staging-ui` (→ `wahy-api-staging`) |
| Worker | `wahy-api-production` (APP_ENV=production, workers.dev off, crons `*/5 * * * *` + `0 3 * * *`) | `wahy-api-staging` |
| D1 | `wahy-production` `2cb0936b-54a7-41f8-a921-c12e26b0d8de` | `wahy-staging` `40358dfe-1883-4c31-8efb-7e2d55920102` |

- DNS is at Hostinger: `system` and `staging` are CNAMEs to the two `*.pages.dev` hosts.
- D1 was created empty and initialised with migrations 0001–0085 (one import, recorded in `d1_migrations`) plus the 12 real USD prices from Ahmed's list (`created_by='seed:production-real-prices'`). Prices are **unconfirmed**: production refuses to issue invoices until the owner confirms each price in the prices screen (T09-02).
- No staging/test data was copied. The only row copied is the owner account `ahmed` (same password hash as staging); 2FA was cleared, so it is enrolled again on first login (production has its own `TOTP_ENC_KEY`).
- Secrets were generated randomly inside Cloudflare and never left it: `TOTP_ENC_KEY`, `INTEGRATION_ENC_KEY`, `BACKUP_ENC_KEY` (all different from staging). Google Drive is linked from Settings → النسخ الاحتياطي (owner only, 30 Nov): paste the Google OAuth client once, press link, approve; the link is stored encrypted in `drive_credentials` (migration 0086, applied to staging and production). `GDRIVE_*` secrets still override it if all four are set.
- Meta live read is on (29 Nov): `META_GRAPH_VERSION=v24.0`, `META_CONVERSATION_ACTION=onsite_conversion.messaging_conversation_started_7d`, `META_LEAD_ACTION=lead` (same action types as the old dashboard), `META_ACTION_ATTRIBUTION_WINDOWS=7d_click,1d_view`, `META_ACTION_REPORT_TIME=impression` (Meta's defaults; the old dashboard sent none). `META_LIVE_PULL_ENABLED` stays off until the owner's connection test passes.
- Not enabled on production: Meta daily pull (`META_LIVE_PULL_ENABLED`), the historical old-chats import (staging only by design), automatic follow-up contact tasks (O16, needs owner approval), refunds (`finance.refunds_enabled`).
- Worker bundle = staging bundle `c1a8d03…` (commit 8e2f38b), identical etag.
