# لوحة القرارات — مواصفات API والصلاحيات والخصوصية (المرحلة 1)

**proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner**

**اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم)، مراجعة الـ011، غير مؤكد من المالك.** المراجعة المقصودة هي مراجعات 011 السابقة التي نقلها أحمد؛ لا ادعاء بمراجعته هذا الـcommit الجديد أو اعتماده. أحمد المستخدم وليس مالكًا قانونيًا. هذه وثيقة تصميم فقط، جميع أسماء المسارات الجديدة والعقود والـmigration أدناه مقترحات وليست تنفيذًا.

## 1. الهدف والمراجع

لوحة واحدة، aggregate server-side، بدون قوائم أسر أو أسماء أطفال أو أي بيانات شخصية، بدون صلاحيات جديدة ضمنية. المرحلة 1 أرقام تشغيلية وتسويقية آمنة والتحصيل/المتأخرات للمالك والإدارة بعد استيفاء البوابات. CAC/CPA المدفوع وROAS/ROI مرحلة 2، وLTV/Payback مرحلة 3؛ إن ظهرت حالات جاهزية لها في المرحلة 1 تكون owner/admin فقط وقيمة null، لا حساب فعلي. لا تغيير ترتيب TASKS.md ولا تعريفات المال.

- قاعدة الوثائق `pilot/docs-dashboard-cac-1` = `a15171778f5dd084920a05b35b6c4f0d50656353` (طابق رأس الفرع عند الفحص). قرئت CLAUDE.md §4/5/11/12، TASKS.md، [تصميم اللوحة](DECISION-DASHBOARD-DESIGN.md) و[مواصفات CAC/LTV/Payback](DASHBOARD-PHASE1-CAC-LTV-PAYBACK.md)، وB26 في OWNER-DECISIONS.md.
- مرجع الكود الثابت `pilot/claude-finance-routes-1` = `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e`؛ ليس ادعاء دمجه بالفرع الحالي. ملحق FX المقروء من الفرع المنفصل `pilot/docs-fx-1` عند `5aeef19cccbfd8efb257d711ca2b17386230adc4`، لا merge. DASHBOARD-PHASE1-DTO-SPEC.md غير موجود في فرع الأساس؛ هذه المواصفات لا تستبدل عقدًا موازيًا غير مقروء.
- الستة فقط من `src/contracts/types.ts::ROLES`: owner, admin, marketing, sales, coordinator, teacher؛ لا accountant role ولا alias له. المحاسب إن استشير في سياسة مالية لا يكتسب دورًا أو grant تلقائيًا.

## 2. الجرد الفعلي للصلاحيات والمسارات

| الملف/المسار الموجود | النطاق الفعلي أو القيد |
|---|---|
| `src/contracts/permissions.ts::ROLE_GRANTS/scopeFor` و`src/worker/rbac.ts::authorize` | owner = FULL، admin = FULL باستثناء users.manage وadSpend.manage. marketing: reports.read/all، adSpend.read/manage/all، subscriptions.aggregate/all، billing.revenueAggregate/all، export.aggregate/all. sales: reports.read/team، adSpend.read/all، families.read/own، trials.read/all، subscriptions.read/all، billing.recordPayment/all. coordinator: subscriptions.aggregate/all وtrials/subscriptions.read/all، بلا reports.read. teacher: subscriptions/trials/teachers.read/own وpayroll.read/own، بلا reports.read. authorize يحترم grant والنطاق، لكنه يسمح أيضًا token ذي scope مطابق بنطاق all؛ لذلك gate بشري إضافي للوحة مقترح (ليس حقيقة موجودة لكل route). |
| `src/modules/reports/module.ts`, service.ts | GET /reports/funnel?from&to، /reports/hours?month، /reports/stop-reasons?month كلها reports.read، requireAll يرفض team. owner/admin/marketing all؛ sales 403، coordinator/teacher بلا grant. Partial Task 10 — UNREVIEWED. funnel حد 31 يومًا وto حصري، converted انتقال paid/active لا first-paid. hours/stop-reasons يعيدان counts وsmall_sample وبعض samples=null، وstop-reasons يقارن شهرين؛ تحذير فقط وليس حجب خصوصية. لا تمرير response كما هو للوحة. |
| `src/modules/meta/module.ts`, service.ts::list/requireScope | GET /meta/spend?from&to&account&limit&cursor، adSpend.read/all؛ owner/admin/marketing/**sales** لهم وصول قائم. probe S=200 منقول من 011، لم يُشغّل هنا. صفوف إنفاق لا DTO لوحة؛ لا استعمال grant مستقل لتجاوز reports.team. |
| `src/modules/subscriptions/module.ts`, service.ts | GET /subscriptions/hours?month على subscriptions.aggregate (owner/admin/marketing/coordinator)، hoursReport عالمي؛ /subscriptions/capacity?teacher_id على subscriptions.read؛ response يتضمن teacher_id، teacher-own يتحقق من المدرس المرتبط بالجلسة. لا استعمال endpoint السعة الخام للوحة. /subscriptions، /lessons، /lesson-conflicts تفصيلية. |
| `src/modules/trials/module.ts`, families/service.ts | GET /trials و/trials/:id على trials.read، GET /families/:id تفصيلي؛ IDs وreport_plan/notes ونصوص وأسماء محتملة. لا إعادة استخدامها كـresponse ولا توسيعها. |
| `src/modules/billing/module.ts`, queries.ts, finance-auth.ts, ledger-common.ts | GET /billing/invoices و/payments على billing.read، قوائم cursor لا aggregate. billing.revenueAggregate للتسويق لا route تخدمه في الجرد السابق. GATES I/C/E/PR/PW تشترط grants متعددة وuser role owner/admin؛ gate A لصرف billing للـowner فقط رغم Meta grants؛ ledgerAuth يتحقق من actor بشري حي ونطاق billing.recordPayment. GET /billing/payroll/mine مسار teacher-own مستقل، ليس لوحة عامة. readLedgerReport خدمة بلا route في billing/module.ts. لا سياق owner مزيف ولا توسيع gate A. |
| `src/contracts/module.ts`, `src/worker/app.ts` | RouteDef.permission إلزامية؛ app يستدعي authorize، ومع GET يهيئ Tx readOnly. مسارات اللوحة الجديدة GET فقط لا كتابة/emit/enqueueJob/commit؛ لا تجاوز middleware. |

مصفوفة CLAUDE §11 تسمح للمبيعات بأرقام الفريق، للتسويق بإيراد مجمع، وللتنسيق بأرقام الاشتراكات التشغيلية ضمن اختصاصه. لا نبدل القاعدة القديمة ولا ندعي إلغاء grants؛ التقييد التالي خاص بلوحة القرارات الجديدة لحين DD-O7 وعقد revenueAggregate المعتمد. لا تغيير في المسارات القائمة في هذه المهمة.

## 3. المسارات المقترحة (كلها GET، لا تسجيل فعلي)

اختيار تصميمي: مسارات صغيرة حسب domain بدل endpoint واحد يعيد كل البيانات أو يستقبل SQL/metric/fields حرة. بادئة `/reports/dashboard/v1/` مقترحة، وClaude يحدد الاسم النهائي ومالك كل query. permissions أدناه مفاتيح **موجودة** مع gate إضافي مقترح؛ لا إنشاء permission أو تغيير عقد في هذا الـcommit. في كل مسار gate حقيقي user active + grant محدد + scope مطابق + role allowlist قبل قراءة DB. لا اعتماد token عام أو صلاحيات مشتقة من parameters.

| المسار المقترح | permission/gate المقترح | ما يعيده / المصدر الفعلي | حالة المرحلة 1 |
|---|---|---|---|
| /reports/dashboard/v1/overview?month | reports.read/all؛ owner/admin/marketing | بطاقة تشغيلية آمنة مختصرة حسب الدور، من queries المشتركة أدناه؛ marketing لا financial status أو أرقام مالية، ولا بيانات أوسع من المسارات المختصة | جديد؛ اختياري للتجميع الآمن بدون رفع صلاحيات |
| /reports/dashboard/v1/funnel?month | reports.read/all؛ owner/admin/marketing | entered by stage وconverted بعنوان انتقالات، لا أول دفع ولا conversion rate غير مثبت؛ pipeline/queries.ts::funnelCounts وreports/service.ts؛ distinct canonical families قبل الحجب | مصدر موجود؛ يلزم query counts خاصة وDTO آمن؛ لا اعتماد small_sample الحالي كحجب |
| /reports/dashboard/v1/ad-spend?month | reports.read/all + adSpend.read/all؛ owner/admin/marketing | Meta spend أو spend_charged كأساس معلن واحد، conversations/leads وCPL/تكلفة المحادثة، لكل عملة وdimension مسموح؛ meta queries + 0021. account-level فقط في الإطلاق الأول؛ campaign عند اعتماد الحجب/mapping | مصدر M موجود؛ لا جمع M/D أو parent/detail، اكتمال الأيام/الصفحات، لا استدعاء gate A بتفويض marketing |
| /reports/dashboard/v1/attribution?month | reports.read/all + families.read/all؛ owner/admin/marketing | coverage وknown/unknown/organic/referral؛ families/ads_attribution + mapping M/D؛ بدون ctwa_clid أو معرّفات أسر أو free-text؛ unknown label ثابت | جديد؛ تعريف الفوج والتغطية DD-O1/O2؛ null عند غياب الدليل أو حجب |
| /reports/dashboard/v1/trials?month | reports.read/all + trials.read/all؛ owner/admin/marketing | counts booked/attended/no_show/rescheduled/cancelled حسب تعريف الحدث، no-show بمقام معتمد؛ trials/queries.ts، schema 0014؛ لا conversion مدفوع | aggregate جديد؛ عدم عد rebook مرتين دون تعريف؛ فحص n الأسر |
| /reports/dashboard/v1/hours?month | reports.read/all + subscriptions.aggregate/all؛ owner/admin/marketing | opening/closing، added/lost/reduced/erased، held/reserved، student/hour churn مع تعريف وعينات؛ subscriptions/queries.ts::hoursReport | المصدر موجود؛ يحتاج عد أسر لكل خلية لا مجرد sample طلاب؛ stop_reason codes من allowlist |
| /reports/dashboard/v1/stop-reasons?month | نفس hours | أسباب الإيقاف المسموح بها دون notes؛ comparisons شهر مكتمل مقابل سابق فقط إن كلاهما ومتمماته آمنة | مصدر موجود؛ حجب إضافي للقيم وdeltas والأسباب النادرة |
| /reports/dashboard/v1/capacity | reports.read/all + teachers.read/all + subscriptions.read/all؛ owner/admin | سعة إجمالية عبر المدرسين النشطين، عدد/نسبة قرب الحد وused/capacity؛ subscriptions/booking.ts, service.ts::capacity؛ لا teacher_id أو أسماء/أجور أو صف لكل مدرس | جديد، يحتاج aggregate + تعريف active snapshot/threshold؛ لا تغيير قاعدة الحجز. marketing لا teachers.read؛ لا إتاحة لهذا المسار له الآن |
| /reports/dashboard/v1/collections?month | reports.read/all + billing.read/all، user owner/admin، gate مالي حي مع صلاحيات ledger الفعلية حيث تستخدم الخدمة | قبض/مرتجعات/تسوية غير نقدية منفصلة، التحصيل والمتأخرات وأعمارها، USD/EGP rows؛ billing/queries.ts, refunds.ts, credit-notes.ts, overdue-planner.ts, ledger-reports.ts | جديد؛ لا route تقرير حالي؛ A02/B20 ومصالحة، التاريخ الخام/posted منفصل، historical balance ناقص؛ null قبل الجاهزية |
| /reports/dashboard/v1/metric-readiness?month | reports.read/all؛ owner/admin/marketing بقائمة مصرح بها، المالية owner/admin + billing.read/all/gate | source completeness، freshness وسبب عدم الإتاحة للـmetric المأذون فقط؛ owner/admin يمكنهما رؤية readiness CAC/LTV/Payback بقيمة null؛ marketing لا يرى حالة مصادر المال | جديد؛ لا كشف counts خام أو تفاصيل SQL/errors؛ لا health POST من UI |
| /reports/dashboard/v1/fx-rate | reports.read/all؛ owner/admin/marketing | كائن مستقل للسعر المؤكد الاسترشادي فقط: rate/as_of/source/rate_type/stale؛ لا actor/evidence أو معاملات | جديد؛ يعتمد على جدول منفصل وقرار B26؛ null عند غياب السعر، لا fetch أو كتابة في GET |

ملاحظات: overview لا يقرأ collections/capacity إذا gate الخاص بهما غير متحقق؛ أي composite يعيد فقط projection المسموح لكل metric قبل query. لا تكرار تحصيل عبر عدة endpoints بأرقام متعارضة. sales/team وcoordinator وteacher لا مسار جديد نشط في المرحلة 1. بعد قرار DD-O7 يمكن اقتراح `/reports/dashboard/v1/team-funnel?month` لـsales reports.read/team فقط بعقد تعريف team/عضوية فعالة من الخادم، لا team_id/assignee_id من client ولا fallback all/own؛ وحتى ذلك 403/غير مسجل. التنسيق والمدرس يستمران في شاشاتهم الحالية؛ أي لوحة تشغيلية منفصلة مستقبلًا تحتاج نطاقها وقرارها، لا grant reports.read/all لهم. لا raw drilldown أو export endpoint جديد أو endpoint كتابة سعر ضمن هذا النطاق. نموذج تأكيد السعر owner-only لاحقًا بتكليف مستقل وCSRF/audit.

### حدود الاستعلام والاستجابة

- phase 1 month=YYYY-MM (Cairo) وفترات شهرية ثابتة غير متداخلة، بدل range حر قابل للطرح. funnel/ad-spend تعاد صياغة استعلاماتهما server-side ضمن حد المصدر 31 يومًا، end exclusive؛ months الحالية تعرض حتى cutoff صريح وبلا مقارنة نهائية حتى الاكتمال. لا month في capacity/fx snapshot. مقارنة شهرين ثابتين فقط بعد تطبيق الحجب المشترك. دعم custom ranges المذكور في التصميم العام مؤجل حتى حماية differencing؛ لا قبول silently ignored params.
- reject unknown/duplicate params (400 validation)، dates invalid/future بلا تعريف، group_by/fields/raw/ids/scope/currency conversion غير مدعومة، bound parameters وقائمة أبعاد ثابتة؛ لا client-driven columns. حد أولي مقترح للمخرجات 100 خلية/مسار (أقل عند الحاجة)، لا إرجاع subset مضلل؛ إذا تجاوزت السقف unavailable مع سبب أو تجميع أوسع آمن. لا cursor خام/صفوف transactions. لا GET يغير state.
- 401 بلا جلسة، 403 للدور/النطاق غير المصرح (ومنها team غير مدعوم)، 400 مدخل غير صالح؛ القيم غير المتاحة لمستخدم مصرح 200 + null/reason آمن. لا تفاصيل تعرف بوجود أسرة أو تكلفة محجوبة. status=unavailable للبيانات، suppressed للخصوصية؛ UI «غير متاح»؛ 0 فقط قيمة مثبتة قابلة للنشر. أخطاء الخدمة لا تعرض SQL أو raw response. تقارير خاصة؛ no-store للـbrowser/shared cache، أي preaggregate داخلي versioned لا يخلط scope أو يحمل raw IDs، validate gates قبل القراءة.
- مبالغ integer minor units، USD وEGP صفان منفصلان حتى لو أحدهما null. لا total/combined/equivalent/converted_minor في DTO اللوحة، لا FX ضمن أي KPI. عقد status/value موحد مع وثيقة CAC؛ value_minor للمبلغ أو value_decimal للمدة/ratio/ساعات مع discriminant unit، count integer؛ null عند unavailable/suppressed. الحقول الآمنة: metric_key، definition/version، unit/currency، from/to/as_of، basis، source/version، coverage، n، small_sample، status/reason_code، estimation_kind إن انطبق؛ dimensions من codes معتمدة فقط. لا تقديرات LTV بالمرحلة الأولى. لا n/coverage أو delta إذا يكشف خلية محجوبة. أرقام المصدر داخل ledger أحادي العملة لا تتغير.
- DTO السعر مستقل `{rate,as_of,source,rate_type,stale}` مع confirmed_at اختياري غير شخصي؛ rate decimal string أو null. Chip في تذييل مستقل «سعر استرشادي — غير محاسبي»، بدون خانة في صف المال. المصدر اليدوي المؤكد owner مرجع، الخلاصة المجانية اقتراح غير محفوظ تلقائيًا. stale بعد 3 أيام Cairo مقترح، لا silent carry، no-rate غير متاح، فشل FX لا يحجب أي مقياس أصلي.

## 4. ما يظهر لكل دور (مصفوفة المرحلة 1)

✓ = مقترح بعد اكتمال البيانات/gates والحجب؛ — = لا إرسال ولا عرض؛ «مؤجل» = غير متاح للمالك/admin فقط؛ الأدوار غير المصرح لا تظهر لها placeholders مالية. لا استثناء لصاحب القرار من حجب الأسر.

| القسم | owner | admin | marketing | sales | coordinator | teacher |
|---|---|---|---|---|---|---|
| دخول اللوحة العامة | ✓ | ✓ | ✓ تشغيلي | — team مؤجل | — | — |
| funnel/التجارب/no-show | ✓ | ✓ | ✓ | — حتى عقد team | — | — |
| Meta spend/conversations/leads/CPL | ✓ | ✓ قراءة | ✓ | — في اللوحة؛ grant الحالي مستقل | — | — |
| تغطية الإسناد | ✓ | ✓ | ✓ | — | — | — |
| ساعات/توقف الطلاب والساعات | ✓ | ✓ | ✓ | — | — | — |
| سعة المدرسين الإجمالية | ✓ | ✓ | — | — | — | — |
| قبض/تحصيل/متأخرات/مال | ✓ مشروط | ✓ مشروط | — | — | — | — |
| CAC/LTV/Payback وROAS/ROI | مؤجل | مؤجل | — | — | — | — |
| FX معلوماتي | ✓ | ✓ قراءة | ✓ قراءة | — | — | — |
| جودة البيانات | كل مصادره المأذونة | كل مصادره المأذونة | مصادره التشغيلية فقط | — | — | — |
| تصدير/طباعة | لا endpoint جديد؛ مستقبلًا aggregates آمنة وaudit | نفسه | فقط aggregate تشغيلي مصرح + audit مستقبلًا | — | — | — |
| تأكيد FX (خارج GET، مهمة لاحقة) | owner-only مقترح | — | — | — | — | — |

sales: يبقى adSpend.read/all وGET /meta/spend القائم كما هو؛ إخفاؤه من اللوحة لا يزيل وصول API. قرار المالك DD-O7: هل يبقى grant أم يُقيّد بمهمة RBAC منفصلة؟ reports.read/team لا يعني own أو all. marketing: billing.revenueAggregate/all في العقد ليس تصريحًا بإيراد اللوحة، يحتاج route وقرار جديد؛ لا كشف مدفوعات أو اشتراكات agreed_amount أو رواتب أو CAC. coordinator: شاشات الحضور والجدولة و/subscriptions/hours الحالية ضمن grant، لا اللوحة العامة. teacher: own مرتبط بالجلسة وملفه النشط، /billing/payroll/mine منفصل؛ لا أرقام مالية أو صفوف مدرسين الآخرين. لا دور محاسب. الأدوار الستة لا تتغير.

## 5. الخصوصية والقمع (DD-O7)

`src/worker/privacy.ts` هو سجل **تصنيف الأعمدة والملكية والإخفاء**، وليس allowlist عرض. يوجب CLAUDE §4 و`test/privacy-registry.test.ts` تسجيل كل جدول فيه family_id أو *_family_id (بما فيها referrals وmerged_from_family_id، وجدول families نفسه)، owner الوحدة الكاتبة، وتصنيف كل عمود مرة واحدة personal أو other؛ personal له cleared='null'|'redacted' وguarded trigger. REGISTRY_PERSONAL_COLUMNS يساهم في PERSONAL_FIELDS لمنع تسرب البيانات في events/jobs/audit. الاختبارات تتحقق من schema/ModuleDef.tables/handlers للدمج والإخفاء وfixtures والـguarded writes. لا نعدّل registry أو ModuleDef هنا.

أمثلة فعلية: children.name/notes، families.parent_name/email/state_city/notes/next_step، family_contacts.phone_e164، ads_attribution.ctwa_clid، stage_history.note، trials.report_plan، subscriptions.stop_note/pause_note، lessons/lesson_conflicts.note، tasks.title، payment_requests.reason_note هي personal؛ invoices/payments يحتفظان بالحقائق المالية وfamily_id ضمن other؛ stage_history يحتفظ بالمفاتيح والتواريخ. other لا يعني public أو مجهول الهوية: family_id/child_id/teacher_id، txn_ref_hash، actor IDs، exact timestamps، birth_year، source IDs، campaign_name/ad_name/free labels، allocations_json وexpense labels/description/evidence_ref لا تعرض في اللوحة. لا raw rows/SELECT * في response، ولا أسماء أو هواتف أو نصوص أو secrets أو identifiers/hashes حتى عند owner. لا استنساخ PII إلى analytics table أو jobs أو cache. معرّف حملة داخلي غير شخصي مقيد ومسموح فقط بعد مراجعة الإسناد؛ لا ctwa_clid أو raw اسم حملة. الإخفاء يمسح personal عبر الكارت canonical وكل الكروت المدموجة؛ لا حذف للأدلة المالية أو إعادة تسعير. استبعد deleted/merged/erased بحسب semantics المصدر؛ لا نعدّ الأسرة المدموجة مرتين ولا نخلط erased مع churn. إن احتفظ المصدر بحقائق تاريخية للتقارير، سياسة الإخفاء/إعادة احتساب التجميع/retention قرار مالك مع Claude؛ لا rewrite immutable ledger. سجل الخصوصية الحالي له subject family/teacher؛ teacher erasure غير منفذ، فلا ندعيه.

**قاعدة رقمية مقترحة:** k=20 أسرة canonical مميزة لكل خلية حساسة أو بسط/مقام/متمم يمكن استنتاجه (funnel، trials، coverage known/unknown/organic/referral، campaign×month، cohort، money، أسباب الإيقاف والساعات). 0<n<20 أو n مجهول => value=null، n=null، status=suppressed، reason_code=privacy_suppressed؛ small_sample=true عند ثبوت n<20، null إذا مجهول؛ لا رقم في chart/tooltip/export/print/cache/API. العد من الأسر المساهمة الفعلية في كل مؤشر بعد canonicalization، لا عدد الأطفال أو المحادثات أو عدد الصفوف؛ reports/hours samples الحالي لا يكفي، وبعض counts غائبة أصلًا. n≥20 شرط أولي لا ضمان: افحص المتمم والبسوط والنسب والدلتا ومقارنة الفترة السابقة، وحجب تكميلي حتى لا يستخرج مجموع ناقص مجموعًا صغيرًا. صفر مثبت بعد اكتمال المصدر فقط إذا لا يكشف خلية أو متممًا صغيرًا؛ denominator=0 unavailable. «غير مُسنَد» يحتفظ بعنوانه ولو value محجوبة. Meta counters غير المرتبطة بأسرة ليست عدد أسر؛ علم small_sample عند count<20، وأي ربط أسري يرجع لقاعدة k. سعة المدرسين: لا صف لكل مدرس، حد إضافي مقترح 20 مدرسًا مميزًا للخلايا التي تكشف فردًا، مع فحص عائلات المساهمة عند اشتقاقها من حصص؛ غير مؤكد من المالك، إذا لم يثبت عدم الاستنتاج تحجب. لا bypass لأي دور. لا custom intersections أو filters المتداخلة في phase 1؛ لا إعادة بناء suppressed عبر مجموع endpoint آخر؛ استخدم policy مشتركة لكل المسارات. DD-O7 يثبت العتبات والاستثناءات، لا ادعاء اعتمادها.

## 6. تخزين البيانات — migration على الورق فقط

| البيانات | الموجود / المطلوب |
|---|---|
| funnel/hours/trials/meta/attribution | الجداول قائمة؛ query projections آمنة وتغطية وreconciliation مطلوبة، لا جدول raw analytics جديد افتراضيًا. CLAUDE §5 يوصي daily_stats المحسوب يوميًا ومن الأحداث؛ لم نثبت جدول/عقد daily_stats جاهزًا لهذا الـdashboard في القراءة الحالية. Claude يراجع الموجود أولًا؛ إن احتاج preaggregate جديدًا، grain ثابت (month/day، metric_key، currency إن انطبق، dimensions approved، scope_key غير شخصي، definition/version، cutoff، value، n_internal، coverage، status) بدون family_id أو صف لكل فرد. لا جمع daily distinct لعمل monthly distinct أو حفظ مجموع محجوب في DTO. لا تخزين متممات قابلة للاستخراج. لا migration إضافية مقررة قبل قياس الأداء. |
| التحصيل/المتأخرات | حقائق invoices/payments/refunds/credit/journal موجودة؛ تاريخ الاستحقاق التاريخي وsource coverage/mapping ومصالحة ناقصة. لا نفترض جدول snapshot أو حقل جديد بعينه؛ قرار A02/B20 وClaude قبل تصميمه. |
| CAC/LTV/Payback | مؤجلة، حقول/تخصيص cohort وcost/coverage تحتاج قرارات الوثيقة السابقة؛ لا جدول في المرحلة 1 لهذه الأرقام. |
| FX | **جدول جديد مستقل append-only مقترح `fx_rate_versions`**؛ types.ts به تعليق exchange_rates، لا عقد جدول FX مثبت. ad_spend_daily.egp_per_usd سعر صف EGP اختياري، USD NULL، لا مصدر عام ولا تعديل/backfill. migration اسم مقترح `migrations/<next_available>_fx_rate_versions.sql` فقط على الورق، رقمها يحدده Claude بعد فحص آخر migrations الفعلية. |

### تصميم منطقي لـ fx_rate_versions (ليس SQL منفذًا)

| الحقل | القاعدة |
|---|---|
| id | TEXT ULID PK |
| effective_date, base_currency, quote_currency | تاريخ سريان Cairo صالح غير مستقبلي عند التأكيد؛ USD→EGP فقط |
| rate_type, rate_decimal | allowlist official_mid/official_buy/official_sell/blended_reference مقترحة؛ decimal canonical موجب محدود أو scaled integer، لا float |
| source, provider, evidence_ref | manual/suggested حسب طريقة الإدخال، provider/reference موثق غير شخصي ومقيد؛ لا raw payload/PII؛ لا تخزين اقتراح feed قبل التأكيد |
| entered_by, confirmed_by, created_by, created_at, confirmed_at | actor حقيقي owner عند التأكيد، UTC timestamps، audit داخلي؛ لا عرض actor/evidence في DTO. لا انتحال أو تسجيل آلي |
| revision, supersedes_id, reason_code, idempotency_key_hash | سلسلة خطية immutable؛ revision>=1، أول صف supersedes_id=null، correction يشير للسابق الفعّال لنفس المفتاح مع سبب وتأكيد؛ hash داخلي لا في API |

الهوية المنطقية (effective_date,pair,rate_type)، UNIQUE عليها لأول صف فقط + UNIQUE(key,revision) لجميع الإصدارات + UNIQUE(supersedes_id) لعدم التفرع؛ لا UNIQUE ثلاثي يمنع التصحيح. index pair/type/date/revision وidempotency؛ view فعّال لا يغير صفًا سابقًا. guards ضد UPDATE/DELETE/INSERT OR REPLACE بما في ذلك PK/unique collision، تحقق same key/version, decimal/actor/تاريخ، replay idempotent، commit-time effective period lock. لا updated_at mutable أو soft-delete؛ الاستثناء من BASE يوثق مثل سجلات ledger append-only بعد مراجعة Claude. لا family_id أو *_family_id في جدول FX، لذلك لا يخضع لإلزام family-ref بحد ذاته؛ **مع ذلك أوصي بتسجيله في privacy.ts كجدول غير family-linked، owner الوحدة يحددها Claude (اقتراح billing)، appendOnly:true، personal:{} وother لكل الأعمدة بعد مراجعة actor/evidence**، مثل ledger tables، واختبار registry ownership. لا حق في كشف بيانات actor بسبب other. لو ظهر أي جدول جديد فيه مرجع أسرة يلزم registry + ownership/merge/anonymized/guarded fixtures كاملة قبل التطبيق؛ لا تخزين PII في preaggregate ولو لم يحمل اسم family_id.

سعر مؤكد فقط يُقرأ بالـGET؛ أي تصحيح صف جديد وتأكيد owner مستقل. no auto-save أو carry-forward. لا صف يغير أرقام فترة مغلقة؛ فحص `ledger_effective_period_locks` عند commit (0030 + 0033)، لا فتح فترة من FX ولا إعادة تسعير، ولا ملء يوم مغلق مفقود مؤثر في تقرير. الإغلاق لا يعتمد على وجود FX؛ سعر اليوم لا يؤثر في تقرير قديم. إن أُقر تقدير مستقبلي بعقد مستقل يحتاج frozen rate_id/value/cutoff/version، ليس جزءًا من هذه المرحلة. لا تحويل ولا FX في ledger أو KPI. لا migration ملف فعلي، ولا seed ولا job.

## 7. التنفيذ المستقبلي والقبول

Claude Code وحده بعد إذن أحمد يتولى contracts/*، dispatcher، worker/RBAC، ModuleDef/module.ts، privacy.ts، migration والـhandlers وintegration adapter وjobs؛ هذه الوثيقة لا تعدلها ولا تفرض تسجيل مسار. reuse read-only owning-module queries؛ no cross-write. budget free-only: indexed date/FK، bounded batches، daily_stats وفق الموجود وCLAUDE، لا full scan للـevents، لا Cron ثالث، لا fetch لكل قارئ، لا خدمة مدفوعة. أي اقتراح FX عند الطلب في نموذج owner (read-only transient) يحتاج integration review؛ لا كتابة في dashboard GET. لا بيانات حقيقية في tests/prompts/logs.

| اختبار قبول مستقبلي (وهمي فقط) | النتيجة |
|---|---|
| مصفوفة الستة أدوار لكل route مقترح + anonymous/token | فقط allowlist/gates؛ 401 أو 403 للباقي، team غير مدعوم حتى قرار، no fabricated actor، gate قبل query. |
| marketing وsales ومحاولة طلب collections/CAC/مال عبر overview أو params/exports | 403 للمسار المالي أو غياب الحقول غير المصرح بها من overview؛ لا تجاوز grant revenueAggregate أو billing.recordPayment؛ sales /meta/spend الحالي مستقل ولا تغيره الاختبارات المقترحة. |
| coordinator/teacher وطلب dashboard، teacher own operational موجود | رفض لوحة عامة، لا رفع own إلى all، لا teacher_id من العميل للوحة. |
| fixture بـnotes/أسماء/ctwa_clid/phone/IDs/hash/free labels | DTO/schema allowlist لكل دور لا تسرب، حتى owner؛ logs/cache/export/errors آمنة؛ no raw drilldown. |
| n=1/19/20، n مجهول، صفر مثبت، numerator/complement=1، مقارنة شهرين/مسارين | suppression وsecondary suppression مشتركة؛ لا استنتاج ولا n دقيق؛ null لا 0، لا تغيير sample إلى رقم مخترع. |
| queries غير صالحة أو مكررة، نطاق متداخل، output cap، missing source/ledger unreconciled | validation أو unavailable دون subtotal، no silent filter؛ no partial data على أنها كاملة. |
| fixture بعملتين + FX متغير/قديم/غائب | صفان ماليان فقط، chip منفصل، لا total مختلط أو rate داخل money row أو KPI؛ GET لا يجلب خارجيًا ولا يكتب. |
| FX correction/replay/replace/close race | فقط تأكيد owner audited، صف جديد، منع overwrite/delete/replace والتصحيح المؤثر في locked period؛ لا backfill Meta ولا تعديل journal. |
| family merge/erasure + registry/schema tests | لا double count، لا إعادة كشف personal على canonical/merged، لا rewrite immutable facts؛ أي family-linked table مصنف ومالك ومعالجاته واختباراته. |
| readiness CAC/LTV/payback | null فقط في phase 1 للمالك/admin؛ marketing لا field، estimated != observed مستقبلًا. |

قرارات مفتوحة: DD-O7 team/صلاحية sales adSpend/revenueAggregate/الحجب/تصدير، عتبة السعة الإضافية؛ DD-O1/O2 تعريف cohort/attribution؛ A02/B20 وتصحيح/تحصيل؛ B26 نوع ومصدر السعر وتاريخ السريان والصلاحية والتقادم؛ اعتماد month-only/route names/response cap وعقد DTO عند Claude والمالك. لا ادعاء قرار مالك. لم تُشغّل الاختبارات أو DB، لم يُنفذ migration، لا تعديل src/contracts/dispatcher/module.ts أو permissions/privacy.ts أو main، لا merge/deploy/spend، commit وثائق واحد. مراجعة 011 لهذا الـcommit مطلوبة لاحقًا.
