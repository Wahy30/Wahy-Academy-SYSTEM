# مواصفات المرحلة 1 للوحة القرارات — CAC / LTV / Payback

**proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner**

**اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم)، مراجعة الـ011، غير مؤكد من المالك.** التسمية تعكس مراجعات 011 المنقولة من أحمد للتصميم السابق؛ لا ادعاء أن 011 راجع هذا الـcommit أو نفذ اختباراته. أحمد المستخدم وليس المالك القانوني.

## 1. الهدف والنطاق

هذه مواصفات قسم اقتصاد الأسرة داخل لوحة القرارات الواحدة في المرحلة الأولى، لا تنفيذ ولا عقد API قائم. القاعدة من `docs/DECISION-DASHBOARD-DESIGN.md`: المرحلة 1 تعرض المؤشرات الأساسية؛ CAC/CPA المدفوع مرحلة 2 بعد تعريفات الاكتساب والمصالحة، وLTV/payback مرحلة 3 بعد نضج التاريخ. نحدد منذ الآن الصيغ والمدخلات وشروط الإتاحة، لكن **لا نطلق قيمة مالية متقدمة في المرحلة 1**. يمكن عرض حالة «غير متاح» للمالك والإدارة فقط مع السبب؛ لا أرقام وهمية في الإنتاج. هذا لا يغير ترتيب TASKS.md أو يضيف شاشة مستقلة أو يستدعي تطبيق FX.

- قاعدة الفرع: `pilot/decision-dashboard-1` عند `755ebded6580f7f6fb5ecf24d90b2fc1824f4bd0`؛ تحققنا أنه مطابق لرأس الفرع وقت إنشاء الفرع الجديد.
- مرجع الكود المقروء: `pilot/claude-finance-routes-1` عند `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e` (ليس بالضرورة مدمجًا في فرع الوثائق). CLAUDE.md §12: CAC = (الصرف + تكلفة المبيعات) ÷ الأسر الجديدة المدفوعة. TASKS.md يضع مطابقة Meta ومؤشرات CAC ضمن المرحلة 3 من roadmap الأصلي؛ أرقام مراحل اللوحة مستقلة عن أرقام TASKS.
- `docs/OWNER-DECISIONS.md` (B20، B26، A02) وDD-O1…DD-O8 في التصميم قرئت. `docs/DASHBOARD-PHASE1-DTO-SPEC.md` غير موجود على فرع الأساس وقت القراءة؛ لذلك هذا ملحق مستقل لا يستبدل ملف DTO موازٍ ولا يدعي مطابقة عقد لم نقرأه. المرجع لسياسة FX هو التصميم الحالي على فرع الأساس، وملحق `FX-RATE-DECISION.md` في الفرع المنفصل pilot/docs-fx-1 (لا merge).

## 2. مصادر الحقيقة الحالية

المسارات هنا موجودة على hash التنفيذ أعلاه؛ وجود جدول أو service ليس إثبات اكتمال بيانات production أو وجود aggregate route.

| المرجع | الموجود فعلاً | القيود |
|---|---|---|
| A — الإسناد | `migrations/0007_families.sql`؛ families.source_key وmerged_into_id، ads_attribution.family_id/campaign_id/ad_id/ad_account/ctwa_clid/clicked_at/touch؛ `src/modules/families/queries.ts::canonicalFamilyId` وFAMILY_AND_MERGED_SQL؛ service.ts::getCard، merge | campaign/ad/account/ctwa_clid nullable؛ clicked_at وtouch إلزاميان، merge يعيد اختيار first حسب clicked_at,id. لا دليل اكتمال أول محادثة، ولا ربط مضمون لحملة Meta؛ GET /families/:id تفاصيل غير صالحة لإعادة الاستخدام في DTO. |
| F — الفانل | `src/modules/pipeline/queries.ts::funnelCounts`، `src/modules/reports/service.ts`؛ GET /reports/funnel?from&to | DISTINCT family_id لانتقال paid/active داخل فترة ≤31 يومًا؛ قد يعد الأسرة ثانية في فترة لاحقة. لا أول دفع طوال التاريخ، لا مقام CAC. |
| M — الصرف الإعلاني القديم | `migrations/0021_meta_spend.sql`؛ `src/modules/meta/module.ts`, validation.ts, queries.ts؛ GET /meta/spend | ad_spend_daily.date/account/campaign_id/adset_id/ad_id/spend/spend_charged/currency/egp_per_usd؛ 31 يومًا وصفحات. لا جمع parent مع detail، ولا spend+spend_charged. EGP rate اختياري، USD NULL؛ لا تحويل. |
| D — الصرف المحاسبي | `src/modules/billing/ad-spend.ts`؛ migrations 0039/0040؛ ad_spend_entries(day,account_id,campaign_key,currency,amount,kind)، observations، postings؛ GET /billing/ad-spend/accounts وPOST /billing/ad-spend/manual | base + signed adjustments، observations ليست مصروفًا إضافيًا، لا GET period aggregate أو mapping/reconciliation مثبت مع M. لا جمع المصدرين أو تاريخ day مع posting_date بلا تعريف. |
| B — النقد والفواتير | `migrations/0022_billing_slice1.sql`، `src/modules/billing/service.ts`, queries.ts, module.ts؛ payments.family_id/kind/amount/currency/paid_at، invoices وpayment_allocations؛ GET /billing/payments و/billing/invoices | قوائم cursor؛ لا first-paid/cohort aggregate. invoices بلا campaign؛ طلب دفع pending/rejected ليس قبضًا. ALLOCATED يجمع credit notes وcredit applications ويستبعد sealed reversals؛ لا يساوي cash. |
| C — التصحيحات | `src/modules/billing/credit-notes.ts`, refunds.ts, payment-reversals.ts, ledger-legacy.ts؛ refunds، credit_notes/history، credit_ledger، payment_reversal_receipts؛ migrations 0037/0038 | refund مستقل يحمل العملة؛ credit note بلا lot عند credit_amount=0 لا نقد؛ refund بلا lot نقد خارج، ومع lot أيضًا نقد خارج مرة واحدة. reversal mode قد يكون غير نقدي؛ approval لا نقد؛ ledger source قد يكون disabled. |
| L — الدفتر | `src/modules/billing/ledger-reports.ts::readLedgerReport` وledger-posting.ts؛ journal_entries/lines، period_locks/actions، payment/refund_posting_deferrals | posted فقط، عملة واحدة، posting_date ونهاية شاملة، سقف 500 سطر وبعده conflict. service بلا GET route مسجل للتقرير. لا تجاهل النقص/deferrals، ولا تسمية posted revenue نقدًا. |
| E/P — تكاليف المبيعات والخدمة | `src/modules/billing/expenses.ts`, expense-ledger.ts::readExpensesByPeriod, payroll-ledger.ts, finance-payroll.ts؛ expense_history(category_code, amount, currency, expense_date, posting_date)، expense_payments، payroll_documents/history/payments | GET /billing/expenses/:id و/billing/payroll (cursor)؛ لا تجميع cohort أو قاعدة تقسيم sales/direct teaching، ولا نجمع الاستحقاق والدفع. تصنيف expense/teacher payroll لا يثبت تكلفة أسرة. |
| S/H — اشتراكات وحصص | `src/modules/subscriptions/service.ts`, queries.ts::hoursReport، module.ts، `src/modules/reports/service.ts`؛ subscriptions.agreed_amount/currency/start_date/end_date/status/replaces_subscription_id، lessons.duration_min/teacher_id/status؛ teachers/teacher_rates | GET /subscriptions و/lessons و/reports/hours?month، ساعات فعلية/محجوزة، hours_churn_percent وstudent_churn_percent لا family churn. agreed_amount snapshot تعاقدي لا قبض أو إيراد محقق، ولا توزيع أجر البديل على الأسرة مثبت. |

## 3. تعريفات مشتركة قبل أي حساب

لكل عملة c منفردة USD أو EGP، وفوج F ثابت، وcutoff صريح، ونطاق القاهرة [from,to). n = عدد الأسر canonical المميزة الأصلية المؤهلة في الفوج لا عدد الأطفال أو الاشتراكات أو إيصالات التجديد. اقتراح DD-O1: أول قبض إيجابي صالح طوال تاريخ الأسرة، لا أول صف داخل الفترة؛ احسب first-paid عبر الدمج والسجل الكامل. first qualifying acquisition بعد reversal/refund وimport والدفعات المقدمة قرار مالك، وB20 الحالي لا يلغي تحويل أول دفع تلقائيًا عند refund؛ لا نستنتج أن السياسة المستقبلية حُسمت.

نافذة اكتساب محددة وثابتة (مثلاً أول محادثة موثقة + نافذة التحويل، قرار DD-O2) تربط الإنفاق بالفوج؛ لا تقسيم صرف شهر على مدفوعات شهر لعملاء اكتسبوا سابقًا. first touch اقتراح غير مؤكد، الربط account/campaign بالمصدر المختار؛ شريحة «غير مُسنَد» دائمًا منفصلة عن العضوي والإحالة، بلا إعادة توزيع تخميني. إذا نقصت تغطية الإسناد أو تاريخ المدفوعات لا يُنشأ CAC موثوق. إذا دفعت الأسرة بعملتين، يمكن وصف نشاطها في صفوف العملتين، لكن لا جمع n على أنه أسر مميزة؛ تعريف مقامات الفوج بحسب العملة وكيفية تخصيص تكلفة الاستحواذ للخدمة التي تُدفع بعملة أخرى يحتاج قرارًا (DD-O1/O3/O4). لا تحويل لتجاوز المشكلة؛ لا قيمة عندما التكاليف ذات الصلة لا يمكن قياسها بنفس عملة المقياس بصورة كاملة.

## 4. مواصفات المقاييس

كل صف له صيغة مستقبلية محددة، المصدر الحالي، النقص وحالة المرحلة الأولى. «قرار مالك» شرط بالإضافة إلى البيانات/العقد وليس بديلًا عنه. C(F,c) تكلفة اكتساب كلية للفوج، N(F,c) عدد أسر الفوج الأصلي المؤهلة للعملة، R(F,c,t) صافي الإيراد وفق basis مصرح حتى عمر t، V(F,c,t) تكلفة الخدمة المباشرة المنسوبة وفق نفس basis، Q=R−V. لا mix cash/accrual.

| المقياس / موعد إطلاقه المقترح | الصيغة | المصدر الفعلي الآن | البيانات/العقد الناقص | المرحلة 1 وقرار المالك |
|---|---|---|---|---|
| CPA الأسرة المدفوعة (إعلان فقط) — 2 | صرف الاستحواذ المنسوب لنفس الفوج والعملة ÷ N | M أو D + A + B/C؛ F ليس المقام | first-paid aggregate، تاريخ أول محادثة/فوج، mapping ومصالحة M/D، نافذة ناضجة وتغطية | غير متاح (missing_source/incomplete_attribution)، DD-O1/O2/O3؛ ليس CAC الكامل |
| CAC الكامل — 2 | C/N؛ C = صرف الاستحواذ المعتمد + تكلفة المبيعات المخصصة للفوج بالعملة نفسها؛ blended لكل المصادر منفصل عن paid campaign | M أو D + E/P + A/B/C؛ CLAUDE §12 | كل نقص CPA + تصنيف sales costs، قاعدة توزيع معتمدة، مصدر تكلفة كامل، distinct cohort aggregate | غير متاح حتى البيانات والاعتماد (missing_source/owner_decision_required؛ DD-O1–O4 وB26). غياب sales cost ليس 0 ولا نعيد تسمية CPA |
| LTV proxy — الإيراد التراكمي المحقق — 3 | R(F,c,t)/N(F,c)، لكل عمر فوج ثابت؛ النقد الصافي مقابل posted revenue نسختان مسمّاتان لا رقم واحد | B/C، L، A | تاريخ دفع وتصحيح ومصالحة كامل، cohort cutoff ثابت، سياسة basis/A02 وB20، عدم استبعاد المتوقفين من المقام | غير متاح (missing_source/insufficient_history)؛ DD-O1/O5 وA02/B20. ليس LTV مساهمة |
| LTV المحقق بالمساهمة — 3 | Q(F,c,t)/N(F,c) = (R−V)/N حتى عمر t؛ لا يسمى قيمة عمر كاملة إذا ما زال الفوج مستمرًا | B/C/L + E/P/S/H + A | كل نقص proxy + تخصيص cost of service للحصص/المعلم الفعلي والتجارب والبدائل، تعيين التكلفة للفوج والعملة، تاريخ ناضج | غير متاح (missing_source/insufficient_history)؛ DD-O4/O5 وA02/B20 |
| LTV المتوقع — 3 | متوسط المساهمة الشهرية للأسرة × العمر المتوقع بالأشهر؛ نموذج بديل تحت افتراض استقرار مثبت: ARPA الشهري × هامش المساهمة ÷ churn الأسرة الشهري ككسر (لا كنسبة مئوية) | B/C/L + E/P/S؛ H يعيد churn ساعات/طلاب فقط | family churn وretention cohorts، pause/reactivation/erasure، تعريف العمر، نافذة تاريخ ناضجة واختبار النموذج وافتراضاته؛ لا عقد حالي | غير متاح (insufficient_history/owner_decision_required)، DD-O4/O5 وA02. عند إتاحته لاحقًا يوسم «تقديري — غير مؤكد»، النموذج/تاريخ التدريب/الأفق والافتراضات والمدى إن ثبت؛ لا توقع من شهر واحد أو churn صفر |
| Payback المحقق بالمساهمة — 3 | أول عمر شهر t مكتمل يصل فيه Q(F,c,t) التراكمي إلى C(F,c) أو يتجاوزه؛ الوحدة أشهر من نقطة اكتساب موحدة | M/D + E/P + B/C/L + S/H + A | CAC كامل صالح، مسار مساهمة تراكمي لنفس الفوج والعملة، عمر شهر موحد ومصالحة كل شهر، نضج وتكلفة خدمة | غير متاح (missing_source/insufficient_history)؛ DD-O1–O5. إذا اكتملت البيانات ولم يصل للتكلفة: «لم يسترد حتى شهر N»، ليست 0 ولا توقعًا ولا تاريخًا مزيفًا |
| Payback التقديري — 3 | CAC لكل أسرة ÷ متوسط مساهمة الأسرة الشهرية الموجبة بنفس الفوج والعملة؛ يعرض كسريًا بالأشهر كتقدير | مصادر CAC + LTV المحقق | ثبات المساهمة الشهرية، تكلفة كاملة وموجبة، افتراضات معلنة ومراجعة، تاريخ ناضج | غير متاح (insufficient_history/owner_decision_required)، DD-O4/O5. إذا المساهمة ≤0 لا رقم استرداد تقديري؛ ليس الاسترداد المحقق |
| استرداد الإنفاق الإعلاني نقديًا (مؤشر منفصل) — 3 | أول عمر شهر يصل فيه صافي المقبوضات التراكمي للفوج إلى صرف الإعلان وحده | M/D + A/B/C | نفس فجوات CPA، net cash وhistory وcutoff | غير متاح، DD-O1–O3/O5؛ لا تسمية Payback CAC أو ربح |
| LTV:CAC (تابع اختياري) — 3 | LTV مساهمة محقق عند عمر معلن أو تقديري مصرح ÷ CAC كامل لنفس الفوج/العملة | المقاييس أعلاه | صلاحية الطرفين وmatching cohort/basis/age، denominator موجب | غير متاح؛ لا هدف 3x مفروض ولا قسمة LTV توقع على CPA إعلان باسم CAC |

### قواعد صافي النقد والمساهمة

صافي النقد = قبض فعلي مؤهل − refunds المسجلة فعليًا والتصحيحات النقدية المؤكدة مرة واحدة، بنفس العملة والتاريخ الحقيقي المعتمد؛ لا خصم credit note عند تأكيدها حتى إن خفضت الدين بلا lot؛ لا خصم credit application أو reversal غير نقدي كأنه refund، ولا اعتماد status=paid وحده. إذا كان refund بلا lot يخصم نقدًا، وإذا مرتبط بـlot يخصم نقدًا مرة واحدة أيضًا؛ الموافقات والطلبات ليست نقدًا. افصل legacy payments.kind=refund عن refunds table ولا تعد الحركة مرتين دون reconciliation. تاريخ refunds.created_at موجود لكنه لا يثبت bank settlement؛ قرار B20 والتاريخ الخام/posted مع المالك/المحاسب. في accrual basis، revenue/contra_revenue من posted ledger بحسب A02، لا خصم cash refund من posted revenue مرة أخرى إذا سبق الاعتراف بالتصحيح. journal reports cap لا يُحل بإرجاع مجموع ناقص.

تكلفة الخدمة المباشرة V تشمل فقط ما تم تصنيفه وتخصيصه للفوج وفق سياسة معتمدة؛ payroll accrual ليس payroll cash ولا أجر الساعة النظري، لا جمع الثلاثة؛ actual teacher وheld lessons دليل محتمل للتخصيص لا مبلغ جاهز. لا تضم تكلفة الاكتساب إلى V ثم تقارن Q بـC مرة ثانية. أي تعارض أساس أو فترة غير مكتملة يجعل المقياس غير متاح؛ لا اختيار تلقائي لأساس محاسبي.

## 5. العملات وFX وDTO المقترح

- USD وEGP دائمًا صفان مستقلان لكل مقياس؛ لا مبلغ موحد أو total/combined/equivalent/converted_minor، لا مخطط أو export أو طباعة تجمع العملتين، ولا استخدام سعر الصرف في CAC/LTV/Payback أو أي مدخل KPI. مبلغ minor units integer؛ ratios/مدة الأشهر precision وrounding versioned، لا NaN/Infinity، لا حساب مالي float أو تجاوز آمن للأعداد. لا تضيف USD إلى EGP حتى لو الاسم واحد.
- FX **معلوماتي غير محاسبي**: صاحب القرار بدور owner يدخل/يؤكد السعر والمصدر وتاريخ السريان؛ الخلاصة المجانية اقتراح فقط يملأ نموذج التأكيد، لا كتابة أو اعتماد تلقائي. جدول مستقل append-only مستقبلي، لا استخدام أو backfill لـad_spend_daily.egp_per_usd. chip في تذييل منفصل يعرض «سعر استرشادي — غير محاسبي»، تاريخ السريان والمصدر والنوع وعلامة قديم (حد 3 أيام مقترح)؛ لا سعر مؤكد = «غير متاح». لا تعتمد أي بطاقة على وجوده، ولا تعطل المال عند فشل الخلاصة. B26 مفتوح؛ لا تحويل.
- DTO مستقبلي allowlist، server-side لكل عملة: metric_key، currency، unit، value_minor للمبلغ أو value_decimal للمدة/ratio بحسب discriminant واضح (null عند unavailable)، status، reason_code، definition/version، basis، from/to/as_of، cohort_age_months، n، small_sample، coverage/source_version، estimation_kind ('observed'|'estimated' عند انطباقه). لا قيمة عددية إذا status=unavailable/suppressed؛ estimated ليس observed. لا إعادة استخدام raw list DTO ولا إضافة IDs أو أسماء أو ctwa_clid أو free notes أو أجور فردية. كائن FX مستقل rate/as_of/source/rate_type/stale؛ لا حقول FX داخل صفوف المال. لا أسماء endpoints فعلية جديدة هنا.
- حالات العرض: value=null → «غير متاح» مع reason آمن (missing_source, incomplete_attribution, incomplete_period, zero_denominator, insufficient_history, unreconciled, owner_decision_required, unsupported_scope, privacy_suppressed). لو المقام صفر لا قسمة ولا 0 ولا Infinity. 0 فقط عندما حقيقة مثبتة من مصدر مكتمل ومسموح ومقام صالح، وليس لمرحلة مؤجلة. Payback غير مسترد حتى عمر معلوم حالة منفصلة `not_recovered` مع value=null ومدة المراقبة لا مدة الاسترداد؛ عند نقص المصدر يبقى unavailable.
- owner/admin فقط؛ لا إرسال المؤشرات المالية للتسويق أو المبيعات ولو aggregate. billing.revenueAggregate للـmarketing grant بلا route يخدمه؛ sales.adSpend.read=all قائم لـ/meta/spend، reports.read=team مرفوض في reports/service.ts؛ DD-O7 يحتاج قرارًا لتغييره، لا تمنح اللوحة صلاحية جديدة. الحجب في query/projection وليس CSS. k=20 أسرة canonical مميزة لكل خلية حساسة مقترح DD-O7: 0<n<20 أو n مجهول تُحجب القيمة وn الدقيق والنسبة والرسوم/export؛ حجب تكميلي للبسوط والمتممات/التداخلات حتى عند n≥20. small_sample=true حين ثبت n<20 وإلا null إذا مجهول. صفر مثبت فقط إذا لا يتيح استنتاج مجموعة صغيرة. «غير مُسنَد» يبقى ظاهرًا بعنوانه ولو قيمته محجوبة. لا family IDs في browser أو cache/export.

## 6. قرار المالك والبوابات

DD-O1 (أول دفع مؤهل/استرداد/دمج/عملة الأسرة)، DD-O2 (نموذج الإسناد وأول محادثة والنافذة)، DD-O3/B26 (مصدر الصرف وسعر استرشادي بلا تحويل)، DD-O4 (تكلفة المبيعات والخدمة والتوزيع وأساس المحاسبة)، DD-O5 (تعريف churn الأسرة/التوقف المؤقت/العمر/نضج الأفواج)، DD-O7 (صلاحيات وحجب). A02/B20 للاعتراف والتصحيح. لا حد تاريخ ناضج مخترع؛ عدد الأشهر والأفواج وحجمها وجودة البيانات تُراجع مع المالك و011 قبل إطلاق تقدير. تظل كل هذه القرارات غير مؤكدة من المالك. المرحلة 1 لا تعتمد على تفعيل CAC/LTV/payback؛ المرحلة 2 و3 تحتاج عقد قراءة مخصص ومصالحة ومراجعة تنفيذ منفصلة، لا تخطي ترتيب TASKS. لا اعتماد إنتاج من صيغة التسمية.

## 7. معايير القبول (fixtures وهمية فقط، لم تُشغّل)

| السيناريو | المتوقع |
|---|---|
| مرحلة 1 / مدخل ناقص | بطاقات CAC/LTV/Payback غير متاحة، لا 0؛ الصفان USD وEGP مستقلان؛ لا عرض قيمة فعلية لمقياس مؤجل |
| 20 أسرة مؤهلة، صرف USD 400 وتكلفة sales USD 200 كاملة | CAC 30 USD، CPA 20 USD؛ إن sales مجهولة CAC null لا CPA باسم CAC (مثال تحقق رياضي مستقبلي، لا إتاحة قبل البوابات) |
| فوج 20 أسرة، R=USD 1000، V=USD 400 عند عمر معلوم | revenue proxy=50 USD، realized contribution=30 USD؛ إذا V مجهول فلا realized LTV؛ لا تسمية قيمة عمر كاملة |
| C=USD 600، Q التراكمي عند M1=200,M2=450,M3=650 | payback محقق 3 أشهر؛ عند M2 فقط مع بيانات مكتملة not_recovered حتى M2؛ إذا M2 ناقص unavailable؛ تقدير CAC 30/مساهمة شهرية 10=3 أشهر يوسم تقديريًا |
| قبض 100، debt-only credit 20 بلا lot | cash 100؛ refund مستقل 20 بلا lot أو مع lot (حالان منفصلان) ⇒ cash 80، لا 60؛ approval لا خصم؛ كل مثال بالعملة نفسها |
| الأسرة دخلت paid ثم active ودفعت تجديدًا الشهر اللاحق | F قد يعدها عبر فترتين، first-paid acquisition مرة واحدة فقط؛ دمج أسرتين لا يضاعف المقام؛ قرار erasure/qualifying refund محفوظ |
| صرف EGP وإيراد USD أو تكلفة ذات صلة بعملة أخرى | لا تحويل ولا إجمالي؛ المقياس الذي يفتقد تكلفة كاملة بنفس العملة unavailable؛ تغيير FX المؤكد لا يغيّر أي KPI؛ تعطل الخلاصة لا يحجب الأصلي |
| churn الأسرة صفر أو غير موجود، أو مساهمة شهرية غير موجبة | لا LTV من churn صفر ولا Payback تقديري غير صالح؛ ساعات/طلاب H لا بديل churn الأسرة |
| cell n=1/19/20، متمم=1، n مجهول | الحجب حسب DD-O7، ولا تسريب عبر الطرح/الفلاتر/DTO/exports؛ 20 ليس ضمانًا للخصوصية |
| صلاحية marketing/sales ومال owner/admin | لا إرسال قيم مالية عبر dashboard؛ grant الحالي لـMeta مستقل، لا claim تغييره؛ لا PII |
| ledger مغلق، deferral، 501 سطر، تصحيح متأخر | لا rewrite أو تغيير تاريخ خام ليتطابق مع posting؛ cutoff/version يميز الإصدار؛ نقص المصالحة أو حد الصفوف => unavailable لا subtotal مضلل |

## 8. التنفيذ والملفات

التسليم الحالي docs-only: هذا الملف وحده. المرحلة التالية بعد إذن أحمد وقرار المالك: Claude Code يراجع عقود reports/billing وRBAC وملكية البيانات، يضيف aggregate queries محدودة indexed ومختبرة على free D1/Workers، دون raw row dumps أو cron إضافي أو خدمات مدفوعة، ويحافظ على عقود المال والدفتر. أسماء DTO/fields هنا تصميم وليست تنفيذًا. لا اختبار runtime أو DB أو بيانات حقيقية؛ لا تعديل src/contracts/routes، لا merge/deploy/spend أو push إلى main. 011 يراجع هذا الـcommit الجديد قبل أي اعتماد.
