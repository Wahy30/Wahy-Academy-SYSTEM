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
- **خطوة التحقق من الاسترجاع على staging والتفاصيل كلها:** [`docs/BACKUP.md`](docs/BACKUP.md) (`scripts/verify-restore-staging.sh`).
- **export لـ Google Drive بتاع المالك:** بعدين (placeholder موثق في docs/BACKUP.md).

## ٤. الـ Worker (API)
```bash
npm run deploy:api:staging
curl https://wahy-api-staging.<your-subdomain>.workers.dev/api/health
```
<!-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it -->
المفروض يرجع `{"ok":true}` (قراءة بس). المالك والإدارة بجلسة كاملة بيشوفوا `env` كمان. فحص الكتابة في D1 والتفاصيل التشغيلية في `POST /api/system/health-check` للمالك والإدارة (بعد الدخول — مهمة ٢).

## ٥. Pages (الواجهة)
- Cloudflare → Workers & Pages → Create → Pages → اربط الـ repo (أو `npx wrangler pages deploy dist` بعد `npm run build:web`).
- Build command: `npm run build:web` · Output: `dist` · Node 22.
- **قرار المالك: الـ API على نفس الدومين** (`/api` same-origin): Worker route على `<domain>/api/*` لنفس دومين الـ Pages. مفيش CORS، والكوكي `__Host-` + `HttpOnly; Secure; SameSite=Lax`.

## ٦. Secrets
بتتحط بـ `npx wrangler secret put <NAME> --env staging` (وبعدين `--env production` بقيمة **مختلفة**).
ممنوع في الكود أو `wrangler.toml` أو D1 أو git. للتطوير المحلي: انسخ `.dev.vars.example` لـ `.dev.vars` (متجاهل في git).

| الاسم | لزمته | التوليد |
|---|---|---|
| `TOTP_ENC_KEY` | تشفير أسرار الـ 2FA (AES-GCM). **لو ضاع، كل الـ 2FA لازم يتعمل تاني** — احفظه في مكان آمن برّا السيستم. من غيره المالك والإدارة ميقدروش يدخلوا (fail closed). | `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
<!-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it -->
| `GOOGLE_OAUTH_CLIENT_ID` | backup الـ Drive (T02-07). Client ID بتاع OAuth client في Google Cloud بتاع المالك. | Google Cloud Console → Credentials → OAuth client (Web) |
| `GOOGLE_OAUTH_CLIENT_SECRET` | سر الـ OAuth client ده. | نفس الشاشة |
| `GOOGLE_OAUTH_REFRESH_TOKEN` | refresh token بصلاحية `drive.file` بس، متولد من حساب المالك. | OAuth playground/سكربت بصلاحية `https://www.googleapis.com/auth/drive.file` |
| `GOOGLE_DRIVE_FOLDER_ID` | فولدر الـ backups في Drive المالك. | آخر جزء في رابط الفولدر |
و`BACKUP_DRIVE_ENABLED='true'` بتتحط كـ var (مش secret) في `wrangler.toml` لكل بيئة وقت التفعيل. من غيرهم الـ export مقفول (BACKUP.md §٣).

## ٧. أول مالك (مرة واحدة)
```bash
npm run db:migrate:staging
node scripts/create-owner.mjs --name "<الاسم>" --username <username> > owner.sql   # بيسأل عن كلمة السر من غير ما تظهر
npx wrangler d1 execute wahy-staging --env staging --remote --file owner.sql
```
بعدها امسح `owner.sql` من جهازك. أول دخول من الواجهة بيطلب تفعيل الـ 2FA (إجباري للمالك). باقي المستخدمين من شاشة «المستخدمين».

## ٨. الدخول — حاجات معروفة قبل النشر
- **قياس الـ CPU (لسه مطلوب):** كلمات السر PBKDF2 بـ 100,000 iteration (أقصى حد workerd). لازم يتقاس على staging إن طلب الدخول جوه حد الـ CPU في الخطة المجانية (~10ms) **قبل أي نشر على production**.
- **قفل الحساب (tradeoff معروف):** بعد ٥ محاولات غلط على نفس اليوزر في ٥ دقايق الحساب بيتقفل ٥ دقايق (قرار أحمد ٢٨ نوفمبر ٢٠٢٦ — كان ١٥ دقيقة قبلها). معناه إن أي حد يعرف اسم المستخدم يقدر يقفله (حتى المالك) لمدة ٥ دقايق بتكرار المحاولات. **الحل لو حصل: استنى ٥ دقايق.** السلوك مقصود ومش هيتغير من غير قرار.
- **الـ IP:** الـ rate limit بيعتمد على هيدر `CF-Connecting-IP` اللي Cloudflare بيحطه دايمًا.

## الـ Cron
`wrangler.toml` فيه الاتنين بس لكل بيئة: `*/5 * * * *` (outbox + jobs) و `0 3 * * *` (اليومي). بيشتغلوا تلقائي بعد `deploy` — مجانًا.

## بنود مفتوحة (TODO)
- ربط Worker route `/api/*` على دومين الـ Pages (بيتعمل وقت النشر على staging — D1 وsecrets بس).
- export النسخة الاحتياطية لـ Google Drive (بعدين).
- أول تشغيل لـ `scripts/verify-restore-staging.sh` وتسجيل النتيجة في docs/BACKUP.md (محتاج staging متنشر).
