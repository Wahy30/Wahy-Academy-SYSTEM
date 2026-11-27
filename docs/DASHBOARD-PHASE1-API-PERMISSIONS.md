# لوحة القرارات — مواصفات API والصلاحيات والخصوصية (المرحلة 1)

**تنبيه بشأن التفويض — غير متحقق منه:** عبارة «بتفويض من أحمد، المستخدم» محفوظة كتسمية منسوبة غير متحقق منها، وليست دليلًا على تفويض تاريخي أو ملكية قانونية أو إذن أو موافقة من المالك. أحمد (المستخدم، ليس مالكا قانونيا). أدلة المراجعة منفصلة ومحددة بنطاقها وSHA الفعلي أو المجهول صراحة.

**Delegation attribution — unverified:** the retained wording `delegated by Ahmed, the user` is an unverified attribution, not evidence of a historical delegation, legal ownership, authorization or owner approval. Review evidence is separate and scoped to the actual run/review and SHA, or explicitly unknown SHA.

**proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner**

**اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم؛ التفويض غير محقق)، غير مؤكد من المالك.** مراجعات 011 السابقة تُسجل كأدلة منفصلة على نطاقها، لا مراجعة لهذا التجميع ولا اعتماد المالك. أحمد (المستخدم، ليس مالكا قانونيا). هذه وثيقة تصميم فقط، جميع أسماء المسارات الجديدة والعقود والـmigration أدناه مقترحات وليست تنفيذًا.

## 1. الهدف والمراجع

لوحة واحدة، aggregate server-side، بدون قوائم أسر أو أسماء أطفال أو أي بيانات شخصية، بدون صلاحيات جديدة ضمنية. المرحلة 1 أرقام تشغيلية وتسويقية آمنة والتحصيل/المتأخرات للمالك والإدارة بعد استيفاء البوابات. CAC/CPA المدفوع وROAS/ROI مرحلة 2، وLTV/Payback مرحلة 3؛ إن ظهرت placeholders محلية ثابتة لها في المرحلة 1 تكون owner/admin فقط وقيمة null دون استدعاء metric-readiness، لا حساب فعلي ولا DTO جديد. لا تغيير ترتيب TASKS.md ولا تعريفات المال.

- مرجع التصميم الوحيد: `pilot/docs-dashboard-all-1` عند `24e1dcdf9a5060c5d873364c41336a223b80028f`؛ [تصميم اللوحة](DECISION-DASHBOARD-DESIGN.md) في نفس commit (Git blob `afb8def27c4140ebcd041fdb32dc6d2e4202ef04`) بتعديلات الاتساق الحالية فقط. مصدر استيراد هذه المواصفة `pilot/docs-dashboard-api-1` عند `5381e6df4802770b2bc0851bf78f3d935560c4ea`؛ ليس مرجع تصميم بديلًا. [مواصفة DTO](DASHBOARD-PHASE1-DTO-SPEC.md) هي عقد المرحلة 1 الوحيد ومثبت المجموعة؛ [ملحق CAC/LTV](DASHBOARD-PHASE1-CAC-LTV-PAYBACK.md) و[ملحق FX](FX-RATE-DECISION.md) في نفس commit. CLAUDE.md وTASKS.md وB26 تبقى المرجع الحاكم.
- مرجع الكود الثابت `pilot/claude-finance-routes-1` = `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e`؛ ليس ادعاء دمجه بالفرع الحالي. DTO المرحلة الأولى يحدد المفاتيح العشرة لا غير؛ لا استرجاع تصميم من فرع سابق. التثبيتات النهائية للملفات المرافقة في مواصفة DTO؛ لا hash دائري.
- الستة فقط من `src/contracts/types.ts::ROLES`: owner, admin, marketing, sales, coordinator, teacher؛ لا accountant role ولا alias له. المحاسب إن استشير في سياسة مالية لا يكتسب دورًا أو grant تلقائيًا.

## 2. الجرد الفعلي للصلاحيات والمسارات

| الملف/المسار الموجود | النطاق الفعلي أو القيد |
|---|---|
| `src/contracts/permissions.ts::ROLE_GRANTS/scopeFor` و`src/worker/rbac.ts::authorize` | owner = FULL، admin = FULL باستثناء users.manage وadSpend.manage. marketing: reports.read/all، adSpend.read/manage/all، subscriptions.aggregate/all، billing.revenueAggregate/all، export.aggregate/all. sales: reports.read/team، adSpend.read/all، families.read/own، teachers.read/all، trials.read/all، subscriptions.read/all، billing.recordPayment/all. coordinator: subscriptions.aggregate/all وtrials/subscriptions.read/all، بلا reports.read. teacher: subscriptions/trials/teachers.read/own وpayroll.read/own، بلا reports.read. authorize يحترم grant والنطاق، لكنه يسمح أيضًا token ذي scope مطابق بنطاق all؛ لذلك gate بشري إضافي للوحة مقترح (ليس حقيقة موجودة لكل route). |
| `src/modules/reports/module.ts`, service.ts | GET /reports/funnel?from&to، /reports/hours?month، /reports/stop-reasons?month كلها reports.read، requireAll يرفض team. owner/admin/marketing all؛ sales 403، coordinator/teacher بلا grant. Partial Task 10 — UNREVIEWED. funnel حد 31 يومًا وto حصري، converted انتقال paid/active لا first-paid. hours/stop-reasons يعيدان counts وsmall_sample وبعض samples=null، وstop-reasons يقارن شهرين؛ تحذير فقط وليس حجب خصوصية. لا تمرير response كما هو للوحة. |
| `src/modules/meta/module.ts`, service.ts::list/requireScope | GET /meta/spend?from&to&account&limit&cursor، adSpend.read/all؛ owner/admin/marketing/**sales** لهم وصول قائم. Q04: reviewer agent run المبلّغ عنه (scratch بلا commit): sales/marketing/admin 200؛ EGP فيه spend_charged وegp_per_usd؛ USD الحقلان null؛ coordinator/teacher 403. لا تشغيل مني؛ DD-O7 مفتوح. مسار GET /meta/spend الحالي يبقى مفتوحًا لدور المبيعات بصلاحية adSpend.read=all؛ التقييد على اللوحة فقط. صفوف إنفاق لا DTO لوحة؛ لا استعمال grant مستقل لتجاوز reports.team. |
| `src/modules/subscriptions/module.ts`, service.ts | GET /subscriptions/hours?month على subscriptions.aggregate (owner/admin/marketing/coordinator)، hoursReport عالمي؛ /subscriptions/capacity?teacher_id على subscriptions.read؛ response يتضمن teacher_id، teacher-own يتحقق من المدرس المرتبط بالجلسة. لا استعمال endpoint السعة الخام للوحة. /subscriptions، /lessons، /lesson-conflicts تفصيلية. |
| `src/modules/trials/module.ts`, families/service.ts | GET /trials و/trials/:id على trials.read، GET /families/:id تفصيلي؛ IDs وreport_plan/notes ونصوص وأسماء محتملة. لا إعادة استخدامها كـresponse ولا توسيعها. |
| `src/modules/billing/module.ts`, queries.ts, finance-auth.ts, ledger-common.ts | GET /billing/invoices و/payments على billing.read، قوائم cursor لا aggregate. billing.revenueAggregate للتسويق لا route تخدمه في الجرد السابق. GATES I/C/E/PR/PW تشترط grants متعددة وuser role owner/admin؛ gate A لصرف billing للـowner فقط رغم Meta grants؛ ledgerAuth يتحقق من actor بشري حي ونطاق billing.recordPayment. GET /billing/payroll/mine مسار teacher-own مستقل، ليس لوحة عامة. readLedgerReport خدمة بلا route في billing/module.ts. لا سياق owner مزيف ولا توسيع gate A. |
| `src/contracts/module.ts`, `src/worker/app.ts` | RouteDef.permission إلزامية؛ app يستدعي authorize، ومع GET يهيئ Tx readOnly. مسارات اللوحة الجديدة GET فقط لا كتابة/emit/enqueueJob/commit؛ لا تجاوز middleware. |

مصفوفة CLAUDE §11 تسمح للمبيعات بأرقام الفريق، للتسويق بإيراد مجمع، وللتنسيق بأرقام الاشتراكات التشغيلية ضمن اختصاصه. لا نبدل القاعدة القديمة ولا ندعي إلغاء grants؛ التقييد التالي خاص بلوحة القرارات الجديدة لحين DD-O7 وعقد revenueAggregate المعتمد. لا تغيير في المسارات القائمة في هذه المهمة.

## 3. المسارات المقترحة (كلها GET، لا تسجيل فعلي)

اختيار تصميمي: مسارات صغيرة حسب domain بدل endpoint واحد يعيد كل البيانات أو يستقبل SQL/metric/fields حرة. بادئة `/reports/dashboard/v1/` مقترحة، وClaude يحدد الاسم النهائي ومالك كل query. permissions أدناه مفاتيح **موجودة** مع gate إضافي مقترح؛ لا إنشاء permission أو تغيير عقد في هذا الـcommit. في كل مسار gate حقيقي user active + grant محدد + scope مطابق + role allowlist قبل قراءة DB. لا اعتماد token عام أو صلاحيات مشتقة من parameters.

| المسار المقترح | permission/gate المقترح | ما يعيده / المصدر الفعلي | حالة المرحلة 1 |
|---|---|---|---|
| /reports/dashboard/v1/ad-spend?month | reports.read/all + adSpend.read/all؛ owner/admin/marketing | meta_cost_per_conversation، meta_cost_per_lead — DTO §2؛ مصدر M، أساس spend معلن، native currency، حساب آمن دون campaign/ad IDs؛ لا جمع M/D أو parent/detail | مقترح؛ اكتمال المصدر والمقام والمصالحة؛ لا توسيع gate A |
| /reports/dashboard/v1/attribution?month | reports.read/all؛ owner/admin/marketing | attribution_coverage — DTO §3 و§3.1؛ acquisition families، exact six categories، لا payment joins أو raw IDs | مقترح؛ شهر Cairo مكتمل ثابت، whole-metric suppression، DD-O1/O2/O7 |
| /reports/dashboard/v1/trials?month | reports.read/all + trials.read/all؛ owner/admin/marketing | trial_outcomes، trial_no_show_rate — DTO §5؛ scheduled-attempt basis؛ report/offer timestamps، لا paid conversion أو family funnel | مقترح؛ distinct attempts، لا حذف إعادة الحجز أو unresolved؛ المقام كما في DTO |
| /reports/dashboard/v1/hours?month | reports.read/all؛ owner/admin/marketing | hours_churn، student_churn — DTO §4؛ owning hoursReport؛ لا raw reasons أو حقول خارج allowlist | مقترح؛ لا recalc من rounded fields أو خلط churn الأسرة؛ لا توسيع grant coordinator |
| /reports/dashboard/v1/collections?month | reports.read/all + billing.read/all؛ owner/admin فقط، وإذا استُخدمت ledger-protected reads: billing.recordPayment/all + live ledgerAuth | cash_collections، invoice_collection_rate، overdue_receivables — DTO §6؛ قبض/مرتجعات وتصحيحات نقدية، تسوية غير نقدية منفصلة، snapshot overdue الحالي؛ لا aging buckets | مقترح؛ A02/B20/DD-O6 ومصالحة وتغطية؛ null قبل الجاهزية |

### مؤجل بعد المرحلة 1، يحتاج DTO ومراجعة

المسارات التالية محفوظة للتصميم المستقبلي فقط، لا تسجيل ولا عقد أو مفاتيح DTO جديدة ضمن المرحلة 1. تشمل funnel لأنه أيضًا خارج المفاتيح العشرة، رغم وجود تقريره التشغيلي الحالي. لا يُفترض أن أي مسار من هذه المسارات قائم أو واجب التنفيذ الآن.

| المسار المقترح المؤجل | gate مبدئي غير معتمد | سبب التأجيل / نطاق مستقبلي |
|---|---|---|
| /reports/dashboard/v1/overview?month | reports.read/all؛ owner/admin/marketing بحسب gate كل جزء | Composite projection آمن فقط بعد عقد مستقل؛ لا قراءة finance أو capacity دون gate. لا توسيع DTO الحالي. |
| /reports/dashboard/v1/funnel?month | reports.read/all؛ owner/admin/marketing | فانل انتقالات المراحل؛ distinct canonical families، لا first-paid. /reports/funnel الموجود يبقى كما هو؛ لا DTO لوحة مخصص في المرحلة 1. |
| /reports/dashboard/v1/capacity | reports.read/all + teachers.read/all + subscriptions.read/all؛ owner/admin | سعة إجمالية وتعريف active snapshot/threshold؛ لا teacher_id أو أسماء أو أجور؛ marketing ليس له هذا المسار. |
| /reports/dashboard/v1/stop-reasons?month | reports.read/all؛ owner/admin/marketing بحسب عقد لاحق | أسباب توقف من allowlist بلا notes ومقارنة آمنة؛ /reports/stop-reasons الحالي لا يتغير. |
| /reports/dashboard/v1/metric-readiness?month | reports.read/all؛ owner/admin/marketing بحسب gate كل metric، والمال owner/admin فقط | Readiness projection مستقل؛ لا عدد خام أو حالة مصادر المال للتسويق. لا endpoint في المرحلة 1؛ كل DTO حالي يحمل availability/reason_code الخاص به. |
| /reports/dashboard/v1/fx-rate | reports.read/all + active human owner/admin فقط | سعر استرشادي owner-confirmed في chip مستقل؛ لا actor/evidence أو معاملات؛ لا marketing أو أي دور آخر. B26 مفتوح، لا كتابة أو fetch في GET. |

قرار المهندس الافتراضي، غير مؤكد من المالك: /fx-rate وشريحة السعر الاسترشادي للـowner وadmin فقط (تأكيد السعر owner فقط)؛ لا value أو chip لـmarketing أو sales أو coordinator أو teacher. مؤجل بعد المرحلة 1، يحتاج عقد DTO ومراجعة مستقلة، ولا تحويل في أي KPI. فحص مصدر الشاشة والاختبار عند `968df8fd268e8678f862fb0084f3ca18aab6e47f` أثبت أن القيمة لا تُمرر للتسويق (`canMetric(me,'cash_collections')`) وأن الاختبار يتوقع footer «سعر الصرف غير متاح» دون القيمة. إخفاء الشريحة ذاتها لغير الدورين هو قيد تصميمي مطلوب مستقبلًا، وليس نتيجة اختبار إخفاء footer أو تغيير runtime في هذا الـcommit.

ملاحظات: المرحلة 1 خمسة مسارات فقط تغطي عشرة metric_keys، كل مسار يعيد exact allowlist من DTO §2–6 دون صفوف خام أو keys إضافية. sales/team وcoordinator وteacher لا مسار لوحة جديد نشط. مسار GET /meta/spend الحالي يبقى مفتوحًا لدور المبيعات بصلاحية adSpend.read=all؛ التقييد على اللوحة فقط. بعد قرار DD-O7 يمكن اقتراح team-funnel بعقد مستقل لا fallback all/own؛ حتى ذلك لا تسجيل. لا raw drilldown أو export أو كتابة سعر. نموذج تأكيد السعر owner-only مؤجل بتكليف مستقل. أي overview مؤجل لا يقرأ قسمًا غير مأذون حتى بعد اعتماده.

### حدود الاستعلام والاستجابة

- phase 1 month=YYYY-MM (Cairo)، فترات شهرية ثابتة غير متداخلة؛ attribution_coverage لشهر مكتمل ثابت فقط مع snapshot واحد معتمد، لا فلاتر أو مقارنات تكشف الحجب. ad-spend ضمن حد المصدر 31 يومًا، end exclusive؛ الأشهر غير المكتملة لا تُعرض كنتيجة نهائية. overdue_receivables snapshot حالي حسب DTO §6.3. capacity وfx-rate وfunnel وcustom ranges مؤجلة؛ لا قبول silently ignored params.
- reject unknown/duplicate params (400 validation)، dates invalid/future بلا تعريف، group_by/fields/raw/ids/scope/currency conversion غير مدعومة، bound parameters وقائمة أبعاد ثابتة؛ لا client-driven columns. حد أولي مقترح للمخرجات 100 خلية/مسار (أقل عند الحاجة)، لا إرجاع subset مضلل؛ إذا تجاوزت السقف unavailable مع سبب أو تجميع أوسع آمن. لا cursor خام/صفوف transactions. لا GET يغير state.
- 401 بلا جلسة، 403 للدور/النطاق غير المصرح (ومنها team غير مدعوم)، 400 مدخل غير صالح؛ القيم غير المتاحة لمستخدم مصرح 200 + null/reason آمن. استخدم availability='unavailable' وreason_code='privacy_suppressed' عند الحجب، لا status=suppressed أو enum موازٍ. UI «غير متاح»؛ 0 فقط حقيقة مثبتة قابلة للنشر. لا تفاصيل عن وجود أسرة أو تكلفة محجوبة. تقارير خاصة؛ no-store للـbrowser/shared cache، وأي preaggregate داخلي versioned بلا raw IDs، gates قبل القراءة.
- مبالغ integer minor units، USD وEGP صفان منفصلان حتى لو أحدهما null. لا total/combined/equivalent/converted_minor عبر العملتين أو FX ضمن KPI. العقد الحصري هو DTO §1 وallowlists §2–6: metric_key، period، as_of، currency، n، n_unit، small_sample، availability، reason_code، source والحقول المحددة لكل مقياس فقط. لا value_minor/value_decimal عام أو definition/version/coverage/status/estimation_kind إضافية في Phase 1؛ تلك مقترحات مستقبلية في CAC لا عقد هذه المرحلة. لا n أو نسبة أو delta يفك حجبًا. أرقام ledger أحادي العملة لا تتغير.
- قرار المهندس الافتراضي، غير مؤكد من المالك: /fx-rate وشريحة السعر الاسترشادي للـowner وadmin فقط (تأكيد السعر owner فقط)؛ لا value أو chip لـmarketing أو sales أو coordinator أو teacher. مؤجل بعد المرحلة 1، يحتاج عقد DTO ومراجعة مستقلة، ولا تحويل في أي KPI. الشكل `{rate,as_of,source,rate_type,stale}` فكرة مستقلة في ملحق FX، ليس DTO معتمدًا أو جزءًا من المفاتيح العشرة. الخلاصة المجانية اقتراح غير محفوظ تلقائيًا؛ stale بعد 3 أيام Cairo مقترح، لا silent carry، no-rate غير متاح؛ فشل FX لا يحجب أي مقياس أصلي.

## 4. ما يظهر لكل دور (مصفوفة المرحلة 1)

**Part 44 — واقع التشغيل المبلّغ عنه على scratch dashboard-line (contract-4 + mutants-1)، لا سياسة معتمدة:** worker يمنح adSpend.read للـowner/admin/marketing/sales، وadSpend.manage للـowner/marketing. GET /api/meta/spend يعيد نفس الشكل للأدوار الأربعة، ويشمل spend_charged وegp_per_usd للتسويق؛ coordinator/teacher 403. لا مسار attribution مسجّل؛ تظهر صفوف ads_attribution بما فيها ctwa_clid الخام في GET /families/:id للـowner/admin/marketing/sales/coordinator؛ teacher 403. نطاق sales الخاص لم يُختبر. مسارات اللوحة المقترحة /attribution و/ad-spend و/collections تعطي 404 لكل الأدوار، وهو متسق مع بوابة الإصدار الحمراء وليس تحقق صلاحيات أو DTO. dashboard-3/4 يقصران meta_cost_* وattribution_coverage على owner/admin، والوثائق تقترح owner/admin/marketing للمسارين. **DD-O7 قرار منتج مفتوح غير مؤكد من المالك:** أي الجهات تغلب عند توحيد السلوك (الـworker الحالي أم الشاشة الأضيق أم العقد المقترح)؟ لا نختار هنا، ولا نعدل الصلاحيات أو الحقول أو العقد. [Part 44 — probe list §6.4](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#64-part-44--dashboard-line-scratch-findings). لا تشغيل جديد أو SHA لتجميعة scratch.

فحص ثابت إضافي عند dashboard-3 `080b39b3c9e636b23028dca2bec616d7caf5d800` وdashboard-4 `a8464ef3705e14cc77c2ed2b3c8160d2b7837ef3`: canMetric يطلب owner/admin وadSpend.read/all لمؤشرات الإعلان، وowner/admin وbilling.read/all وfamilies.read/all لتغطية الإسناد. لا تشغيل جديد. المصفوفة التالية اقتراح غير معتمد.

DD-O7 — قرار مفتوح غير مؤكد من المالك: قراءة `src/modules/reports/ui/dashboard/demo.ts::canMetric` و`DecisionDashboard.tsx` عند `968df8fd268e8678f862fb0084f3ca18aab6e47f` تثبت أن الشاشة الحالية تحصر `meta_cost_per_conversation` و`meta_cost_per_lead` في owner/admin مع adSpend.read=all، و`attribution_coverage` في owner/admin مع billing.read=all. بينما API-PERMISSIONS يقترح ad-spend وattribution للأدوار owner/admin/marketing مع grants المحددة. الشاشة أضيق (آمنة من جهة العرض)، وليس ذلك إثباتًا لأمان API غير المنفذ أو إذنًا بتوسيع الشاشة. هل يستمر القيد الأضيق أم يُعتمد العقد التشغيلي المقترح؟ يحتاج قرار المالك ومراجعة مستقلة؛ لا تعديل كود أو صلاحية أو DTO. ملاحظة قراءة مستقلة: الـdemo الحالي يسمي تغطية الأسر الدافعة `eligible_paid_families`، بينما DTO §3 يحدد acquisition-family `eligible_families` (paid-family مؤجل)، فلا يُعامل demo كعقد المرحلة 1. المصفوفة التالية اقتراح API، وليست وصفًا للشاشة الحالية. راجع [قائمة القبول والمقارنة صفًا بصف](DASHBOARD-PHASE1-ACCEPTANCE.md).

✓ = مقترح بعد اكتمال البيانات/gates والحجب؛ — = لا إرسال ولا عرض؛ «مؤجل» = لا مسار نشط في المرحلة 1؛ الأدوار المذكورة له هي المرشحة لاحقًا فقط بعد عقد ومراجعة؛ الأدوار غير المصرح لا تظهر لها placeholders مالية. لا استثناء لصاحب القرار من حجب الأسر.

| القسم | owner | admin | marketing | sales | coordinator | teacher |
|---|---|---|---|---|---|---|
| دخول اللوحة العامة | ✓ | ✓ | ✓ تشغيلي | — team مؤجل | — | — |
| التجارب/no-show (attempts، لا family funnel) | ✓ | ✓ | ✓ | — | — | — |
| فانل المراحل (مسار لوحة جديد) | مؤجل | مؤجل | مؤجل | — حتى عقد team | — | — |
| Meta spend/conversations/leads/CPL | ✓ | ✓ قراءة | ✓ | — في اللوحة؛ grant الحالي مستقل | — | — |
| تغطية الإسناد | ✓ | ✓ | ✓ | — | — | — |
| ساعات/توقف الطلاب والساعات | ✓ | ✓ | ✓ | — | — | — |
| سعة المدرسين الإجمالية | مؤجل | مؤجل | — | — | — | — |
| قبض/نسبة تحصيل/متأخرات (ثلاثة DTOs فقط) | ✓ مشروط | ✓ مشروط | — | — | — | — |
| CAC/LTV/Payback وROAS/ROI | مؤجل | مؤجل | — | — | — | — |
| FX معلوماتي /fx-rate وشريحة السعر | مؤجل: قراءة فقط | مؤجل: قراءة فقط | — | — | — | — |
| overview / stop-reasons / metric-readiness | مؤجل | مؤجل | مؤجل للأقسام المأذونة فقط | — | — | — |
| تصدير/طباعة | لا endpoint جديد؛ مستقبلًا aggregates آمنة وaudit | نفسه | فقط aggregate تشغيلي مصرح + audit مستقبلًا | — | — | — |
| تأكيد FX (خارج GET، مهمة لاحقة) | owner-only مقترح | — | — | — | — | — |

sales: مسار GET /meta/spend الحالي يبقى مفتوحًا لدور المبيعات بصلاحية adSpend.read=all؛ التقييد على اللوحة فقط. قرار المالك DD-O7: هل يبقى grant أم يُقيّد بمهمة RBAC منفصلة؟ reports.read/team لا يعني own أو all. marketing: billing.revenueAggregate/all في العقد ليس تصريحًا بإيراد اللوحة، يحتاج route وقرار جديد؛ لا كشف مدفوعات أو اشتراكات agreed_amount أو رواتب أو CAC. coordinator: شاشات الحضور والجدولة و/subscriptions/hours الحالية ضمن grant، لا اللوحة العامة. teacher: own مرتبط بالجلسة وملفه النشط، /billing/payroll/mine منفصل؛ لا أرقام مالية أو صفوف مدرسين الآخرين. لا دور محاسب. الأدوار الستة لا تتغير.

## 5. الخصوصية والقمع (DD-O7)

نتيجة Q04 من reviewer agent run (scratch بلا commit): GET /meta/spend الحالي أعطى sales وmarketing وadmin = 200، وفي صف EGP ظهر spend_charged وegp_per_usd، وفي صف USD الحقلان null؛ coordinator وteacher = 403. هذا تعارض مع تعميم عبارة «السعر owner/admin فقط»، وليس مع القيد المحدد لمسار /fx-rate وشريحة السعر الاسترشادي المؤجلين. السعر التاريخي في صف الإنفاق ليس السعر الاسترشادي المؤكد من المالك. DD-O7 قرار مفتوح: هل يبقى الوصول والحقول الحالية أم يضيقان بتكليف مستقل؟ لا تغيير للصلاحيات أو الحقول أو الحسابات، ولا اعتماد مالك. [نتائج المسبار §6.3](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#63-latest-reviewer-agent-run-scratch-observations--no-committed-execution). صرامة query validation المذكورة في هذه الوثيقة تخص المسارات الجديدة المقترحة فقط؛ لا ادعاء صرامة موحدة للـGETs القائمة. Q22 القديم استثناء منخفض الخطر في التشغيل المبلّغ عنه، وليس جزءًا من API اللوحة.

`src/worker/privacy.ts` هو سجل **تصنيف الأعمدة والملكية والإخفاء**، وليس allowlist عرض. يوجب CLAUDE §4 و`test/privacy-registry.test.ts` تسجيل كل جدول فيه family_id أو *_family_id (بما فيها referrals وmerged_from_family_id، وجدول families نفسه)، owner الوحدة الكاتبة، وتصنيف كل عمود مرة واحدة personal أو other؛ personal له cleared='null'|'redacted' وguarded trigger. REGISTRY_PERSONAL_COLUMNS يساهم في PERSONAL_FIELDS لمنع تسرب البيانات في events/jobs/audit. الاختبارات تتحقق من schema/ModuleDef.tables/handlers للدمج والإخفاء وfixtures والـguarded writes. لا نعدّل registry أو ModuleDef هنا.

أمثلة فعلية: children.name/notes، families.parent_name/email/state_city/notes/next_step، family_contacts.phone_e164، ads_attribution.ctwa_clid، stage_history.note، trials.report_plan، subscriptions.stop_note/pause_note، lessons/lesson_conflicts.note، tasks.title، payment_requests.reason_note هي personal؛ invoices/payments يحتفظان بالحقائق المالية وfamily_id ضمن other؛ stage_history يحتفظ بالمفاتيح والتواريخ. other لا يعني public أو مجهول الهوية: family_id/child_id/teacher_id، txn_ref_hash، actor IDs، exact timestamps، birth_year، source IDs، campaign_name/ad_name/free labels، allocations_json وexpense labels/description/evidence_ref لا تعرض في اللوحة. لا raw rows/SELECT * في response، ولا أسماء أو هواتف أو نصوص أو secrets أو identifiers/hashes حتى عند owner. لا استنساخ PII إلى analytics table أو jobs أو cache. معرّف حملة داخلي غير شخصي مقيد ومسموح فقط بعد مراجعة الإسناد؛ لا ctwa_clid أو raw اسم حملة. الإخفاء يمسح personal عبر الكارت canonical وكل الكروت المدموجة؛ لا حذف للأدلة المالية أو إعادة تسعير. استبعد deleted/merged/erased بحسب semantics المصدر؛ لا نعدّ الأسرة المدموجة مرتين ولا نخلط erased مع churn. إن احتفظ المصدر بحقائق تاريخية للتقارير، سياسة الإخفاء/إعادة احتساب التجميع/retention قرار مالك مع Claude؛ لا rewrite immutable ledger. سجل الخصوصية الحالي له subject family/teacher؛ teacher erasure غير منفذ، فلا ندعيه.

**قاعدة رقمية مقترحة (DD-O7):** k=20 أسرة canonical مميزة للخلايا الحساسة؛ ليس ضمان anonymization ولا سياسة معتمدة. **attribution_coverage في المرحلة 1** يتبع DTO §3.1 حرفيًا: n مجهول أو 0–19، أو أي فئة موجبة أو متممها 1–19، أو خطر استنتاج => حجب المؤشر كله؛ جميع الأعداد والنسبة وn وsmall_sample=null، availability='unavailable'، reason_code='privacy_suppressed'. metadata آمنة فقط، لا delta أو tooltip أو export/cache يفك الحجب. شهر Cairo مكتمل ثابت، snapshot واحد، لا فلاتر أو مقارنات قابلة للطرح. مع k=20 وأقل من 20 أسرة جديدة مؤهلة في الشهر ستبقى تغطية الإسناد «غير متاح» لفترة طويلة ما دام الحجم الشهري أقل من الحد؛ وحتى بلوغ 20 لا يضمن النشر إذا كانت فئة أو متممها صغيرًا. هذا أثر يجب أن يعرفه المالك قبل اعتماد DD-O7. لبقية المقاييس لا نغير وحدات n المحددة في DTO إلى أسر أو نستنتج عدد أسر من الأطفال/المحاولات/الإيصالات؛ إن تعذر إثبات أمان خلية حساسة تبقى unavailable لحين مراجعة DD-O7، لا fields جديدة. Meta counters غير الأسرية تحتفظ بتحذير small_sample حسب DTO؛ لا نشر n دقيق لخلية محجوبة. لا bypass لأي دور. السعة والفانل والأسباب وreadiness مؤجلة، تحتاج عقدًا ومراجعة منفصلين؛ لا قاعدة رقمية معتمدة لها هنا. لا تحويل null إلى 0 أو استنتاج من مسار آخر.

## 6. تخزين البيانات — migration على الورق فقط

| البيانات | الموجود / المطلوب |
|---|---|
| hours/trials/meta/attribution (funnel مؤجل) | الجداول قائمة؛ query projections للمفاتيح العشرة فقط آمنة وتغطية وreconciliation مطلوبة، لا جدول raw analytics جديد افتراضيًا. CLAUDE §5 يوصي daily_stats المحسوب يوميًا ومن الأحداث؛ لم نثبت جدول/عقد daily_stats جاهزًا لهذا الـdashboard في القراءة الحالية. Claude يراجع الموجود أولًا؛ إن احتاج preaggregate جديدًا، grain ثابت (month/day، metric_key، currency إن انطبق، dimensions approved، scope_key غير شخصي، definition/version، cutoff، value، n_internal، coverage، status) بدون family_id أو صف لكل فرد. لا جمع daily distinct لعمل monthly distinct أو حفظ مجموع محجوب في DTO. لا تخزين متممات قابلة للاستخراج. لا migration إضافية مقررة قبل قياس الأداء. |
| التحصيل/المتأخرات | حقائق invoices/payments/refunds/credit/journal موجودة؛ تاريخ الاستحقاق التاريخي وsource coverage/mapping ومصالحة ناقصة. لا نفترض جدول snapshot أو حقل جديد بعينه؛ قرار A02/B20 وClaude قبل تصميمه. |
| CAC/LTV/Payback | مؤجلة، حقول/تخصيص cohort وcost/coverage تحتاج قرارات الوثيقة السابقة؛ لا جدول في المرحلة 1 لهذه الأرقام. |
| FX (مؤجل بعد المرحلة 1) | **جدول جديد مستقل append-only مقترح `fx_rate_versions`**؛ types.ts به تعليق exchange_rates، لا عقد جدول FX مثبت. ad_spend_daily.egp_per_usd سعر صف EGP اختياري، USD NULL، لا مصدر عام ولا تعديل/backfill. migration اسم مقترح `migrations/<next_available>_fx_rate_versions.sql` فقط على الورق، رقمها يحدده Claude بعد فحص آخر migrations الفعلية. |

### تصميم منطقي مؤجل لـ fx_rate_versions (ليس SQL منفذًا أو DTO مرحلة 1)

| الحقل | القاعدة |
|---|---|
| id | TEXT ULID PK |
| effective_date, base_currency, quote_currency | تاريخ سريان Cairo صالح غير مستقبلي عند التأكيد؛ USD→EGP فقط |
| rate_type, rate_decimal | allowlist official_mid/official_buy/official_sell/blended_reference مقترحة، وخيار سعر البنك الفعلي المطبق على المبلغ المستلم غير معتمد حسب قرار ج في FX؛ decimal canonical موجب محدود أو scaled integer، لا float |
| source, provider, evidence_ref | manual/suggested حسب طريقة الإدخال، provider/reference موثق غير شخصي ومقيد؛ لا raw payload/PII؛ لا تخزين اقتراح feed قبل التأكيد |
| entered_by, confirmed_by, created_by, created_at, confirmed_at | actor حقيقي owner عند التأكيد، UTC timestamps، audit داخلي؛ لا عرض actor/evidence في DTO. لا انتحال أو تسجيل آلي |
| revision, supersedes_id, reason_code, idempotency_key_hash | سلسلة خطية immutable؛ revision>=1، أول صف supersedes_id=null، correction يشير للسابق الفعّال لنفس المفتاح مع سبب وتأكيد؛ hash داخلي لا في API |

الهوية المنطقية (effective_date,pair,rate_type)، UNIQUE عليها لأول صف فقط + UNIQUE(key,revision) لجميع الإصدارات + UNIQUE(supersedes_id) لعدم التفرع؛ لا UNIQUE ثلاثي يمنع التصحيح. index pair/type/date/revision وidempotency؛ view فعّال لا يغير صفًا سابقًا. guards ضد UPDATE/DELETE/INSERT OR REPLACE بما في ذلك PK/unique collision، تحقق same key/version, decimal/actor/تاريخ، replay idempotent، commit-time effective period lock. لا updated_at mutable أو soft-delete؛ الاستثناء من BASE يوثق مثل سجلات ledger append-only بعد مراجعة Claude. لا family_id أو *_family_id في جدول FX، لذلك لا يخضع لإلزام family-ref بحد ذاته؛ **مع ذلك أوصي بتسجيله في privacy.ts كجدول غير family-linked، owner الوحدة يحددها Claude (اقتراح billing)، appendOnly:true، personal:{} وother لكل الأعمدة بعد مراجعة actor/evidence**، مثل ledger tables، واختبار registry ownership. لا حق في كشف بيانات actor بسبب other. لو ظهر أي جدول جديد فيه مرجع أسرة يلزم registry + ownership/merge/anonymized/guarded fixtures كاملة قبل التطبيق؛ لا تخزين PII في preaggregate ولو لم يحمل اسم family_id.

سعر مؤكد فقط يُقرأ بالـGET المؤجل، owner/admin فقط؛ أي تصحيح صف جديد وتأكيد owner مستقل. no auto-save أو carry-forward. لا صف يغير أرقام فترة مغلقة؛ فحص `ledger_effective_period_locks` عند commit (0030 + 0033)، لا فتح فترة من FX ولا إعادة تسعير، ولا ملء يوم مغلق مفقود مؤثر في تقرير. الإغلاق لا يعتمد على وجود FX؛ سعر اليوم لا يؤثر في تقرير قديم. إن أُقر تقدير مستقبلي بعقد مستقل يحتاج frozen rate_id/value/cutoff/version، ليس جزءًا من هذه المرحلة. لا تحويل ولا FX في ledger أو KPI. لا migration ملف فعلي، ولا seed ولا job.

## 7. التنفيذ المستقبلي والقبول

Claude Code وحده بعد إذن أحمد يتولى contracts/*، dispatcher، worker/RBAC، ModuleDef/module.ts، privacy.ts، migration والـhandlers وintegration adapter وjobs؛ هذه الوثيقة لا تعدلها ولا تفرض تسجيل مسار. reuse read-only owning-module queries؛ no cross-write. budget free-only: indexed date/FK، bounded batches، daily_stats وفق الموجود وCLAUDE، لا full scan للـevents، لا Cron ثالث، لا fetch لكل قارئ، لا خدمة مدفوعة. أي اقتراح FX عند الطلب في نموذج owner (read-only transient) يحتاج integration review؛ لا كتابة في dashboard GET. لا بيانات حقيقية في tests/prompts/logs.

| اختبار قبول مستقبلي (وهمي فقط) | النتيجة |
|---|---|
| مصفوفة الستة أدوار لكل مسار من الخمسة في المرحلة 1 + anonymous/token | فقط allowlist/gates؛ 401 أو 403 للباقي، team غير مدعوم حتى قرار، no fabricated actor، gate قبل query. |
| marketing وsales ومحاولة طلب collections/CAC/مال عبر params أو مسار غير مسجل | 403 للمسار المالي المسجل أو غياب المسار المؤجل؛ لا حقول مالية أو تجاوز grant revenueAggregate/billing.recordPayment. مسار GET /meta/spend الحالي يبقى مفتوحًا لدور المبيعات بصلاحية adSpend.read=all؛ التقييد على اللوحة فقط. |
| coordinator/teacher وطلب dashboard، teacher own operational موجود | رفض لوحة عامة، لا رفع own إلى all، لا teacher_id من العميل للوحة. |
| fixture بـnotes/أسماء/ctwa_clid/phone/IDs/hash/free labels | DTO/schema allowlist لكل دور لا تسرب، حتى owner؛ logs/cache/export/errors آمنة؛ no raw drilldown. |
| n=1/19/20، n مجهول، صفر مثبت، numerator/complement=1، مقارنة شهرين/مسارين | suppression وsecondary suppression مشتركة؛ لا استنتاج ولا n دقيق؛ null لا 0، لا تغيير sample إلى رقم مخترع. |
| queries غير صالحة أو مكررة، نطاق متداخل، output cap، missing source/ledger unreconciled | validation أو unavailable دون subtotal، no silent filter؛ no partial data على أنها كاملة. |
| fixture بعملتين في المرحلة 1 | صفان ماليان فقط، لا total مختلط أو rate داخل money row أو KPI؛ لا FX dependency أو طلب لمسار /fx-rate. |
| بعد المرحلة 1 فقط: FX read / role / correction / replay / close race | owner/admin فقط يقرآن السعر وتظهر الشريحة؛ باقي الأدوار لا payload أو chip. تأكيد owner فقط audited؛ صف جديد، منع overwrite/delete/replace والتصحيح المؤثر في locked period؛ لا backfill Meta ولا تعديل journal؛ يحتاج عقدًا ومراجعة مستقلة. |
| family merge/erasure + registry/schema tests | لا double count، لا إعادة كشف personal على canonical/merged، لا rewrite immutable facts؛ أي family-linked table مصنف ومالك ومعالجاته واختباراته. |
| نطاق DTO والـroutes المؤجلة | exact ten metric_keys عبر خمسة مسارات؛ لا تسجيل overview/funnel/capacity/stop-reasons/metric-readiness/fx-rate في المرحلة 1. CAC/LTV/payback placeholders محلية null للمالك/admin فقط دون API أو قيمة فعلية. |

قرارات مفتوحة: DD-O7 team/صلاحية sales adSpend/revenueAggregate/الحجب/تصدير، عتبة السعة الإضافية (مؤجلة)؛ DD-O1/O2 تعريف cohort/attribution؛ A02/B20 وتصحيح/تحصيل؛ B26 نوع ومصدر السعر وتاريخ السريان والصلاحية والتقادم؛ owner/admin-only read قرار مهندس افتراضي غير مؤكد، مؤجل بعد المرحلة 1؛ اعتماد month-only/route names/response cap وعقد DTO عند Claude والمالك. لا ادعاء قرار مالك. لم تُشغّل الاختبارات أو DB، لم يُنفذ migration، لا تعديل src/contracts/dispatcher/module.ts أو permissions/privacy.ts أو main، لا merge/deploy/spend، commit وثائق واحد. مراجعة 011 لهذا الـcommit مطلوبة لاحقًا.
