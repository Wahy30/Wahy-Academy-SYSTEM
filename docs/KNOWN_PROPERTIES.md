# سلوكيات مقصودة ومعروفة — سيستم وحي

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

المرجع: `pilot/impl-int-17-1` — `93382026c59aedfa6f016476a3ce4192e9bd06bc`. مراجعة ثابتة للكود والاختبارات الموجودة على هذا المرجع، لا نتائج تشغيل جديدة ولا موافقة مالك. الهدف منع اعتبار السلوك المقصود عيبًا أو تعديل الاختبارات لإخفائه. لا تغيير في القواعد أو القرارات السابقة. إعادة استخدام التوثيق الموجود: `docs/FREE_TEXT_FIELDS.md:7,11–28`، `docs/IMPORTS.md:15`، `docs/DECISIONS_CONSISTENCY.md:175–176` وصف دمج الأسرة في نفس الجدول، و`docs/AUDIT_RETENTION_OPTIONS.md:45–52` مع إعادة فحص السطور الفعلية.

## جدول الخصائص

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

| السلوك الحالي المقصود | مصدر الكود (file:line) | الاختبار الموجود وما يثبته |
|---|---|---|
| الاسم بحد أقصى 120 وحدة UTF-16 بعد التنظيف وNFC، وليس 120 حرفًا مرئيًا أو code point. لا قص صامت للاسم. ينطبق الحد المشترك على اسم ولي الأمر والطفل والمدرس والمستخدم. | `src/shared/text.ts:10–16,21–32`؛ `src/modules/families/create-ops.ts:136,206`؛ `families/service.ts:180`؛ `src/modules/teachers/create-ops.ts:76`؛ `src/modules/core/users.ts:47–50`. | `test/name-validator.test.ts:97–105,134–139`: 60 رمزًا من 😀 تساوي 120 وحدة وتُقبل؛ إضافة A ترفض. اختبار معاينة الاستيراد `src/web/__tests__/name-validator.test.tsx:20–25` يثبت الحد نفسه. |
| التشكيل العربي محفوظ مع NFC، وليس هناك تجريد لغوي للأسماء أو fuzzy matching. مقارنة التكرار الحالية للطفل داخل الأسرة، وللمدرس دون حساب مرتبط تستخدم المقارنة الاسمية المحددة؛ ليست إثباتًا لتطابق الهوية. | `src/shared/text.ts:8–16,37–38`؛ `src/modules/families/create-ops.ts:232–244`؛ `src/modules/teachers/create-ops.ts:62–70,84–89`؛ `teachers/import-service.ts:35–42`. | `test/name-validator.test.ts:14–17` يثبت بقاء التشكيل وNFC؛ `test/duplicate-confirm.test.ts:14–31,35–54` يثبت المطابقة المحددة والقبول للأسماء المختلفة، و`test/imports.test.ts:56–85` يثبت التمييز بين الاستيراد المتكرر والمختلف. **تغطية جزئية:** لا اختبار مباشر عُثر عليه لاسمين يختلفان فقط بالتطويل أو التشكيل؛ لا ندعي تثبيت هذا الزوج بعينه باختبار. |
| الملاحظات الاختيارية الفارغة بعد التنظيف تتحول إلى SQL NULL، وليس نصًا فارغًا أو قيمة وهمية. هذا مسار `families.notes` و`family_objections.note` و`stage_history.note`؛ ليس قاعدة للحقول النصية المطلوبة. | `src/shared/text.ts:14–16,21–32`؛ `src/modules/families/create-ops.ts:18–20,140,169–179`؛ `families/service.ts:185,465–478`؛ `src/modules/pipeline/service.ts:166,175–190`. | `test/name-validator.test.ts:110–133` يثبت تخزين NULL فعليًا لملاحظات الأسرة والاعتراض بمدخل يحتوي ZWSP وعلامات اتجاه. `test/name-validator.test.ts:48–54` يثبت استخدام التنظيف في انتقال المرحلة وتخزين النص المنظف. **تغطية جزئية:** اختبار المرحلة لا يختبر النص الفارغ أو ZWSP وحده ولا يثبت NULL في حالة الإدخال تحديدًا. |
| عند إعادة إخفاء أسرة مخفية بالفعل، لا يشترط `expected_updated_at` المرسل من العميل؛ يُستخدم توقيت الصف الحالي بدلًا منه، وتُعاد عملية التنظيف. الإخفاء قابل للإعادة لإكمال إزالة البيانات، وليس no-op، ويعيد إصدار الحدث. السبب والصلاحية يظلان مطلوبين. | `src/modules/families/service.ts:731–735,759–793,796–810`. أول طلب يخضع لشرط التزامن في :761–763؛ التكرار يسجل إجراء `anonymize_again` في :771. | `test/families-anonymize.test.ts:14–20,99–106` يثبت الصلاحية والسبب ونجاح إعادة الطلب دون expected_updated_at ووجود حدثين؛ `test/families-security-review.test.ts:87–102` يثبت إزالة البقايا؛ `test/families-anonymize-retry.test.ts:40–59` يثبت استكمال audit بعد فشل سابق. لم نجد اختبارًا مباشرًا لقيمة expected_updated_at قديمة مُرسلة في طلب التكرار؛ تجاهلها مثبت من الكود. |
| صف استيراد طفل يطابق الاسم وفق `CHILD_NAME_MATCH` في الأسرة النهائية نفسها ينتهي بحالة `failed` وسبب `duplicate_or_ambiguous_child` دون إنشاء طفل آخر. الاسم نفسه في أسرة أخرى ليس تعارضًا بهذه القاعدة. لا خلط مع confirm_duplicate في الإنشاء اليدوي. | `src/modules/families/import-service.ts:85–101`؛ `families/create-ops.ts:232–244`؛ `src/modules/imports/common.ts:84–88`. | `test/imports.test.ts:56–85` يثبت الحالة والسبب ومسح الاسم المرحلي وعدم إنشاء نسخة زائدة وقبول الاسم في أسرة أخرى. `test/imports-concurrency.test.ts:59–84` يثبت الحماية من تزامن الاستيراد وإعادة المحاولة. |
| رسالة الأسرة المدمجة تعرض ID الهدف المباشر المخزن في `merged_into_id` إذا كان الكارت المصدر داخل نطاق القراءة. الرد 404 برسالة `family merged into <id>` وليس HTTP redirect أو إذنًا لقراءة الهدف؛ طلب الهدف يخضع لنطاقه المستقل. | `src/modules/families/module.ts:19`؛ `families/queries.ts:53–58,67–78`؛ `src/contracts/api.ts:57`. | `test/family-merged-redirect.test.ts:11–39` يثبت الرسالة والحالة ونطاق المصدر ونطاق الهدف المستقل والرد العام خارج النطاق و403 للمدرس. |

## حدود التغطية وتصحيح الصياغة

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- التطويل (U+0640) لا يقع ضمن المحارف التي يزيلها `normalizeTextValue` في `src/shared/text.ts:14–16`، كما أن `nameComparisonKey` في :37–38 لا يجرده أو يجرد التشكيل. اختلاف الاسمين بعد NFC يبقى اختلافًا في المقارنات المذكورة ما لم يوجد تطابق وفق شرط آخر. هذا استنتاج مباشر من الكود، لكن لم أجد اختبارًا يثبت حالة اختلاف التطويل/التشكيل فقط، لذلك لا أسجلها كخاصية مثبتة باختبار مستقل.
- قاعدة NULL تشمل `stage_history.note` من نفس الـ helper والـ INSERT المذكورين، لكن لا أدعي وجود اختبار مباشر للـ NULL عند إدخال ZWSP فقط في هذا المسار. اختبار `test/pipeline.test.ts:455–464` يثبت NULL بعد إخفاء الهوية، وهي حالة مختلفة.
- حذفت ادعاء «سطر audit واحد لكل استدعاء anonymize» كقاعدة عامة: `families/service.ts:765–793` يحتوي ست كتابات أعمال منها إجراء واحد `anonymize` أو `anonymize_again` على كيان families، و`families/import-privacy.ts:11–16` يضيف كتابتين؛ `src/worker/tx.ts:83–95` يضيف audit لكل tx.run. كذلك `families/service.ts:749–757,809` يستدعي التنظيف المتعلق بالأسرة وتنظيف audit؛ `src/worker/audit-redaction.ts:101–129,134–161,215–228` يسجل إيصالات مستقلة. يتفق ذلك مع `docs/AUDIT_RETENTION_OPTIONS.md:45–52`، فلا تغيير قرار. اختبار `test/audit-redaction.test.ts:38–48` يثبت زيادة سطر واحد لاستدعاء helper في fixture صغير فقط، لا للـ endpoint كله. لا يوجد في اختبارات الإعادة المقروءة assertion يحدد الإجمالي بواحد.

## اختبارات قبول مكتوبة — not run

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

إعادة استخدام الاختبارات المذكورة دون تعديلها. الحالات التالية لاستكمال تغطية الفجوات، لا قواعد جديدة أو ملفات اختبارات تنفيذية في مهمة docs-only:

- في `test/name-validator.test.ts` و`test/duplicate-confirm.test.ts` و`test/imports.test.ts`: أسماء وهمية تختلف فقط بتطويل أو تشكيل غير مكافئ بعد NFC تبقى مختلفة في المقارنة، مع بقاء حالات التكرار الفعلية مرفوضة/بحاجة لتأكيد حسب المسار الحالي.
- في `test/name-validator.test.ts`: لكل من families.notes وfamily_objections.note وstage_history.note، اختبر إدخال نص فارغ وZWSP فقط وتحقق من SQL NULL، مع حالة نص صحيح منظف؛ لا تعديل على الحقول المطلوبة. 
- في `test/families-anonymize.test.ts`: كرر إخفاء أسرة مع expected_updated_at قديم، تحقق من نجاح التنظيف والحدث وسطر إجراء families/anonymize_again الخاص بالطلب دون فرض عدد إجمالي واحد لسجلات audit. حافظ على حالات رفض أول طلب غير صالح وعلى اختبارات استكمال المحو.

كل ما سبق قراءة ثابتة واختبارات قبول مكتوبة. Tests/typecheck: **not run**. لا اختبارات حالية معدلة؛ لا تأكيد لنجاح الاختبارات أو لنتائج D1 الفعلي.
