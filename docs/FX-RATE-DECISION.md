# FX rate decision — USD / EGP (B26 design addendum)

**تنبيه بشأن التفويض — غير متحقق منه:** عبارة «بتفويض من أحمد، المستخدم» محفوظة كتسمية منسوبة غير متحقق منها، وليست دليلًا على تفويض تاريخي أو ملكية قانونية أو إذن أو موافقة من المالك. أحمد (المستخدم، ليس مالكا قانونيا). أدلة المراجعة منفصلة ومحددة بنطاقها وSHA الفعلي أو المجهول صراحة.

**Delegation attribution — unverified:** the retained wording `delegated by Ahmed, the user` is an unverified attribution, not evidence of a historical delegation, legal ownership, authorization or owner approval. Review evidence is separate and scoped to the actual run/review and SHA, or explicitly unknown SHA.

**اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم؛ التفويض غير محقق)، غير مؤكد من المالك / proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner.**

الوسم الموحد للاقتراحات؛ أحمد (المستخدم، ليس مالكا قانونيا). مراجعة 011 للنسخة السابقة لا تعني مراجعة هذا التجميع أو اعتماد المالك. هذا النص يحل محل اختيار auto-authoritative feed والإجمالي المحول الاختياري في النسخة السابقة. لا تغيير B26 في سجل المالك، لا runtime أو merge/deploy/spend أو بيانات حقيقية.

مرجع التصميم الوحيد هو [DECISION-DASHBOARD-DESIGN.md](DECISION-DASHBOARD-DESIGN.md) من `pilot/docs-dashboard-all-1` عند `24e1dcdf9a5060c5d873364c41336a223b80028f`، مع تعديلات الاتساق الحالية فقط. الروابط النسبية تشير إلى الملفات الخمسة في نفس commit؛ [DASHBOARD-PHASE1-DTO-SPEC.md](DASHBOARD-PHASE1-DTO-SPEC.md) هو manifest تثبيت محتواها، و[DASHBOARD-PHASE1-API-PERMISSIONS.md](DASHBOARD-PHASE1-API-PERMISSIONS.md) يحدد نطاق API المقترح. لا مرجع تصميم بديل.

## 1. التوصية بعد مراجعة 011

**سعر صاحب القرار المؤكد يدويًا هو المرجع؛ الخلاصة المجانية اقتراح فقط لملء نموذج التأكيد. لا حفظ تلقائي للسعر مطلقًا، لا اعتماد تلقائي، لا تبديل السعر المعروض عند تغير الخلاصة قبل التأكيد البشري.** العرض استرشادي غير محاسبي، مستقل عن جميع المبالغ. USD وEGP منفصلان دائمًا في API والواجهة والتصدير والطباعة والرسوم. لا مجموع محول في ledger أو تقارير الإيراد/الربح أو مدخلات KPI؛ لا رقم إجمالي مختلط في اللوحة. إن أصر المالك مستقبلًا، يُدرس تقدير مستقل بالجنيه بتسمية صريحة وسعر مؤكد وتاريخ، خارج DTOs المالية والتصدير وKPI؛ ليس ميزة معتمدة أو مخطط إطلاق الآن. B26 مفتوح.

الأسباب: الرقم المدمج يخفي أي عملة سببت التغير، لا يطابق قيدًا محاسبيًا واحدًا، وقد يولد فروقًا ظاهرية من refund/credit note في أيام مختلفة؛ القفل المحاسبي لا يثبت سعر السوق، وCAC/ROAS/LTV معرضة للتشويه. لا تغيير مبلغ أو عملة أي معاملة.

## 2. التحقق من الكود الفعلي (static)

مرجع تنفيذ 011 وChatGPT: `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e`. مصدر FX المستورد تاريخيًا `5aeef19cccbfd8efb257d711ca2b17386230adc4`؛ آخر نسخة FX قبل المراجعة `074071a6c74d95d87bc6d56934151ec5b804d01c`. مرجع التصميم الوحيد `24e1dcdf9a5060c5d873364c41336a223b80028f`، والمجموعة الحالية [DECISION-DASHBOARD-DESIGN.md](DECISION-DASHBOARD-DESIGN.md)، [DASHBOARD-PHASE1-DTO-SPEC.md](DASHBOARD-PHASE1-DTO-SPEC.md)، [DASHBOARD-PHASE1-CAC-LTV-PAYBACK.md](DASHBOARD-PHASE1-CAC-LTV-PAYBACK.md)، [FX-RATE-DECISION.md](FX-RATE-DECISION.md)، [DASHBOARD-PHASE1-API-PERMISSIONS.md](DASHBOARD-PHASE1-API-PERMISSIONS.md). تثبيتات المحتوى النهائية في manifest مواصفة DTO؛ لا مرجع بديل. CLAUDE.md وTASKS.md وB26 مرجع حاكم. لا تشغيل DB أو اختبار اتصال بالخلاصة ولا مراجعة 011 لهذا التجميع.

| المصدر المثبت | الحقيقة والنتيجة |
|---|---|
| `migrations/0021_meta_spend.sql`, `src/modules/meta/validation.ts` (`normalize`, rate), `queries.ts`, `module.ts` | ad_spend_daily.egp_per_usd نص عشري موجب nullable، حد 12 رقمًا لكل جانب، USD يمنع rate وspend_charged، EGP يتطلب spend_charged لكن rate اختياري. /meta/spend يعيد الصفوف؛ ليس feed ولا سعرًا عامًا ولا سياسة FX؛ لا تعديل/استنتاج منه، ولا ملء NULL تلقائيًا. |
| `docs/OWNER-DECISIONS.md` B26 | المحاسبة USD/EGP منفصلتان بلا FX؛ اليومي اليدوي في السجل، row rate في Meta، وسعر الشهر في roadmap؛ لا سياسة مؤكدة. لا اعتماد تحويل؛ أي دورية للعرض أو التحويل تحتاج قرارًا، وليست تغييرًا لتعريف CLAUDE §12 (سعر الشهر). تعديل التعريف الرسمي للتسويق يحتاج موافقة وتنسيق Claude لاحقًا. |
| `migrations/0022_billing_slice1.sql` | payments.kind payment/refund، amount integer موجب، currency USD/EGP وpaid_at UTC؛ invoices وallocations لها العملة وFK المركب يفرض العملة المطابقة. لا fx_rate في هذه الجداول، ولا تغيير لها بهذا القرار. |
| `migrations/0030_ledger_core.sql`, `0033_ledger_period_actions.sql`, `src/modules/billing/ledger-posting.ts::isPeriodLocked` | period_locks + period_lock_actions append-only؛ effective view `ledger_effective_period_locks` هي الحالة التشغيلية الفعلية للقفل، تستخدم substr(posting_date,1,7). DB guards تمنع posting في شهر مقفول؛ لا نعتمد جدول baseline وحده ولا نفتح فترة بسبب FX. |
| `src/modules/billing/ledger-reports.ts::readLedgerReport`, `billing/module.ts` | يطلب currency صريحة، j.currency=?، posted فقط، posting_date inclusive end، 501 limit ثم conflict فوق 500. يعيد raw receipt/refund/deferral evidence منفصلة. service موجود بلا route تقرير ledger هنا. لا توسيع التقرير لجمع العملتين أو تغيير posting_date. |
| `src/contracts/module.ts`, `src/worker/jobs.ts`, `wrangler.toml` | JobRecord/JobRunner وenqueueJob وdaily/every5m hooks موجودة؛ crons هما */5 * * * * و0 3 * * *. **src/contracts/jobs.ts غير موجود على هذا hash (404 + tree)**؛ العقد الحالي في module.ts، التنفيذ في worker/jobs.ts؛ src/integrations/ مكان مقترح طبقًا لـ CLAUDE وليس ملف FX قائم. runner المقروء يستخدم locked_until (لا lease token في هذا الفرع)، لا نعتمد عليه وحده في منع السباق؛ دمج إصلاحات lease يحتاج مراجعة مستقلة. |
| `src/modules/reports/module.ts` | ثلاثة reports routes فقط، no tables/jobs. لا FX endpoint أو job مثبت. أي route/DDL مذكورة لاحقًا تصميم جديد وليس كودًا موجودًا. |

- `src/contracts/types.ts:14`: exchange_rates تعليق مرحلة 4 فقط؛ لا جدول FX قائم في الجرد الذي قدمه 011، ولا migration أو وحدة مسماة له في tree المقروء؛ لا نفترض وجود الجدول. لم يُعد فحص كل migration في هذا التحديث؛ لا ادعاء مسح شامل مستقل للـschema. `0021_meta_spend.sql:14–18,24–25` يحدد السعر كـTEXT موجب لصفوف EGP فقط، وspend_charged مدخل لا محسوب؛ لا استخدام FX للتحويل في المسار المقروء. لا أساس صرف ثالث ولا إعادة استخدام أو backfill للسعر في Meta؛ CPL لكل عملة.
- `0030_ledger_core.sql:32,35,40,45`: عملة واحدة للقيد وFK composite للعملة في journal_lines، وحراس التوازن؛ period_locks لا حذف/استبدال/إعادة كتابة (24,82,84). **توضيح:** السجل دائم، لكن 0033 يتيح close/reopen كأحداث versioned ويحدد effective lock؛ لا تعني الديمومة أن إعادة الفتح المأذونة مستحيلة. FX لا يفتح قفلًا ولا يغير تقريرًا مختومًا حتى بعد reopen.
- `credit-notes.ts`, `refunds.ts`, migrations 0037/0038: currency من المصدر وتتحقق مطابقتها. credit note debt-only مع credit_amount=0 بلا lot ولا نقد؛ refund مسجل سواء بلا lot أو مرتبط بـlot نقد خارج مرة واحدة؛ approval ليس نقدًا، posting legacy قد يكون disabled. لا خلط بين raw cash وposting_date أو خصم الإشعار الدائن من النقد.

## 3. المصدر وأولوية التأكيد

| الخيار | القرار المقترح / المخاطر |
|---|---|
| إدخال صاحب القرار بدور owner | **المرجع الوحيد بعد التأكيد**، سواء كتب الرقم بنفسه أو قبِل اقتراح الخلاصة. يسجل الدليل ومصدر السعر وتاريخ السريان ونوعه، من أدخل ومن أكد ووقت التأكيد. لا تغيير عبر admin من مجرد billing.read. |
| [البنك المركزي المصري](https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates/historical-data) | مرجع رسمي معلن لشراء/بيع؛ اقتراح استخدام متوسط الرسمي الموثق (buy+sell)/2 بعد قرار المالك، لا اختلاق أنه سعر تسوية أو سعر رسمي منفرد. صفحة عامة وليست API موثقًا مستقرًا تم التحقق منه؛ لا scraping أو تجاوز حماية. إدخال يدوي كافٍ عند عدم توافر الخلاصة. **غير متحقق منها (read 2026-11-27: تقرير تاريخي غير متحقق منه).** |
| [Frankfurter v2](https://frankfurter.dev/) / [License & Terms](https://frankfurter.dev/license/) | مرشح مجاني لملء النموذج فقط، blended reference وليس رسميًا من مؤسسة واحدة. الوثائق تتيح blended rates للاستخدام التجاري؛ لا SLA، قد يتغير الرقم والتاريخ والتغطية أو الشروط. حفظ metadata عند تأكيد المالك فقط، لا نشر raw provider data دون تحقق من شروطه. اختبر USD/EGP وschema في staging قبل التفعيل؛ endpoint لم يُختبر في هذه المهمة. **غير متحقق منها (read 2026-11-27: تقرير تاريخي غير متحقق منه).** |
| [ExchangeRate-API Open](https://www.exchangerate-api.com/docs/free) / [Terms](https://www.exchangerate-api.com/terms) | مرشح احتياطي غير مفعل، مجاني بلا مفتاح، attribution إلزامي، caching بقيود ولا redistribution، daily/rate limits. لا fallback تلقائي ولا اختيار مصدر جديد دون مراجعة الشروط. **غير متحقق منها (read 2026-11-27: تقرير تاريخي غير متحقق منه).** |
| سوق موازية أو مصدر مجهول | مرفوض؛ لا سعر غير موثق ولا تحويل بنكي مفترض. |

نُسبت قراءة الوثائق العامة (CBE وFrankfurter وشروط ExchangeRate-API) إلى read 2026-11-27 في النسخة السابقة؛ **غير متحقق منها** من 011 أو في هذا التحديث. تبقى أوصاف المصدر وشروط الاستخدام والتغطية مرشحات غير متحققة، لا اعتماد عليها قبل التحقق المستقل؛ مراجعة 011 كانت بلا شبكة. لا جلب سعر معاملات أو رقم حقيقي في المثال. إن تعذر المجاني أو تغيرت شروطه، أوقف اقتراح الخلاصة، الإدخال اليدوي يظل متاحًا. لا API مدفوع، لا بطاقة، لا secrets في الكود.

تدفق مقترح: صاحب القرار يفتح نموذجًا؛ «اقتراح سعر مجاني» يجلب من backend adapter فقط ويملأ rate/date/source/type في النموذج مع تنبيه أنه غير مؤكد. الجلب read-only ولا يكتب أي صف سعر أو draft دائم أو cache سعر في D1؛ الاقتراح transient في النموذج. التحقق من host allowlist وTLS، pair USD→EGP، decimal موجب محدود، تاريخ غير مستقبلي، نوع ومصدر معروفان وresponse/timeout محدودان. القفزة غير المعقولة تُعلَّم للمراجعة ولا تُخمَّن. المالك يراجع ويؤكد إجراءً مستقلًا صريحًا؛ حفظ atomic مع audit وidempotency وversion guard. أي تصحيح يحتاج تأكيدًا جديدًا وسببًا من allowlist. لو لم يؤكد فلا تغيّر السعر المعروض، حتى لو تكررت الخلاصة. source=manual أو suggested بحسب طريقة الإدخال، provider/source_reference منفصل لتوضيح CBE أو Frankfurter لا تخمين. لا نصوص شخصية أو بيانات مالية للخلاصة.

## 4. العرض والـDTO (B26/DD-O7)

نتيجة Q04 من reviewer agent run (scratch بلا commit): GET /meta/spend الحالي أعطى sales وmarketing وadmin = 200، وفي صف EGP ظهر spend_charged وegp_per_usd، وفي صف USD الحقلان null؛ coordinator وteacher = 403. هذا تعارض مع تعميم عبارة «السعر owner/admin فقط»، وليس مع القيد المحدد لمسار /fx-rate وشريحة السعر الاسترشادي المؤجلين. السعر التاريخي في صف الإنفاق ليس السعر الاسترشادي المؤكد من المالك. DD-O7 قرار مفتوح: هل يبقى الوصول والحقول الحالية أم يضيقان بتكليف مستقل؟ لا تغيير للصلاحيات أو الحقول أو الحسابات، ولا اعتماد مالك. راجع [probe list §6.3](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#63-latest-reviewer-agent-run-scratch-observations--no-committed-execution). لا تشغيل مني أو تعميم منع الحقول التاريخية؛ لا تغيير قاعدة B26.

قرار المهندس الافتراضي غير المؤكد من المالك: قراءة /fx-rate وعرض شريحة السعر الاسترشادي للـowner وadmin فقط، بعد اعتماد العقد المؤجل؛ لا إرسال قيمة أو عرض شريحة لـmarketing أو sales أو coordinator أو teacher. تأكيد السعر owner فقط. لا FX في KPI أو ledger. مسار /fx-rate مؤجل لما بعد المرحلة 1؛ لا DTO جديد ولا تسجيل route في المرحلة الأولى.

- صفوف/أعمدة USD وEGP منفصلة دائمًا. لا عنصر «إجمالي» عبر عملتين، لا مبلغ Equivalent بجوار مبلغ أصلي في نفس الصف، لا مخطط مكدس بمبلغ محول، لا طباعة أو تصدير لقيمة محولة. subtotal داخل كل عملة جائز فقط مع تسميتها بوضوح.
- chip مستقل في تذييل اللوحة للـowner وadmin فقط، لا داخل بطاقات المال: «سعر استرشادي: 50 جنيه للدولار — المصدر: مثال وهمي — تاريخ السريان: يوم 1 — غير محاسبي». رقم وهمي فقط. لا يوصف بأنه live tick أو سعر بنك التنفيذ. يعرض المصدر والنوع وتاريخ السريان ووقت التأكيد منفصلًا، و«قديم» عند التقادم. لا طلب خارجي من browser.
- DTO المال allowlist: صفوف كل عملة، currency=USD|EGP وحقول مبلغ minor units منفصلة لكل صف. رفض أي aggregation مختلط: يرجع صفين أو unavailable لا مجموعًا. DTO السعر كائن مستقل `{rate, as_of, source, rate_type, stale}` (rate decimal string أو null، as_of تاريخ السريان، source provenance مختصر أو null؛ metadata إضافية عامة محددة مثل confirmed_at ممكنة، لا هوية المستخدم أو evidence خام). لا total/combined/equivalent أو converted_minor في DTOs التقارير؛ أسماء totals الأصلية داخل ledger أحادي العملة لا تُعدّل هنا، الحظر يخص عقد اللوحة الجديد. لا حقل سعر داخل صف مال. لا وصول لمبالغ owner/admin عبر grant تسويق أو sales. عند إعداد النسخة الأصلية لم توجد مواصفة DTO المشار إليها في الفرعين المقروءين؛ في التجميع الحالي تمت مطابقة §1 من [DASHBOARD-PHASE1-DTO-SPEC.md](DASHBOARD-PHASE1-DTO-SPEC.md) مع هذا الملحق. كائن السعر مستقل وخارج مفاتيح المرحلة 1 العشرة، وmissing_fx ليس سببًا فعّالًا أو شرط إتاحة لمؤشر أحادي العملة. لا عقد أو route جديد للسعر هنا.
- مسارات الترحيل المحاسبي وشاشات الإدارة المالية مثل FQ03 (/billing/correction-invoices) لا تعرض ولا تستخدم السعر الاسترشادي أبدا؛ هذا قيد تصميمي وليس ادعاء اختبار جديد.
- قاعدة server + UI + export: لا جمع USD وEGP ولا FX ضمن KPI، ومنها CPL/CAC/LTV/ROAS/ROI. اختبار allowlist ومجموعات المفاتيح وfixtures عملتين. لا استنتاج من خلايا حساسة، DD-O7 في وثيقة اللوحة.
- **استثناء مستقبلي فقط إن طلب المالك:** شاشة/عنصر تقدير منفصل «تقدير بالجنيه بسعر X في تاريخ D» بجانب العرض الأصلي كقسم مستقل لا صف مبلغ، ليس تقرير إيراد/ربح أو دفترًا أو تصديرًا/طباعة. contract منفصل يحمل basis='indicative_rate' وrate_id وas_of وtarget currency، ولا يدخل أي KPI أو DTO مالي. لا يضاف قبل قرار أ–ح. إذا كان السعر المطلوب غائبًا أو قديمًا، التقدير unavailable/missing_fx، لا صفر ولا استخدام آخر سعر بصمت. لا نموذج تحويل مفعل الآن؛ لا جمع خام حتى في التقدير.

## 5. جدول منفصل append-only — تصميم مستقبلي فقط

نقترح `fx_rate_versions` منفصل عن Meta وعن journal؛ لا migration حاليًا. لا تخزين للسعر المقترح قبل تأكيد المالك. بعد التأكيد، صف immutable لكل إصدار موثق: id ULID، effective_date Cairo، base_currency USD، quote_currency EGP، rate_type (official_mid/official_buy/official_sell/blended_reference، مع خيار سعر البنك الفعلي المطبق على المبلغ المستلم في قرار ج؛ enum النهائي للمالك ولم يُعتمد)، rate_decimal نص canonical أو integer scaled، source manual|suggested، provider/evidence_ref موثق بلا PII، entered_by، confirmed_by، created_at/confirmed_at UTC، revision، supersedes_id nullable، reason_code، idempotency key hash. لا float. لا UPDATE/DELETE/REPLACE؛ لا superseded_by mutable.

الهوية المنطقية UNIQUE(date,pair,rate_type) لسجل البداية؛ بما أن التصحيحات صفوف جديدة، التنفيذ يحتاج UNIQUE(date,pair,rate_type,revision) + unique partial لأول إصدار أو جدول رأس immutable، مع unique supersedes_id للحد من التفرع. view فعّال يختار آخر إصدار صالح من سلسلة خطية، لا UPDATE للصف السابق. فحص successor بنفس المفتاح وتأكيد بشري وversion/replay atomic، وDB guards مثل الدفتر. هذا يحل التناقض بين unique الثلاثي وإمكان التصحيح بدون حذف. لا auto insert أو forward fill أو carry-forward، حتى في الإجازات. يوم مفقود يظل missing. تحديد هل يومي/شهري/معاملة قرار مفتوح؛ اليومي Cairo هو توصية أولية متسقة مع مقترح B26.

إذا اعتمد المالك مستقبلًا تقديرًا مستقلاً، يجب أن يثبت report/estimate version معرف السعر وقيمته ونوعه ومصدره وتاريخ سريانه، cutoff ومجموعة المدخلات وطريقة التقريب؛ لا latest view لإعادة إنتاج رقم سبق تثبيته. لا تخمين التاريخ أو تغيير raw paid_at إلى posting_date. raw/refund/ledger مختلفون، وما لم يُحسم التاريخ المحاسبي والتقريب لا تحويل. لا يصبح سعر اليوم سعرًا للمعاملات القديمة.

**الفترات المغلقة:** لا إنشاء/تصحيح صف فعّال لتاريخ فترة مغلقة يمكن أن يغذي رقمًا فيها. افحص `ledger_effective_period_locks` عند commit، لا baseline وحده، ولا race close/confirm. لا تغيير رقم تقرير مختوم حتى بعد reopen مأذون؛ أي تصحيح مستقبلي له إصدار مستقل لفترة مفتوحة وغير مستخدم في رقم مختوم. لا إعادة تسعير قيد أو إعادة فتح تلقائي أو ملء يوم مغلق مفقود. حفظ الدليل التاريخي خارج مسار التقدير ليس موافقة على سعر فعّال. FX ليس شرطًا لقفل أو فتح دفتر اليوم. no backfill لـ ad_spend_daily.

## 6. التقادم والفشل

الحد المقترح: تاريخ سريان السعر المؤكد أقدم من 3 أيام تقويمية Cairo => «قديم»؛ وقت التأكيد لا يصنع تاريخ سريان جديدًا. فشل اقتراح الخلاصة يظهر في النموذج «تعذر جلب اقتراح»، لا يحذف ولا يغير المرجع. يظهر آخر سعر مؤكد مع التاريخ وعلامة قديم عند تجاوز الحد، وعدم وجود سعر مؤكد = «غير متاح». لا صفر، لا آخر سعر من feed غير مؤكد. لا ملء صامت للأيام الناقصة. عند missing/stale المبالغ الأصلية فقط؛ أي تقدير مستقبلي missing_fx. الدفع والفوترة والتقارير الأصلية لا تتوقف ولا تستدعي FX.

## 7. التنفيذ المجاني والمسؤولية

نبدأ manual-only بعد تكليف؛ الاقتراح المجاني عند الطلب من نموذج owner هو التوصية الأبسط الآن بدل الجلب المجدول السابق الذي كان يهدف لتحديث السعر تلقائيًا. جلب مجدول لاحقًا إن أُقرّ لتحسين الاقتراح فقط يحتاج مراجعة تكامل Claude؛ لا حفظ سعر أو draft تلقائي حتى عند Cron. لا Cron ثالث؛ موجود */5 و0 3 UTC (wrangler.toml). حد أولي مقترح للطلب الخارجي 4 محاولات/يوم/بيئة، durable quota metadata بلا قيمة سعر، backoff على 429، لا retries غير محدودة. لا poll خارجي لكل مستخدم. لا D1 write لكل قراءة chip. راجع [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) و[D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) و[D1 limits](https://developers.cloudflare.com/d1/platform/limits/) قبل التنفيذ؛ صفوف يومية قليلة وindexed، free tier فقط؛ قياس CPU والصفوف الفعلية، لا ضمان قبل الاختبار، لا ترقية مدفوعة.

Claude Code يملك عقود module.ts، jobs runner الفعلي src/worker/jobs.ts، scheduler/RBAC وsrc/integrations/؛ src/contracts/jobs.ts غير موجود في المرجع. أي migration/service/DTO/route جديد مهمة مستقلة بإذن أحمد (المستخدم، ليس مالكا قانونيا)، مع ownership للوحدة، audit وguards وPII-free. لا تغيير src أو contracts أو jobs أو migrations هنا. لا اعتماد تنفيذ.

## 8. قرارات المالك المفتوحة (B26)

| القرار | التوصية غير المؤكدة |
|---|---|
| أ. إجمالي محول أم معلوماتي؟ | معلوماتي فقط؛ أي تقدير مستقل تكليف جديد. |
| ب. المصدر | إدخال owner المؤكد مرجعًا؛ CBE دليل يدوي، Frankfurter اقتراح اختياري. |
| ج. نوع السعر | official midpoint موثق من buy/sell أو blended_reference مسمى بدقة، أو سعر البنك الفعلي المطبق على المبلغ المستلم (بدليل مصرفي، خيار مفتوح غير معتمد). لا موازٍ ولا خلط الأنواع في سلسلة تقرير؛ لا تغيير لمبلغ أو عملة القبض أو الترحيل ولا تحويل KPI. |
| د. دورية السعر | يومي Cairo مقترح؛ شهري/كل معاملة غير محسوم. |
| هـ. التقريب | decimal/fixed point لا float؛ إن اعتمد تقدير لاحق فسياسة rounding واضحة باختبارات، لا اعتماد قاعدة تحويل الآن. |
| و. الإدخال والتصحيح والقفل | owner-only مؤكد، append-only، لا تغيير رقم مقفول، صلاحية التصحيح والـaudit تحتاج اعتمادًا. |
| ز. التقادم والواجهة | 3 أيام Cairo مقترح، chip مستقل مع مصدر وتاريخ ونوع وعلامة قديم. |
| ح. KPI محول؟ | لا. أي تغيير يحتاج عقد/قرار مستقل ومراجعة محاسب و011. |

## 9. القبول والمراجعة

- fixture وهمي لعملتين => صفان ولا مبلغ عابر للعملات في server/DTO/UI/export/print/chart؛ تحقق من allowlist وغياب total/combined/equivalent/converted_minor في DTO الجديد، وسعر مستقل. منع basis=indicative_rate من مدخلات KPI حتى لو ظهر عقد تقدير مستقبلي.
- اقتراح feed 50→52 (وهمي) لا كتابة سعر ولا تغيير chip قبل confirm. تأكيد owner فقط، audit source manual/suggested وprovider/type/date/actor؛ repeat/replay لا ازدواج؛ correction صف جديد لا UPDATE/DELETE/REPLACE، سباق تأكيد/قفل fail closed.
- يوم ناقص لا carry-forward؛ تاريخ قديم أو لا قيمة => old/unavailable، failure/429/timeout لا يعطل المال؛ test no fetch on billing، no mutation ad_spend_daily أو ledger، no conversion reports، إعادة فتح فترة لا تعيد تسعير تقرير.
- debt-only credit بلا lot، refund بلا lot، refund مع lot، عملة واحدة لكل مصدر؛ لا double count، لا cash vs posting اختلاط. tests مقترحة فقط، لم تُشغّل.
- 011 يراجع التنفيذ والـcommit الجديد لاحقًا؛ لا ادعاء اختبار live feed أو تشغيل/اعتماد. المالك والمحاسب يقرران B26 وA02 قبل أي تغيير محاسبي.

## 10. سجل الاتفاق والاختلاف مع 011

اتفاق: السعر المؤكد من صاحب القرار المرجع، الخلاصة اقتراح غير محفوظ تلقائيًا، معلوماتي فقط، فصل العملات في الطبقتين، جدول مستقل append-only، no backfill لـ Meta، لا تغيير دفتر أو فترة مقفلة، missing_fx عند غياب سعر لتقدير مستقبلي، no KPI conversion، قرارات أ–ح مفتوحة. هذه المراجعة تلغي توصية النسخة الأولى بأن الخلاصة أساسية وبأن إجماليًا محولًا جزء من المرحلة الثانية. لا خلاف موضوعي باقٍ مع توصية 011 المنقولة؛ توضيحات تنفيذية فقط: unique logical key + revision للتصحيح بدل تحديث superseded_by، effective lock لا baseline فقط، واقتراح on-demand بدلاً من job دائم لأن السعر لا يُعتمد آليًا. الحد 3 أيام وrate type وquota قرارات مقترحة غير مؤكدة، ليست اعتمادًا. صيغة Main موحدة كما في أول الملف. لا merge أو deploy أو صرف أو تعديل runtime.
