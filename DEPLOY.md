# DEPLOY — نشر staging (مهمة ٠)

> مفيش أي نشر اتعمل ولا حساب Cloudflare اتلمس. ده اللي المالك محتاج يعمله بنفسه. كله على الخطة المجانية.

## ١. الحساب
1. حساب Cloudflare (نفس حساب الداشبورد الشغال حسب CLAUDE.md §٥).
2. على جهازك: `npm install` ثم `npx wrangler login`.

## ٢. D1 (قاعدة بيانات لكل بيئة)
```bash
npx wrangler d1 create wahy-staging
npx wrangler d1 create wahy-production   # دلوقتي أو بعدين — ممنوع تجربة عليها
```
- انسخ `database_id` اللي هيطلع وحطه مكان `REPLACE_WITH_STAGING_D1_ID` (و`REPLACE_WITH_PRODUCTION_D1_ID`) في `wrangler.toml`. الـ id مش سر، عادي يتكتب في git.
- طبّق الـ migration: `npm run db:migrate:staging`

## ٣. النسخ الاحتياطي (من غير R2)
**قاعدة ثابتة (CLAUDE.md v2.2): ممنوع R2 أو أي خدمة مدفوعة أو محتاجة كارت لحد قرار المالك.** السيستم مبيعتمدش على R2 في أي حاجة.
- **النسخ الأساسي = D1 Time Travel** (مجاني ومفعّل تلقائي على كل قاعدة D1): استرجاع لأي لحظة في آخر ٣٠ يوم.
  ```bash
  npx wrangler d1 time-travel info wahy-staging --env staging
  npx wrangler d1 time-travel restore wahy-staging --env staging --timestamp=<ISO-8601>
  ```
- **export لـ Google Drive بتاع المالك:** بعدين (TODO — مهمة النسخ في مهمة ٢ هتتعدل للطريقة دي بدل R2).

## ٤. الـ Worker (API)
```bash
npm run deploy:api:staging
curl https://wahy-api-staging.<your-subdomain>.workers.dev/api/health
```
المفروض يرجع `{"ok":true,"env":"staging"}` (قراءة بس). فحص الكتابة في D1 بقى `POST /api/system/health-check` للمالك والإدارة (بعد الدخول — مهمة ٢).

## ٥. Pages (الواجهة)
- Cloudflare → Workers & Pages → Create → Pages → اربط الـ repo (أو `npx wrangler pages deploy dist` بعد `npm run build:web`).
- Build command: `npm run build:web` · Output: `dist` · Node 22.
- **قرار المالك: الـ API على نفس الدومين** (`/api` same-origin): Worker route على `<domain>/api/*` لنفس دومين الـ Pages. مفيش CORS، والكوكي `__Host-` + `HttpOnly; Secure; SameSite=Lax`.

## ٦. Secrets
**مفيش secrets مطلوبة لمهمة ٠.** لما تيجي (مهمة ١/٢ وبعدها) بتتحط بـ:
```bash
npx wrangler secret put <NAME> --env staging
```
ممنوع في الكود أو `wrangler.toml` أو D1 أو git. للتطوير المحلي استخدم `.dev.vars` (متجاهل في git).

## الـ Cron
`wrangler.toml` فيه الاتنين بس لكل بيئة: `*/5 * * * *` (outbox + jobs) و `0 3 * * *` (اليومي). بيشتغلوا تلقائي بعد `deploy` — مجانًا.

## بنود مفتوحة (TODO)
- ربط Worker route `/api/*` على دومين الـ Pages (بيتعمل وقت النشر على staging — D1 وsecrets بس).
- export النسخة الاحتياطية لـ Google Drive (بعدين).
