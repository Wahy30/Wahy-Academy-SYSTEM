# DEPLOY — النشر (مهمة ٠)

## الحالة الحالية (١ ديسمبر ٢٠٢٦)
**الإنتاج شغال**، كله على الخطة المجانية:
- الواجهة: Cloudflare Pages اسمه `wahy-ui` على الدومين المخصص **https://system.wahyacademy.online** (بيفتح صفحة الدخول). **مش مربوط بـ git**: بيتنشر بـ `npm run build:web` ثم `npx wrangler pages deploy dist --project-name wahy-ui --branch main` (آخر نشر ١ ديسمبر ٢٠٢٦ من `b1c6376`).
- الـ API: Worker اسمه `wahy-api-production` (آخر نشر ١ ديسمبر ٢٠٢٦ من `main` عند `b1c6376`)، same-origin على `/api/*`. `GET /api/health` بيرجع `ok`.
- قاعدة البيانات: D1 اسمها `wahy-production`، وفيها بيانات حقيقية. **ممنوع أي تجربة عليها**. أي migration جديدة على staging الأول، وبعدين production بموافقة أحمد.

**بنود كانت مكتوبة «قبل أي نشر» ولسه مش متسجل إنها خلصت:** قياس CPU طلب الدخول (PBKDF2) بالأرقام الفعلية، وأول تشغيل لـ `scripts/verify-restore-staging.sh` (TASKS.md مهمة ٢). 

**آخر migration مطبقة:** `0092_teacher_default_join_url.sql` على **staging و production الاتنين** (اتطبقت ١ ديسمبر ٢٠٢٦ بالترتيب: staging الأول، اتأكدنا من العمودين `lessons.join_url` و`teachers.default_join_url`، وبعدين production). `wrangler d1 migrations list` على الاتنين: مفيش حاجة معلقة.
**نُشر في ١ ديسمبر ٢٠٢٦ (فوق اللي قبله):** لينك الحصة (`ابدأ الدرس`، migrations 0091 و0092 وقرارات اللينك)، لوحة المالك الكثيفة، ألوان Stitch، تبويبات الإعدادات حسب الدور. تحقق بعد النشر: `/`، `/login`، `/api/health` بيرجعوا 200 والـ bundle المنشور هو نفس بناء `main`. دخول فعلي على production ولوحة التحكم **متفحصوش** في الجولة دي.
**النشر بالـ CLI:** `npm run db:migrate:staging` ← تحقق ← `npm run db:migrate:production` ← `npm run deploy:api:production` ← بناء ونشر Pages (فوق). محتاج `CLOUDFLARE_API_TOKEN`.

الخطوات اللي تحت مرجع لإعادة الإعداد أو لـ staging. أي migration على production بعد تحقق staging وبموافقة المالك.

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

## ٧. أول مالك (مرة واحدة)
```bash
npm run db:migrate:staging
node scripts/create-owner.mjs --name "<الاسم>" --username <username> > owner.sql   # بيسأل عن كلمة السر من غير ما تظهر
npx wrangler d1 execute wahy-staging --env staging --remote --file owner.sql
```
بعدها امسح `owner.sql` من جهازك. أول دخول من الواجهة بيطلب تفعيل الـ 2FA (إجباري للمالك). باقي المستخدمين من شاشة «المستخدمين».

## ٨. الدخول — حاجات معروفة قبل النشر
- **قياس الـ CPU (اتقاس جزئيًا على staging ٢٨ نوفمبر ٢٠٢٦):** ٢٠ طلب دخول متتالي على staging رجعوا كلهم 200 (متوسط زمن الطلب ~٢١٠ms من الخارج، أقصاه ~٢٩٠ms) ومفيش خطأ تجاوز CPU. ده زمن حائط مش CPU فعلي؛ رقم الـ CPU الفعلي محتاج صلاحية Analytics للتوكن، لسه مش متقاس. الشرط الأصلي: كلمات السر PBKDF2 بـ 100,000 iteration (أقصى حد workerd). لازم يتقاس على staging إن طلب الدخول جوه حد الـ CPU في الخطة المجانية (~10ms) **قبل أي نشر على production**.
- **قفل الحساب (tradeoff معروف):** بعد ٥ محاولات غلط على نفس اليوزر في ٥ دقايق الحساب بيتقفل ٥ دقايق (قرار أحمد ٢٨ نوفمبر ٢٠٢٦ — كان ١٥ دقيقة قبلها). معناه إن أي حد يعرف اسم المستخدم يقدر يقفله (حتى المالك) لمدة ٥ دقايق بتكرار المحاولات. **الحل لو حصل: استنى ٥ دقايق.** السلوك مقصود ومش هيتغير من غير قرار.
- **الـ IP:** الـ rate limit بيعتمد على هيدر `CF-Connecting-IP` اللي Cloudflare بيحطه دايمًا.

## الـ Cron
`wrangler.toml` فيه الاتنين بس لكل بيئة: `*/5 * * * *` (outbox + jobs) و `0 3 * * *` (اليومي). بيشتغلوا تلقائي بعد `deploy` — مجانًا.

## بنود مفتوحة (TODO)
- ~~ربط Worker route `/api/*` على دومين الـ Pages~~ **اتعمل على production** (`system.wahyacademy.online/api/health` بيرد).
- export النسخة الاحتياطية لـ Google Drive (بعدين).
- أول تشغيل لـ `scripts/verify-restore-staging.sh` وتسجيل النتيجة في docs/BACKUP.md (staging متنشر دلوقتي، فالتشغيل ممكن).
- قياس CPU الفعلي لطلب الدخول (PBKDF2) من Analytics (فوق في §٨).

## المرحلة ٣ — ميتا CAPI والجماهير (migration 0089، متطبقة على production)
- `npm run db:migrate:staging` (وبعد موافقة أحمد production). مفيش secret جديد: الربط من **الإعدادات ← ميتا — إرسال التحويلات** (قاعدة v2.3)، مشفر بـ `INTEGRATION_ENC_KEY`.
- المطلوب من Business Manager: System User token فيه `ads_management`، رقم الـ Dataset (Pixel)، WhatsApp Business Account ID، وجمهورين Customer list فاضيين (اللي دفعوا / الحاليين).
- أول تشغيل: حط **Test event code** من Events Manager ← فعّل الإرسال ← اتأكد إن الأحداث ظهرت في Test Events ← امسح الكود للتشغيل الفعلي.
- الإرسال بيحصل من الـ Cron كل ٥ دقايق (مش جوه أي طلب). فشل نهائي ← مهمة تنبيه للإدارة + زرار «إعادة إرسال الفاشل».
- تقرير الإعلانات: **التقارير ← الإعلانات (ميتا)**. الصرف لكل حملة/إعلان محتاج صفوف ad_spend_daily بمستوى الحملة أو الإعلان (CSV أو سحب بمستوى الإعلان) — السحب اليومي الحالي بمستوى الحساب بس.

## المرحلة ٤ — لينكات الدفع والإيميل والبوابة (migration 0090، متطبقة على production)
- `npm run db:migrate:staging` (وبعد موافقة أحمد production). **مفيش secret جديد**: PayPal و Gmail بيتربطوا من **الإعدادات** (قاعدة v2.3)، مشفرين بـ `INTEGRATION_ENC_KEY`.
- PayPal: من developer.paypal.com اعمل App ← Client ID و Secret ← الإعدادات ← «لينكات الدفع» ← ابدأ بـ Sandbox ← «اختبر الاتصال» ← فعّل. الدفع المؤكد بيظهر في «طلبات الدفع» ومحتاج تأكيد الإدارة.
- Gmail (الحساب: admin@wahyacademy.online): نفس مشروع Google Cloud بتاع النسخ الاحتياطي ← فعّل Gmail API ← OAuth client (Web) بنفس redirect URI ← الإعدادات ← «الإيميل» ← اربط Gmail ← «ابعت إيميل تجربة».
- كل الأتمتة مقفولة افتراضيًا (الإعدادات ← المحادثات والمتابعة / التكاملات). **بوابة ولي الأمر متتفتحش قبل المراجعة القانونية** لسياسة الخصوصية.
- الصفحات العامة `/unsubscribe` و `/portal` بتشتغل من نفس الـ SPA (Pages بيرجّع index.html).
