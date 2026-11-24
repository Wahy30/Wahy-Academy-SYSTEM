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

## ٣. R2 (bucket خاص — مش public)
```bash
npx wrangler r2 bucket create wahy-files-staging
npx wrangler r2 bucket create wahy-files-production
```
ممكن R2 يطلب تفعيله من الداشبورد أول مرة (فيه خطوة كارت، والاستخدام جوه 10GB مجاني). **ماتفعّلش public access.**

## ٤. الـ Worker (API)
```bash
npm run deploy:api:staging
curl https://wahy-api-staging.<your-subdomain>.workers.dev/api/health
```
المفروض يرجع `{"ok":true,"env":"staging",...}` — ده معيار «بيقرا ويكتب في D1».

## ٥. Pages (الواجهة)
- Cloudflare → Workers & Pages → Create → Pages → اربط الـ repo (أو `npx wrangler pages deploy dist` بعد `npm run build:web`).
- Build command: `npm run build:web` · Output: `dist` · Node 22.
- Environment variable للـ staging: `VITE_API_BASE` = رابط الـ Worker بتاع staging (لحد ما نحسم البند المفتوح تحت).

## ٦. Secrets
**مفيش secrets مطلوبة لمهمة ٠.** لما تيجي (مهمة ١/٢ وبعدها) بتتحط بـ:
```bash
npx wrangler secret put <NAME> --env staging
```
ممنوع في الكود أو `wrangler.toml` أو D1 أو git. للتطوير المحلي استخدم `.dev.vars` (متجاهل في git).

## بنود مفتوحة (TODO)
- **دومين الـ API:** الواجهة والـ API على نفس الدومين (Worker route على `/api/*`) ولا subdomain؟ ده بيأثر على كوكي `SameSite=Lax` (مهمة ٢) وCORS. لحد القرار: `VITE_API_BASE`.
- **Cron triggers** (`*/5 * * * *` و `0 3 * * *`) بتتضاف في مهمة ١.
- **`/api/health`** مفتوح من غير auth ومبيكتبش غير صف واحد ثابت في `settings`. يتراجع مع RBAC في مهمة ١.
