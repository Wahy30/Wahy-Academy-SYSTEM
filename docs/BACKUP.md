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

## ٣. export لـ Google Drive بتاع المالك — بعدين (placeholder)
- **مش متنفذ دلوقتي.** بيتضاف لما المالك يجهز الحساب ويقرر (TASKS.md مهمة ٢).
- الشكل المقترح لما ييجي (للنقاش، مش قرار): job في جدول `jobs` بيقسم الـ export دفعات (٥٠–١٠٠ صف) على Cron اليومي، والرفع من `src/integrations/` بس، والتوكن في `wrangler secret`. كل export يتسجل في `audit_log` (مين، إيه، إمتى).
- TODO(المالك): حساب Google Drive، الفولدر، وهل الـ export مشفر.

## ٤. اللي مش موجود (عن قصد)
- مفيش R2، ولا أي تخزين ملفات مدفوع، ولا نسخ لخدمة خارجية دلوقتي.
