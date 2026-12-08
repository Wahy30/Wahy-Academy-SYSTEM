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

> ✅ اتشغلت على staging يوم ٢٨ نوفمبر ٢٠٢٦ (النتيجة في السجل تحت). لازم تتكرر شهريًا وقبل أي نشر على production.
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
| 2026-11-28 22:12 | المهندس (بتفويض المالك) | `00000000-000000e0-00005131-b041798a8c9fea1332187f8b600fe95e` | نجح: العلامة رجعت من `restore-check-20261128T201239Z` إلى `<none>` | staging بس (wahy-staging). البيانات تجريبية. مقترح من المهندس وChatGPT وGemini؛ المالك لسه ما شافهوش. |

## ٣. نسخة مشفرة على Google Drive بتاع المالك (قرار أحمد ٢٩ نوفمبر ٢٠٢٦)
- **بيتحكم فيها من الإعدادات:** «النسخ الاحتياطي التلقائي على Google Drive» (شغال/مقفول)، «النسخة كل كام يوم» (الافتراضي ١)، «عدد النسخ اللي تفضل» (الافتراضي ١٤، الأقدم بيروح سلة Drive). وزرار «اعمل نسخة دلوقتي».
- **إزاي بتشتغل:** الـ Cron اليومي بيحط job في `jobs`، والـ Cron كل ٥ دقايق بيرفع دفعة (لحد ٦٠٠ صف) في ملف. أول ملف فيه شكل القاعدة (الجداول والـ indexes والـ triggers)، والباقي فيه كل صفوف كل الجداول. الملفات في فولدر `wahy-backup-YYYY-MM-DD` جوه الفولدر اللي المالك اختاره. الرفع من `src/integrations/google-drive.ts` بس.
- **مشفرة دايمًا** (AES-GCM بمفتاح `BACKUP_ENC_KEY`). من غير المفتاح الملفات مبتتقريش، فلازم المالك يحفظ المفتاح مع كلمات السر بتاعته. لو المفتاح مش موجود السيستم مبيرفعش حاجة (fail closed).
- **مش لحظة واحدة بالظبط:** الدفعات بتتاخد على مدار وقت قصير. الاسترجاع للحظة معينة بالظبط = D1 Time Travel (فوق). نسخة Drive للطوارئ لو حصلت مشكلة في حساب Cloudflare نفسه.
- **الأسرار (wrangler secret بس، مش D1 ولا git):** `GDRIVE_CLIENT_ID`، `GDRIVE_CLIENT_SECRET`، `GDRIVE_REFRESH_TOKEN` (موافقة المالك مرة واحدة بصلاحية `drive.file` بس: السيستم يشوف الملفات اللي هو عملها بس)، `GDRIVE_FOLDER_ID`، `BACKUP_ENC_KEY` (٣٢ بايت base64url، مختلف عن مفاتيح التانيين).
- **الإعداد مرة واحدة (مجاني):** مشروع في Google Cloud Console ← تفعيل Google Drive API ← OAuth client من نوع Desktop ← موافقة المالك بحسابه وأخذ refresh token ← فولدر في Drive وأخذ الـ ID من اللينك ← `wrangler secret put` للخمسة.
- **الاسترجاع من Drive:** نزّل ملفات الفولدر، وبعدين:
  ```bash
  BACKUP_ENC_KEY=<المفتاح> node scripts/drive-backup-restore.mjs <الفولدر> > restore.sql
  npx wrangler d1 create wahy-restore-<التاريخ>          # قاعدة جديدة فاضية، مش القاعدة الشغالة
  npx wrangler d1 execute wahy-restore-<التاريخ> --remote --file=restore.sql
  ```
  الـ script بيعمل الجداول، وبعدين الصفوف، وبعدين الـ indexes والـ triggers. لو جزء ناقص بيقف ومبيطلعش SQL ناقص.
- **التيستات:** `test/drive-backup.test.ts` (Google متمثل في الذاكرة) والـ script اتجرب محليًا على قاعدة SQLite صغيرة.

## ٤. تمرين استرجاع محلي (بيتكرر قبل أي نشر)

`scripts/verify-restore-local.sh` — بيشتغل على القاعدة المحلية بس، ومحتاج `npx wrangler d1 migrations apply DB --local` قبلها مرة.

1. `npx wrangler d1 export DB --local --output dump.sql` — نسخة كاملة (شكل + صفوف).
2. استرجاع الـdump في ملف SQLite فاضي (python3) بـ`foreign_keys=OFF` وقت التحميل، وبعدها `PRAGMA foreign_key_check` و`PRAGMA integrity_check`.
3. مقارنة الأصل بالمسترجع: عدد الجداول والـtriggers والـviews والفهارس، **وصفوف كل جدول**، وقايمة `d1_migrations`.
4. الحكم: ✅ لو كل ده متطابق.

**نتيجة التشغيل ٨ ديسمبر ٢٠٢٦ (شجرة الستيدج `5f324705` + ميجريشن 0205):** 148 جدول · 660 trigger · 43 view · 526 فهرس · 200/200 migration · صفوف 147 جدول متطابقة · `foreign_key_check` نضيف · `integrity_check` ok.

**عيب معروف في التصدير الأصلي (متصلحش عن قصد — مش جزء من النشر):** `wrangler d1 export` بيكتب صفوف الجدول ورا تعريفه على طول، فصفوف `audit_log` بتتكتب قبل ما جدول `audit_redactions` (اللي فيه FK عليه) يتعمل — و`wrangler d1 execute --file` بيرفض الـdump الكامل بـ`no such table: main.audit_redactions`. عشان كده الاسترجاع في التمرين بيحمّل بـFK مقفول وبعدها بيتحقق. الـTime Travel مش متأثر (استرجاع من جهة Cloudflare)، ومسار Drive بيبني الـSQL بترتيبه الصح من `scripts/drive-backup-restore.mjs`.

## ٥. اللي مش موجود (عن قصد)
- مفيش R2 ولا أي تخزين ملفات مدفوع. النسخة الخارجية الوحيدة هي Drive بتاع المالك (مجاني).
