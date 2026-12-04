# ما ينقص السيستم — قائمة مرتبة بالأولوية

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

مرجع القراءة الأصلي: `pilot/impl-int-10-1` — `07f0248209a3dda9b6fcec95905769060edf0443`. مراجعة وثائق وكود ثابتة، ليست نتيجة تشغيل. أحمد (المستخدم، ليس مالكًا قانونيًا) يحسم اتجاه التنفيذ وترتيب العمل، ولا يُعتبر ذلك موافقة مالك قانونية أو محاسب أو مختص خصوصية. المال: reviewed by ChatGPT only, not an independent human review. بيانات وهمية فقط، والخطة المجانية فقط، ولا نشر أو تشغيل عن بُعد.

## ما ينقص السيستم

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

الترتيب مقترح حسب خطر فقد البيانات/الخصوصية والمال وتعطيل التشغيل، لا يعدّل ترتيب البناء في TASKS.md:3–5. P0 = مانع إطلاق حقيقي؛ P1 = مهم قبل تفعيل الميزة أو التشغيل اليومي؛ P2 = تطوير لاحق. «غير مثبت» يعني لا يوجد إثبات في هذا الـ SHA، وليس ادعاء أن أحدًا لم يجرّب خارجه. «يحتاج أحمد» يعني قرار أو تنسيق من أحمد، مع الرجوع للمالك القانوني/المختص عند الحاجة. لا نعتبر ملاحظات backlog القديمة عيوبًا حالية دون دليل حديث.

| الترتيب / الأولوية | النقص المثبت ومصدره | ليه مهم؟ / المطلوب | يحتاج أحمد؟ |
|---|---|---|---|
| 1 — P0 | **اختبار Cloudflare D1 الحقيقي وقياس الحدود غير مثبتين:** `wrangler.toml` — **تصحيح بتاريخ ٣ ديسمبر ٢٠٢٦:** الـ D1 IDs الحقيقية للـ staging والـ production متسجلة في الملف فعلاً (مش placeholders)؛ اللي لسه محتاج إثبات هو الاختبار الحقيقي على الخدمة نفسها مش وجود المعرّفات؛ `vitest.config.ts:6–24` اختبارات workerd/Miniflare محلية؛ `DEPLOY.md:14–15,57,65–67` و`TASKS.md:13–14,31–32,147` قياس CPU والتحقق على staging مطلوب. | تشغيل migrations والقراءة/الكتابة والمصالحة والـ Cron والـ CPU على staging معزول ببيانات وهمية؛ توثيق SHA ونتائج حدود free tier. الاختبار المحلي لا يثبت سلوك الخدمة البعيدة. | نعم: تنسيق إذن staging وحساب Cloudflare مع المسؤول، لا production. القياس نفسه تقني. |
| 2 — P0 | **الإخفاء خارج الجداول المحمية مباشرة:** `src/worker/audit-redaction.ts:182–215` تنظيف events/jobs/tasks مرتبط بالعثور على المراجع؛ `src/modules/families/service.ts:741–757,759–794,796–809` مراحل تنظيف منفصلة؛ `src/worker/personal-fields.ts:28–59` مطابقة مفاتيح لا كشف كل نص شخصي. `docs/OWNER-DECISIONS.md:753–775,791–801`. انظر [ANONYMIZE_TABLES.md](ANONYMIZE_TABLES.md) للحصر. | لا يكفي نجاح إخفاء الكارت لإثبات خلو النصوص القديمة/الأخطاء/الـ audit/النسخ؛ إثبات الاستكمال بعد retry وإعادة الإخفاء، حصر الحقول والمراجع، سياسة احتفاظ آمنة، مراجعة قانونية للبيانات الحساسة. | نعم للسياسة والاعتماد؛ التغطية والاختبارات هندسية. |
| 3 — P0 | **استرجاع D1 غير متحقق على staging (لسه مفتوح بتاريخ ٣ ديسمبر ٢٠٢٦):** `docs/BACKUP.md:24–44` سجل الاسترجاع فارغ، `TASKS.md:29–32`. | اختبار استرجاع وهمي في بيئة معزولة والتحقق من علامة الاسترجاع وسلامة الجداول؛ اختبار الاسترجاع ليس مجرد وجود Time Travel. لا استرجاع production. | نعم لإذن البيئة وتحديد المسؤول؛ اعتماد الاسترجاع الحقيقي للمالك. |
| 4 — P0 قبل تفعيل المحاسبة | **عمليات مالية latent (services بلا HTTP):** `src/modules/billing/module.ts:8–20` القائمة المسجلة لا تتضمن confirm للمصروفات، payroll-run، credit-note أو invoice-draft؛ `src/modules/billing/api.ts:9–34` يعرض الدفع والطلبات والقوائم وأسباب الرفض فقط. التفاصيل في الجدول التالي. | الخدمات موجودة، لكن لا يمكن اعتبار workflow من الواجهة متاحًا أو معتمدًا. ربطها يحتاج DTO محدود، صلاحيات، هوية حقيقية، version/idempotency، مصالحة واختبارات منع وتأكيد؛ لا API عام للـ journal أو التفاف على `ledgerAuth`. | نعم: تحديد نطاق/ترتيب التفعيل وموافقة مالك/محاسب قبل الإنتاج؛ التنفيذ تقني. |
| 5 — P0 قبل تفعيل المال | **إتاحة مصادر الدفتر والمصالحة قبل الإطلاق:** `docs/OWNER-DECISIONS.md:23,431` بوابة A05؛ `src/modules/billing/ledger-reconciliation.ts:25,38` خدمات المصالحة/backfill موجودة، لكنها ليست في قائمة billing routes أعلاه؛ `docs/INTEGRATION-HANDOFF.md:283–287` يحدد التكامل المطلوب. | كشف الفروق ورفض القيم غير الموثوقة، تأكيد كل مصدر منفردًا بعد اختبار فعلي، عدم تفعيل القيود تلقائيًا أو اعتبار الخدمة الجاهزة محاسبة جاهزة. | نعم: قرار مالك ومحاسب ومراجعة مؤهلة؛ أحمد ينسق. |
| 6 — P0/P1 | **انتهاء صلاحية service tokens غير موجود كمدة:** `migrations/0005_auth_users.sql:40–50` ليس بها expires_at؛ `src/modules/core/auth.ts:72–89` يتحقق من hash وactive وdeleted_at وscopes، لا تاريخ انتهاء. هذا يختلف عن جلسات البشر التي تنتهي فعلًا. | سياسة عمر/تدوير وإلغاء الـ service token ومراجعة صلاحياته؛ اختبار توكن منتهي ومُلغى وscope ناقص. لا نخترع TTL أو نغير التوكنات الحالية في الوثائق. | نعم: تحديد مدة/دورة التجديد مع مراجعة أمنية وموافقة المسؤول قبل التفعيل. |
| 7 — P0/P1 | **Idle timeout غير مثبت:** `src/modules/core/auth.ts:17–21,91–104,201–211` مدة مطلقة 12 ساعة للجلسة الكاملة و10 دقائق للجزئية؛ `migrations/0005_auth_users.sql:23–38` لا last_activity_at. | الجلسة غير المستخدمة قد تستمر إلى نهاية المدة المطلقة؛ قرار مهلة الخمول/إعادة التحقق للحالات الحساسة ومراعاة عدد كتابات D1. لا نخلط انتهاء الجلسة الحالي مع الخمول. | نعم: اختيار سياسة الخمول وتجربة المستخدم؛ لا رقم افتراضي جديد هنا. |
| 8 — P0/P1 | **سياسة lockout النهائية منفصلة عن الإصلاحات الحالية:** `src/modules/core/auth.ts:21,107–150,181–196` حد 5 محاولات، نافذة وقفل 5 دقايق (قرار أحمد 28 نوفمبر 2026 — pilot)، مفاتيح username/IP؛ `TASKS.md:48–57` و`docs/OWNER-DECISIONS.md:803–813` P12 يسجلان قرار قفل المالك وفصل عدادات password/TOTP وقياس CPU. | حماية الدخول من الإساءة مع إتاحة استرجاع آمن وعدم تخفيف 2FA؛ مراجعة القفل والعدادات والكلفة قبل الإنتاج. لا نفترض أن القفل غير موجود أو أن كل backlog قديم لا يزال bug. | نعم: اعتماد السياسة النهائية ومراجعة أمنية؛ احتفظ بالحماية الحالية لحين ذلك. |
| 9 — P0/P1 | **Audit retention واحتفاظ الأخطاء والجلسات غير محسوم:** `CLAUDE.md:444–445` append-only وإخفاء؛ `migrations/0002_core_foundation.sql:47–51` منع الحذف؛ `docs/OWNER-DECISIONS.md:765–775,791–801` P09/P11 مدة غير مختارة؛ `TASKS.md:33,55` cleanup وraw errors. | فصل مدة الاحتفاظ القانونية بالسجل المالي/الإداري عن إخفاء النص الشخصي وتنظيف metadata والأخطاء والجلسات؛ عدم حذف audit أو تجاوز triggers الحالية. | نعم: قرار قانوني/محاسبي وأمني قبل تعديل الاحتفاظ؛ لا مدة مخترعة. |
| 10 — P1 قبل إطلاق الواجهة | **CSP موجود لكن اختبار المتصفح الفعلي غير مثبت:** `public/_headers:2–6` سياسة Pages؛ `src/worker/app.ts:67–72` Worker headers، CSP على HTML فقط؛ `test/security-headers.test.ts:6–87` فحص response headers وليس متصفح Pages فعلي. | تشغيل واجهة staging من المتصفح ببيانات وهمية والتحقق من loading/auth/RTL/fonts/assets ورفض المحتوى غير المسموح، من دون تعطيل CSP لمجرد نجاح الشاشة. فحص Network/Console وتوثيق origin وSHA. | لا لاختيار التقنية؛ نعم فقط لتنسيق إذن staging أو تغيير سياسة أمنية. |
| 11 — P1 | **واجهة مهام النظام والمتابعة غير مكتملة:** `src/modules/tasks/module.ts:1–16,39–49` routes فارغة مع handlers/hooks؛ `TASKS.md:180` مهمة 11. | وجود task أو system_alert في D1 ليس وصوله فعليًا لموظف قادر على التعامل معه. API محدود وصلاحيات واستلام/إنجاز ومتابعة، دون إعادة بناء الـ handlers الحالية. | نعم لتحديد ترتيب التنفيذ ومسؤول المهام إذا تغير التوزيع؛ الباقي تقني. |
| 12 — P1/P2 | **الإرسال الحقيقي للإشعارات ليس مثبتًا:** `src/modules/tasks/notification-adapters.ts:4,19–24,30–58` fake default وlive gates؛ `src/modules/tasks/module.ts:46–48` لا delivery runner مسجل هنا. | ربط وتشغيل آمن بعد موافقة قناة الإرسال؛ opt-out والإخفاء والـ expiry وإعادة المحاولة، عدم إرسال رسائل أو توصيل مزود في هذه المهمة. | نعم: موافقة قناة/سياسة الإرسال والخصوصية؛ لا خدمة مدفوعة. |
| 13 — P2 | **CAC/LTV ومؤشرات الدفع التحليلية مؤجلة:** `src/modules/reports/acquisition.ts:92–94` deferred unavailable؛ `docs/ACQUISITION-REPORT-ALIGNMENT.md:6–11` نقص تعريف/تغطية وإسناد. | عدم عرض تكلفة أو تحويل أو إيراد ناقص كصفر أو رقم موثوق؛ تثبيت تعريفات ومصالحة وتغطية ومراجعة صلاحيات قبل إطلاقها. | نعم: حسم قواعد المؤشرات والتكلفة مع المالك/المحاسب، ثم التنفيذ. |

### تفصيل العمليات المالية الكامنة (latent)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

| العملية | الدالة الموجودة | الإثبات لعدم تسجيل HTTP |
|---|---|---|
| Expense confirmation | `confirmExpense` — `src/modules/billing/expense-ledger.ts:35` | `src/modules/billing/module.ts:8–20` و`api.ts:9–34` |
| Payroll-run confirmation | `confirmPayroll` — `src/modules/billing/payroll-ledger.ts:27` (وثيقة payroll، لا نختلق كيان run جديدًا) | نفس القائمة |
| Credit-note confirmation | `confirmCreditNote` — `src/modules/billing/credit-notes.ts:60` | نفس القائمة |
| Invoice-draft confirmation | `confirmInvoiceDraft` — `src/modules/billing/invoice-lifecycle.ts:13` | نفس القائمة؛ confirm الموجود للـ payment-request ليس invoice-draft |

العقد الحالي `src/contracts/module.ts:21–45,57–75` يلزم permission وملكية الجداول وTx وguards، و`src/modules/billing/ledger-common.ts:19–22,29–36` يفرض human ledger auth وقيود الاعتماد. لا تغيير لها أو قرار سابق. يُستفاد من `docs/INTEGRATION-HANDOFF.md:284–287` بدل إعادة كتابة خدمات المالية.

## نقاط قرار أحمد المطلوبة

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- تنسيق إذن staging معزول وقياسات free tier واسترجاع آمن؛ لا بيانات حقيقية أو نشر ضمن هذه المهمة.
- اختيار سياسة انتهاء/تدوير service tokens، idle timeout، lockout وعدادات الدخول بعد مراجعة أمنية.
- تحديد سياسة audit/metadata retention والإخفاء مع مختص قانوني ومحاسب، مع إبقاء append-only؛ المرجع P08/P09/P11.
- تحديد ترتيب الربط المالي والمهام والإشعارات والتحليلات؛ تفعيل المال ليس تفويضًا عامًا، وكل بوابات المالك/المحاسب ما زالت مفتوحة.

## خطوات تحقق قبل إغلاق النواقص (مكتوبة، لم تُنفذ)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

| اختبار قبول مقترح | النتيجة المطلوبة |
|---|---|
| Staging معزول على SHA مثبت | migrations كاملة، read/write، Cron، CPU، مصالحة وأثر restore مثبت؛ لا ادعاء نجاح من local فقط. |
| أربع عمليات confirm بعد موافقة منفصلة على الربط | HTTP role matrix حقيقي، رفض غير المخول/التكرار/الفشل الذري، نفس نتائج الخدمات الحالية، بدون تعريض النصوص أو تجاوز ledger auth. |
| TTL/idle/lockout | حالات قبل/بعد الحد، revoked/expired، أدوار و2FA؛ لا تعطيل حماية قائمة ولا كشف سر. |
| إخفاء + إعادة محاولة | اختبارات الجدول المصاحب ونتائج عدم ظهور النص الشخصي، مع ثبات السجل المالي. |
| Browser CSP | على Pages وWorker الفعليين، الواجهة تعمل والسياسة محفوظة؛ توثيق المتصفح والـ Console وNetwork على staging. |

لا ملفات تنفيذ أو اختبارات executable جديدة لأن المهمة docs-only. Tests / typecheck / real D1 / browser: not run. الترتيب والتصنيف اجتهاد تقني مقترح؛ ليس تغييرًا في قرارات CLAUDE/TASKS ولا موافقة إنتاج. قد تكون هناك نتائج staging أو أعمال في فروع أخرى غير هذا الـ SHA؛ لم تُفحص أو تُنسب إليه.

## checked against int-14-1 on 2026-11-28: 17 rows checked, 5 corrected

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Static reference check at `8de88ba9e5cdd44d598f238c4f2c6231a1b820d6`. 13 ranked-gap rows and four latent-confirmation rows (including the three inherited route-list references). No change to priorities or implementation proposals. Historical checkout references remain pinned; no new policy, code or runtime claims. Tests/typecheck: not run.

- 2 — P0: المراجع الفعلية لمراحل التنظيف وcommit والـ audit النهائي.
- 4 — P0 قبل تفعيل المحاسبة: تحديد قائمة routes الكاملة ونهاية patchRejectionReason.
- 10 — P1 قبل إطلاق الواجهة: CSP فعليًا في _headers:6 وapp.ts:72؛ API لا يحمل CSP وفق الاختبار. توسيع مدى اختبارات headers.
- 11 — P1: مرجع عنوان المهمة الفعلي.
- Expense confirmation: إكمال مدى API المسجل، وينطبق على الإحالات إلى نفس القائمة في الصفوف الثلاثة التالية.

Additional prose citation corrections (not counted as table rows):
- حفظ تاريخ إعداد الوثيقة مع التدقيق الجديد في آخرها.
