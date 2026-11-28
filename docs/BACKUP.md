# النسخ الاحتياطي والاسترجاع (مهمة ٢)

> **قاعدة ثابتة (CLAUDE.md v2.2): مفيش R2 ولا أي خدمة مدفوعة أو محتاجة كارت.** النسخ الأساسي = **D1 Time Travel** (مجاني ومفعّل تلقائي على كل قاعدة D1).

## ١. الأساسي: D1 Time Travel
- بيسمح باسترجاع القاعدة لأي لحظة في **آخر ٣٠ يوم** (الخطة المجانية).
- مفيش حاجة تتفعل ولا كود يتكتب: كل كتابة في D1 متسجلة عند Cloudflare.
- الاسترجاع بيرجّع **القاعدة كلها** للحظة دي (مش جدول واحد). أي كتابة بعد اللحظة بتضيع — عشان كده:
  1. اكتب اللحظة بالظبط (توقيت UTC) قبل أي حاجة.
  2. جرّب على staging الأول لو ينفع.
  3. على production: بقرار المالك بس، وبعد ما توقف الشغل على السيستم.

```bash
# اللحظة الحالية (bookmark)
npx wrangler d1 time-travel info wahy-staging --env staging
# bookmark للحظة معينة (UTC)
npx wrangler d1 time-travel info wahy-staging --env staging --timestamp=2026-12-01T10:00:00Z
# الاسترجاع
npx wrangler d1 time-travel restore wahy-staging --env staging --timestamp=2026-12-01T10:00:00Z
#   أو: --bookmark=<bookmark>
```
الـ restore بيطلع bookmark «قبل الاسترجاع» — احفظه: بيه تقدر ترجع في الاسترجاع نفسه لو كان غلط.

## ٢. خطوة التحقق المكتوبة (معيار التمام) — staging بس

> ⚠️ **لسه متشغلتش على staging.** staging مش متنشر لسه؛ أول تشغيل وتسجيل نتيجته مطلوبين قبل أي نشر (TASKS.md مهمة ٢).
الهدف: نثبت إن استرجاع لحظة معينة بيشتغل فعلًا، مش بس إن الأمر موجود.

**الأوتوماتيك:** `scripts/verify-restore-staging.sh` (مكتوب فيه `wahy-staging` و`--env staging` ثابتين — ميشتغلش على production).

**الخطوات (نفس اللي السكريبت بيعملها، لو هتعملها بإيدك):**
1. اقرا قيمة العلامة `system.backup.restore_check` من `settings` ← **قبل**.
2. خد bookmark للحظة دي: `npx wrangler d1 time-travel info wahy-staging --env staging --json`.
3. اكتب قيمة جديدة معروفة في العلامة (`restore-check-<وقت>`) + سطر audit (`actor = cli:restore-check`).
4. اتأكد إن القيمة الجديدة اتكتبت.
5. استرجع: `npx wrangler d1 time-travel restore wahy-staging --env staging --bookmark=<من خطوة ٢>`.
6. اقرا العلامة تاني ← **لازم = قبل**. لو كده: الاسترجاع شغال ✅. لو لأ: ❌ وقّف وبلّغ.

**المتطلبات:** staging متنشر و`database_id` متحط في `wrangler.toml` (DEPLOY.md)، و`npx wrangler login` على جهاز المالك.

### سجل التشغيل (اختبار شهري — CLAUDE.md §١١)
| التاريخ (القاهرة) | مين | bookmark | النتيجة | ملاحظات |
|---|---|---|---|---|
| _لسه متشغلتش على staging_ | | | | |

## ٣. export لـ Google Drive بتاع المالك (T02-07)
<!-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it -->
<!-- reviewed by ChatGPT and Gemini only, not an independent human review -->
- **الحالة: متنفذ (staging/production بس، ومقفول لحد ما الربط يتظبط).** الـ Cron اليومي بيصفّي job `backup.driveExport` بس لو `BACKUP_DRIVE_ENABLED='true'` وأسرار الـ OAuth والفولدر متظبطين؛ غير كده بيسجّل «not configured» ومبيعملش حاجة.
- **الشكل:** ملف `.sql` واحد يوميًّا (`wahy-backup-YYYY-MM-DD.sql`) فيه `INSERT` لكل صف في كل جدول بيانات، بيترفع resumable على فولدر المالك. الجداول المستبعدة (مش بيانات ولاد ولا مالية): مخازن أسرار الخدمات الخارجية (`integration_credentials`)، الجلسات والتوكنات (`user_sessions`, `api_tokens`)، سجلات الدخول والبنية التحتية (`login_attempts`, `tx_guards`, `jobs`, `events`, `event_handlers_done`, `audit_log`, `audit_redactions`, `notification_queue`)، ونسخ الجداول المؤقتة بتاعة الـ migrations.
- **التقسيم:** كل دفعة بتقرأ صفحات ١٠٠ صف لحد ما يتكوّن chunk كامل (مضاعف ٢٥٦ KiB زي ما Drive بيشترط)، وبتتكتب علامة التقدم (cursor) في نفس الـ batch زي باقي الـ jobs — الاتقطاع بيكمّل من مكانه.
- **التسجيل:** كل export مكتمل بينزل صف في `backup_exports` (اليوم، اسم الملف، معرف الملف في Drive، عدد الجداول والصفوف والبايتات) + سطر في `audit_log`. الأسرار في `wrangler secret` بس، والرفع من `src/integrations/google-drive.ts` بس، وفشل Drive بيخلي الـ job يعيد المحاولة برسالة خطأ عامة من غير أي سر فيها.
- TODO(المالك): إنشاء مشروع Google Cloud، تفعيل Drive API، عمل OAuth client، توليد refresh token بصلاحية `drive.file`، وتحديد الفولدر — بعدها تتظبط الأسرار و`BACKUP_DRIVE_ENABLED` (شوف DEPLOY.md).

## ٤. اللي مش موجود (عن قصد)
- مفيش R2، ولا أي تخزين ملفات مدفوع، ولا نسخ لخدمة خارجية دلوقتي.
