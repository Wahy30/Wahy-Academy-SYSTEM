# حصر جداول إخفاء هوية الأسرة — ANONYMIZE TABLES

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

مرجع ثابت: `pilot/impl-int-10-1` عند `07f0248209a3dda9b6fcec95905769060edf0443`. قراءة migrations من 0001 إلى 0065 على نفس الـ SHA ومقارنتها بسجل الخصوصية والعقود ومسارات الإخفاء. ليست نتيجة تشغيل SQL أو ضمان خلو قاعدة فعلية من البيانات. لا أسماء أو أرقام حقيقية. المال: reviewed by ChatGPT only, not an independent human review.

## 1. طريقة التصنيف

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- **مغطى (covered):** migration يثبت trigger خاصًا بالجدول يرفض بعبارة `family_anonymized` عند شرط الإخفاء، بما في ذلك النص المحدد. لا يعني أنه ينفذ المسح تلقائيًا أو يحمي كل عمود أو كل عملية SQL.
- **غير مغطى (not covered):** لا يوجد trigger بالرسالة المحددة في migrations المقروءة؛ قد توجد حراسة مختلفة أو cleanup في service/handler أو لا توجد أصلًا نصوص أسرية في الجدول. نوضحها صراحة.
- **غير معلوم (unknown):** ارتباط نص قديم/غير منظم بالأسرة، أو تخزين خارج هذا المخطط، أو جدول مخطط غير منفذ. لا نحكم بوجود بيانات فعلية أو اكتمال تنظيفها.
- التفريق بين حراسة إعادة الكتابة، حذف/تنظيف البيانات القائمة، الحراسة من إنشاء صف بعد الإخفاء، وحفظ المعلومات المالية وغير الشخصية. [CLAUDE.md](../CLAUDE.md):90,444–445 و[src/contracts/events.ts](../src/contracts/events.ts):12–14,55–69 يحددان ملكية الوحدات والإخفاء؛ [src/worker/privacy.ts](../src/worker/privacy.ts):4–9,35–38 يحدد الأعمدة الشخصية والحماية؛ أسماء النصوص الحرة غير المسجلة تحتاج مراجعة مستقلة. مرجع الإنشاء الأصلي ثابت؛ أرقام السطور أدناه محدثة على int-14-1 لا working tree.

## 2. كل الجداول التي ترفع family_anonymized في migrations

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

الحصر: 15 جدولًا متميزًا. لا يوجد trigger واحد شامل يسمى family_anonymized؛ هذه رسالة رفض مشتركة لعدة triggers. `family_closed` و`billing_family_closed` و`notification_queue_unavailable` ليست نفس الرسالة وإن كانت تتحقق من anonymized_at. تم مراعاة إعادة بناء payment_requests في 0024 وإضافة 0065؛ لا migration لاحقة في الـ Base تلغي triggers الإخفاء المبينة هنا.

| الجدول | الأعمدة / نطاق الحراسة | الحالة | migration:line / مسار المسح |
|---|---|---|---|
| families | parent_name, email, state_city, notes, next_step, priority_suggested_reason؛ UPDATE على صف مخفي بالفعل يمنع عودة النص وإلغاء علامة الإخفاء | مغطى | `0010_anonymized_guard.sql:5–11`؛ `src/modules/families/service.ts:759–772` |
| family_contacts | phone_e164؛ منع INSERT على المخفي وUPDATE برقم | مغطى | `0010_anonymized_guard.sql:13–19`؛ `0012_family_closed_guard.sql:5–7`؛ families/service.ts:774–778 |
| children | name, notes؛ INSERT/UPDATE | مغطى | `0010_anonymized_guard.sql:21–27`؛ `0012_family_closed_guard.sql:8–10`؛ families/service.ts:779–781 |
| qualification_answers | answer؛ INSERT/UPDATE | مغطى | `0010_anonymized_guard.sql:29–34`؛ `0012_family_closed_guard.sql:11–13`؛ families/service.ts:782–784 |
| family_objections | note؛ INSERT/UPDATE | مغطى | `0010_anonymized_guard.sql:36–41`؛ `0012_family_closed_guard.sql:14–16`؛ families/service.ts:785–787 |
| ads_attribution | ctwa_clid فقط؛ INSERT/UPDATE إذا القيمة ليست NULL؛ metadata الحملة ليس ضمن الحقل الشخصي | مغطى للحقل | `0010_anonymized_guard.sql:43–48`؛ `0012_family_closed_guard.sql:17–19`؛ families/service.ts:788–791 |
| stage_history | note؛ UPDATE؛ INSERT يُرفض بـ family_closed؛ السجل append-only مع مسح note | مغطى | `0011_stage_history_closed_guard.sql:3–9`؛ `0008_pipeline.sql:39–55`؛ `src/modules/pipeline/handlers.ts:71–87` |
| trials | report_plan؛ UPDATE؛ INSERT بـ family_closed | مغطى | `0014_trials.sql:35–44`؛ `src/modules/trials/handlers.ts:35–57` |
| tasks | title عند family_id مرتبط؛ UPDATE؛ INSERT بـ family_closed؛ scope غير مرتبط غير مشمول | مغطى في نطاقه | `0015_tasks_family_guard.sql:2–13`؛ `src/modules/tasks/handlers.ts:211–218` و`src/worker/audit-redaction.ts:213` |
| lessons | note؛ UPDATE؛ INSERT بـ family_closed | مغطى | `0016_subscriptions.sql:127–135`؛ `src/modules/subscriptions/handlers.ts:91–96` |
| subscriptions | stop_note, pause_note؛ UPDATE؛ INSERT بـ family_closed | مغطى | `0016_subscriptions.sql:123–125`؛ `0017_subscriptions_review.sql:16–22`؛ subscriptions/handlers.ts:66–90 |
| lesson_conflicts | note؛ UPDATE؛ INSERT بـ family_closed | مغطى | `0017_subscriptions_review.sql:58–65`؛ subscriptions/handlers.ts:96 |
| import_family_rows | parent_name, email, next_step, phone_e164 وphone2…phone5_e164؛ INSERT على مخفي، UPDATE بفحص OLD/NEW family_id، terminal guard | مغطى في نطاق المرجع | `0019_imports.sql:18–28,55–71`؛ `src/modules/families/import-privacy.ts:11–16` |
| import_child_rows | name؛ INSERT/UPDATE وفحص OLD/NEW family_id، terminal guard | مغطى | `0019_imports.sql:39–49,72–88`؛ families/import-privacy.ts:11–16 |
| payment_requests | reason_note؛ INSERT على مخفي يرفع billing_request_unavailable: family_anonymized؛ UPDATE بفحص السلسلة recursive من OLD/NEW؛ تنظيف NULL مسموح، القرار والمال يبقيان | مغطى | `0024_payment_rejection_reasons.sql:35–55,80–108,150–156`؛ `0065_payment_request_superseded.sql:3–20` يضيف superseded_payment_id وحراسة السبب النظامي ولا يلغي السابق؛ `src/modules/billing/handlers.ts:8–15,46–52` |

كل اسم migration في الجدول تحت `migrations/`. مفاتيح `N/R` (NULL أو [REDACTED]) في privacy.ts:35–36؛ بعض حراس SQL يسمحون بالقيمتين، بينما الخدمة تختار قيمة موحدة. سجل الخصوصية لهذه الجداول: `src/worker/privacy.ts:79–85,86–122,128–180`، و`test/privacy-registry.test.ts:261–303` يتولد من السجل ويقبل أنواع رفض محددة. حراسة منع الإدخال ليست دليلًا أن النص القديم اتنظف. الحراس مرتبطون بالمراجع وشروطهم المحددة، وليست مطابقة عامة لأي نص حر.

## 3. مقارنة بقية أماكن نصوص الأسرة والمحتوى غير المباشر

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

الجداول النصية الأسرية المعرفة بالسجل والمغطاة في القسم 2 لا تُكرر هنا. القائمة التالية تفحص النصوص/JSON التي قد تحمل معلومات عن أسرة رغم عدم وجود family_id مباشر، أو حقولًا مستثناة من السجل، أو مخططًا غير منفذ. لا نعتبر كل TEXT في SQL بيانات شخصية (مثل مفاتيح العملات والتواريخ). «غير مغطى» لا يعني وجود PII بالفعل.

| الجدول أو السطح | الحقل / هل هو نص أسرة؟ | حالة family_anonymized | دليل / الحماية الحالية / حدود الإثبات |
|---|---|---|---|
| events (outbox) | payload_json, last_error؛ قد يحتوي تاريخيًا على نص/خطأ | غير مغطى | `migrations/0002_core_foundation.sql:5–21` و`0063_outbox_retry.sql` لا حارس الإخفاء المحدد. `src/contracts/events.ts:55–69,109–110` معرفات وأقل حقول لازمة؛ whatsapp.messageReceived يحمل IDs لا نص رسالة؛ `src/worker/tx.ts:127–131` يمنع مفاتيح شخصية. `src/worker/audit-redaction.ts:182–203` يمسح المفاتيح المطابقة والخطأ في الصفوف المرتبطة التي وجدها. |
| jobs | payload_json, error؛ JSON وخطأ قد يحتويان بيانات | غير مغطى | `migrations/0002_core_foundation.sql:54–70`؛ src/worker/tx.ts:157–161 يمنع المفاتيح الشخصية؛ audit-redaction.ts:185–211 يبحث بالمرجع/الأرقام المعروفة وينظف النص المطابق والخطأ. ليس DB trigger ولا دليل خلو كل job. |
| audit_log | before_json, after_json؛ snapshots متداخلة قد تحوي نص الأسرة | غير مغطى برسالة family_anonymized؛ محمي بآلية أخرى | `migrations/0002_core_foundation.sql:30–51` منع الحذف؛ 0003:31–32 ثم 0004:12–13 ثم `0007_families.sql:190–248` يبدل UPDATE guard لتصريح redaction محدد ومفاتيح/مسارات محددة مع ثبات الهوية. families/service.ts:796–809 يجمع targets وينفذ المسح؛ handlers للوحدات الأخرى تكمل. لا حذف audit أو ادعاء خلو النصوص غير المطابقة. |
| audit_redactions | targets_json, fields_json وmetadata الإجراء؛ ليست نسخ نصوص أسرية حسب التصميم | غير مغطى | `migrations/0003_audit_redaction.sql:6–23` guard append-only/close-only؛ `0007_families.sql:198–201` يتحقق من التصريح والهدف. ارتباط المعرفات باقٍ؛ الاحتفاظ قرار P09. |
| tasks (مهام غير مرتبطة بـ family_id) | title نص حر، لكن guard يغطي المهام المرتبطة بالأسرة فقط | مغطى للمرجع؛ غير معلوم للنص غير المرتبط | `migrations/0002_core_foundation.sql:75–94`؛ `0015_tasks_family_guard.sql:4–13`؛ `src/worker/audit-redaction.ts:213`؛ `src/modules/tasks/handlers.ts:211–218`. لا نفترض ارتباط نص غير مربوط دون دليل. |
| notification_queue | template_key, channel, language, IDs, dedupe, last_error_code؛ لا body/message_text أو وجهة إرسال خام | غير مغطى بالرسالة المحددة؛ توجد حراسة لiveness | `migrations/0027_notification_foundation.sql:43–69,79–85,89–103,115–118` يمنع intent جديدًا/استمرار حالة إرسال غير مؤهلة، ويرفض تغييرات الهوية خارج قواعد الدمج. `src/worker/privacy.ts:141` personal فارغ؛ `src/modules/tasks/handlers.ts:23–28,211–218` يلغي pending/leased عند الإخفاء؛ terminal metadata يبقى. `src/modules/tasks/notification-delivery.ts:25–48,81–115` يعيد فحص الأهلية. لا دليل أن رسالة أرسلت خارجيًا أو مُسحت خارج النظام. |
| preapproved_map | message_text: نص رسالة إعلان جاهزة، مصرح أنه ليس بيانات عميل؛ قد تكون قيمة قديمة خاطئة غير معلومة | غير مغطى | `migrations/0007_families.sql:120–132`؛ `src/modules/families/service.ts:563–603` نص محدود وتسجيل audit. لا family_id؛ mapping وليس chat. لا نحذف قوالب سليمة عند محو أسرة، ولا نعتبر طول النص كشف PII. |
| imports | filename قابل للتخزين بالمخطط؛ ليس اسم أسرة بالضرورة | غير مغطى؛ المحتوى التاريخي غير معلوم | `migrations/0005_auth_users.sql:66–80`؛ `src/modules/core/import-api.ts:4–11` يقبل {} فقط ولا يكتب filename؛ `docs/IMPORTS.md:7,51,55` لا رفع filename/workbook. لا دليل على محتوى تاريخي أو إجراء محو خاص بـ filename. |
| import_teacher_rows | name للمدرس لا الأسرة؛ subjects/languages بيانات مصنفة | غير مغطى بإخفاء الأسرة | `migrations/0019_imports.sql:1–17` terminal CHECK؛ `src/worker/privacy.ts:82` teacher subject وguarded false؛ `src/modules/imports/common.ts:10–12,86–100` تنظيف مؤقت. قرار إخفاء المدرس منفصل. |
| import_subscription_rows | schedules_json, schedule_tz وحقول حجز/مالية مهيكلة؛ لا نص أسرة معتمد | غير مغطى بالرسالة؛ حراسة family_closed | `migrations/0020_subscription_imports.sql:2–24,32–40` terminal CHECK وlive family؛ `src/worker/privacy.ts:85` personal فارغ؛ `src/modules/subscriptions/import-privacy.ts:4–10` ينظف pending عند الإخفاء. لا ندعي أنه حارس نص حر لكل JSON تاريخي. |
| import_rejections | kind,row_number,reason_key مقيد؛ لا raw row/filename | غير مغطى؛ لا حقل نص شخصي مقصود | `migrations/0020_subscription_imports.sql:42–50`؛ `src/modules/core/import-report.ts:34–45,70–77` أسباب ثابتة وتقرير مختصر. |
| settings | value_json عام؛ مفاتيح إعدادات لا بيانات أسر مقصودة | غير مغطى؛ قيم قديمة غير معلومة | `migrations/0001_init.sql:4–12` تعريف الجدول؛ `src/modules/core/module.ts:43–44` routes labels؛ `CLAUDE.md:276,314` نطاق الإعدادات. لا دليل على وجود نص أسرة فعلي؛ ليس مكانًا مقبولًا لحفظه. |
| settings_change_history | قيم إعدادات مقيدة؛ reason نص محدود، ليس نص أسرة مقصودًا | غير مغطى | `migrations/0026_settings_change_history.sql:1–4` و`0027_notification_foundation.sql:1–42` allowlist وإعادة بناء. لا نوسع صلاحية تعديل سجل تاريخي. |
| expense_history | payee_label, description, receipt_ref؛ قد تحتوي قيم legacy قديمة رغم عدم وجود family_id | غير مغطى؛ محتوى legacy غير معلوم | `migrations/0041_expenses.sql:7–25`، `0055_expense_nonpersonal_labels.sql` قيود التصنيفات غير الشخصية؛ `src/worker/privacy.ts:59–61`؛ `docs/INTEGRATION-HANDOFF.md:310` P01 يحتفظ بالأصل التاريخي ويخفي النص غير المعتمد في القراءة العادية. لا ندعي أنه تمت إزالة النص من الأصل/backup؛ قرار منفصل. |
| ads_attribution metadata | campaign_name, adset_name, ad_name وغيرها metadata للحملة، لا ctwa_clid الذي حُصر أعلاه | مغطى لـctwa_clid فقط؛ النصوص الأخرى غير معلومة من ناحية المحتوى | `migrations/0007_families.sql:135–155`؛ `0010_anonymized_guard.sql:43–48`؛ privacy.ts:115–122. لا إعادة تصنيف دون مراجعة محتوى مشروعة. |
| سجلات دخول المستخدمين (users, user_sessions, login_attempts, api_tokens) | بيانات موظف/حساب لا نص أسرة مقصود؛ user_agent metadata | غير مغطى بإخفاء الأسرة | `migrations/0005_auth_users.sql:5–63`؛ مدة الاحتفاظ P09/P12 منفصلة، لا محو مستخدم عند إخفاء أسرة. |
| old_chats، message_log، whatsapp_windows، progress_reports، testimonial_consents، message_templates | نصوص محادثات/تقارير/موافقات وقوالب في الرؤية المستقبلية، raw_text / message_text حيث ينطبق | غير معلوم (غير موجودة كجداول منشأة في migrations 0001–0065) | `CLAUDE.md:193,230,254–262`، `src/contracts/events.ts:34–37,46–47,109–110` عقود أحداث مستقبلية لا تخزين مثبت. لا نخلط preapproved_map مع سجل رسائل أو notification_queue مع message body؛ عند التنفيذ سجل الخصوصية/hard guards وretention قبل حفظ أي محتوى. |

### message_text تحديدًا

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/worker/personal-fields.ts:28–41` يضم message_text وmessage وbody وtext وraw_text، و`findPersonalKey:45–59` يطابق اسم المفتاح بدقة حتى داخل المصفوفات. `src/worker/tx.ts:127–131,157–161` يستخدمه في outbox/jobs. هذا منع على مسار التطبيق، لا trigger يفحص أي JSON في D1 ولا مصنف محتوى عام. وجود عمود `preapproved_map.message_text` في 0007:123 مختلف عن payload مفترض داخل events. مسار الإخفاء الحالي `redactRelated` ينظف النصوص في الصفوف التي يستطيع ربطها بالأسرة؛ مدى وجود بيانات قديمة لا يمكن حسمه من قراءة الكود وحدها. اختبار التكامل يجب أن يتأكد من منع النص الشخصي ومحو المحتوى المرتبط دون كشفه، لا افتراض أن كل مفتاح غير معروف آمن.

## 4. جداول مرتبطة بالأسرة لكن ليست نصوصًا شخصية بحسب المخطط

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- `referrals`: `migrations/0007_families.sql:162–181` مع `0012_family_closed_guard.sql:20–22`؛ **غير مغطى** بالرسالة المحددة؛ معرفات أسر/مكافأة وحالة، privacy.ts:123–127 لا personal. `schedules`: `0016_subscriptions.sql:73–86` مواعيد مرتبطة بالاشتراك لا نص أسرة؛ **غير مغطى**. لا تعني هذه الجداول أن العلاقة مجهولة الهوية قانونيًا.
- `invoices, invoice_lines, payments, payment_allocations` — `0022_billing_slice1.sql:3–60`؛ **غير مغطى** بالرسالة المحددة؛ توجد حراسة live family للفاتورة/الدفعة وحقائق مالية، hashes بدل مراجع خام. `invoice_issuances` (0028:3)، `payment_request_allocations` (0024:63 وما بعدها)، `refund_approvals, refunds` (0029:5–29)، `invoice_drafts, invoice_draft_lines, invoice_draft_history` (0034:3–37)، `credit_notes, credit_note_history, credit_ledger` (0037:3–26)، `payment_reversals, payment_allocation_reversals, payment_reversal_receipts, credit_applications` (0038:3–26)، `payment_posting_deferrals` (0053:3)، `refund_posting_deferrals` (0059:3): **غير مغطاة** بالرسالة المحددة؛ مراجع/حقائق/أكواد مالية مقيدة لا نص أسرة مصنف. `payment_requests.reason_note` الاستثناء في القسم 2. راجع privacy.ts:48–80 والقرار P08؛ لا حذف أو إعادة كتابة مبالغ أو فك ledger immutability.
- `journal_entries, journal_lines` (0030:28–48)، `ledger_accounts, financial_categories, financial_category_history, financial_source_types, period_locks, period_lock_actions` (0030:3–27، 0033:3)، `ad_spend_daily` (0021:3)، `ad_spend_accounts, ad_spend_account_history, ad_spend_observations, ad_spend_entries, ad_spend_postings` (0039:3–26، 0040:3)، `expenses, expense_payments` (0041:3,25)، `payroll_documents, payroll_history, payroll_payments` (0043:2–24): **غير مغطاة** بإخفاء الأسرة؛ بيانات مالية/تهيئة ومراجع مصنفة غير شخصية في السجل، استثناء expense_history موضح أعلاه. `payment_rejection_reasons` (0024:4) قاموس أسباب لا ملاحظات أسر. لا تغييرات محاسبية من هذا الحصر.

## 5. نواقص مثبتة وحدود مراجعة الخصوصية

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- `src/modules/families/service.ts:741–757,759–794,796–809` ينفذ تنظيفًا أوليًا ثم batch بيانات الأسرة ثم audit؛ `src/contracts/events.ts:14` وhandlers الوحدات تكمل على outbox. إثبات نجاح trigger لا يثبت اكتمال كل مرحلة بعد انقطاع؛ مراجعة retry/idempotency ومراقبة اكتمال الإخفاء باستخدام الحراس والـ helpers الحالية.
- `src/worker/audit-redaction.ts:175–215` يقر أن البحث full scan وأن النصوص/الأخطاء خارج الـ registry تحتاج تنظيفًا خاصًا. مطابقة المفاتيح والمراجع لا تكفي لإثبات خلو نص حر غير منظم أو نسخ تاريخية من بيانات الأسرة. اختبار كفاءة على D1 الحقيقي ما زال غير مثبت.
- `docs/IMPORTS.md:22–24,33,55` توثق cleanup المؤقت، عدم وجود tombstone للأرقام بعد المحو، وبيانات الملف في ذاكرة المتصفح فقط أثناء الاستيراد. عدم حفظ الملف ليس ضمان محو ذاكرة الجهاز أو بيانات مستقبلية معاد إدخالها. لا denylist شخصية جديدة ضمن هذه المهمة.
- `docs/OWNER-DECISIONS.md:753–775,791–801` P08/P09/P11: سياسة الاحتفاظ القانونية، حدود البيانات المالية، نسخ احتياطية وأخطاء ونصوص غير مرتبطة غير محسومة. لا نضع مدة احتفاظ أو نحذف audit أو snapshots/backup دون موافقة ومراجعة. `docs/BACKUP.md:24–44` الاسترجاع على staging غير متحقق؛ استرجاع قديم يستدعي إجراء إعادة تطبيق قرارات المحو قبل استخدام البيانات (اقتراح للتصميم، لا إجراء منفذ).
- حصر المخطط لا يثبت محتوى live D1 أو logs الخارجية أو مزود إرسال أو مخطط فرع آخر. الجداول المستقبلية لا تُحسب ضمن الـ 15، ولا تُمنح حالة covered قبل وجود migration/handler واختبار.

## 6. معايير تحقق مقترحة (وهمية فقط — not run)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

| الحالة | المتوقع |
|---|---|
| الحصر بعد migrations | استخراج أسماء triggers من sqlite_master والتحقق من الجداول الخمسة عشر، شروط INSERT/UPDATE والأعمدة، والحراس المختلفة على notification_queue/import_subscription_rows؛ لا تكرار من migrations superseded. |
| أسرة مخفية ودمج متعدد المراحل | استخدام `test/privacy-registry.test.ts:243–303,360–367` و`test/families-anonymize-retry.test.ts` كأساس؛ إثبات مسح النصوص المسجلة ورفض إعادة الكتابة، مع الحفاظ على الحقائق المالية وموعد/حالة الحصص. |
| tasks/notification queue | إخفاء title وإلغاء المفتوحة/leased، عدم إنشاء إرسال غير مؤهل، terminal metadata محفوظة؛ لا نصوص خام في intent. |
| events/jobs/audit | بيانات وهمية في message_text ومفاتيح متداخلة وأخطاء مرتبطة، منعها على المسار النظامي وتنظيف fixtures القديمة المسموح اختبارها، وإثبات عدم إعادة ظهورها بعد retry؛ المحافظة على append-only audit facts. |
| imports | صفوف معلقة/terminal، أسر مرتبطة/غير مرتبطة لها contact معروف، تنظيف دون إنشاء أسرة قديمة من job؛ لا raw workbook أو filename أو بيانات في تقرير الرفض. |
| المالية وقرار الاحتفاظ | اختبار ثبات المبالغ والعملة والهوية المحاسبية المسموح بها، عدم كشف reason_note أو legacy text؛ لا تغيير DDL أو حذف مالي غير مصرح به. |

الملفات المذكورة مراجع فقط. لا تعديل migrations أو source أو tests أو workflows. Tests/typecheck/D1/browser: not run. التصنيف مبني على schema والكود لا محتوى فعلي أو إثبات قانوني؛ يحتاج مراجعة المهندس وقرار أحمد للتنسيق، وموافقة المالك/مختص الخصوصية/المحاسب في الاحتفاظ والإنتاج.

## checked against int-14-1 on 2026-11-28: 33 rows checked, 18 corrected

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Static reference check at `8de88ba9e5cdd44d598f238c4f2c6231a1b820d6`. 15 literal-guard rows, 17 comparison rows, one acceptance row with a line citation. Historical/current sources inspected statically; other acceptance rows have no line references. Historical checkout references remain pinned; no new policy, code or runtime claims. Tests/typecheck: not run.

- families: موضع batch مسح الأسرة وعلامة الإخفاء.
- family_contacts: موضع مسح الرقم والحذف بالعلامة.
- children: موضع مسح الاسم والملاحظات.
- qualification_answers: موضع مسح الإجابة.
- family_objections: موضع مسح الملاحظة.
- ads_attribution: موضع مسح ctwa_clid.
- stage_history: تضمين حارس التحديث كاملًا ومسح الملاحظة وتسجيل audit.
- trials: المدى السابق انتهى قبل مسح الخطة والـ audit؛ تضمين مسار الإخفاء الموجود كاملًا دون تغيير نطاق حارس النص.
- events (outbox): العقد يجيز حقولًا إضافية لازمة، وتصحيح موضع رفض المفاتيح الشخصية.
- jobs: انتقل enqueueJob وحارس المفاتيح الشخصية.
- audit_log: مدى جمع أهداف الـ audit واستدعاء المسح الفعلي.
- audit_redactions: تضمين شرط close-only ورفض التحديث بالكامل.
- notification_queue: تعريف الأهلية وإعادة فحصها داخل مسار التسليم، وليس تعريف الدالة وحده.
- preapproved_map: تضمين إنشاء وتحديث النص المحدود والـ audit في الحالتين.
- import_rejections: استبعاد ALTER TABLE imports غير المتعلق بجدول الرفض.
- settings: تعريف value_json ومواقع routes labels الفعلية.
- settings_change_history: تصحيح وصف reason وفق 0027:9؛ الـ allowlist للمفتاح والقيم، وليس قائمة أسباب مغلقة.
- old_chats، messages/WhatsApp، progress_reports، consents، message_templates: الأسماء الدقيقة في المخطط المستقبلي؛ الإحالة القديمة 189/225 تخص preapproved_map/lesson_conflicts.

Additional prose citation corrections (not counted as table rows):
- توضيح مرجع أرقام السطور بعد إعادة التحقق.
- موضع حارسي emit وenqueueJob في فقرة message_text.
- المراحل الثلاث للإخفاء؛ المدى السابق لا يشمل الاستدعاء النهائي للـ audit.
- تصحيح مدى تعريف جدولَي refund.
- تعريفات الجداول الثلاثة بدل سطور حراس لاحقة.
- تضمين تعريف credit_applications كاملًا بدل سطور حراس بعيدة.
- توسيع مدى تعريف journal_lines.
- تضمين تعريف period_locks.
- other في privacy registry يعني غير شخصي، وليس بالضرورة نوع SQL غير نصي.

## Added after migrations 0115 to 0125 (part 58)
- opt_out_suppression: hashes only (phone or email identity hash, optionally keyed with the SUPPRESSION_PEPPER secret), plus a free-text `evidence` field. Kept on erasure on purpose, so an erased person is not messaged or targeted again. Owner has not yet decided this retention. Registry class: other.
- meta_audience_members: hashes only (member, email, phone) and the family id. Privacy removals are sent to Meta by the CAPI job; the row is the ledger of what was sent. Registry class: other.
- meta_pending_removals: hashes only, no family id. Holds removals Meta has not confirmed. Not in the registry (no family reference).
- password_reset_codes: code hash and issuer, no family data.
- families.ads_opt_out, ads_opt_out_at, portal_auth_version: flags and a counter, not personal.
- Open item: `opt_out_suppression.evidence` is free text and is not cleared on erasure. Decide whether to null it on anonymize.
