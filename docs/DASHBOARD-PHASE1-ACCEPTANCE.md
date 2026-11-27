# لوحة القرارات — قائمة قبول المرحلة 1

**proposal by engineer and ChatGPT (delegated by Ahmed, the user), reviewed by the 011, unconfirmed by owner**

اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم)، مراجعة الـ011، غير مؤكد من المالك. المقصود مراجعات 011 السابقة كما نقلها أحمد، لا مراجعة مستقلة لهذا الـcommit. أحمد المستخدم وليس المالك القانوني. لا ادعاء جاهزية إنتاج أو اجتياز اختبار. كل fixtures أدناه وهمية، وكل اختبارات اللوحة الجديدة مقترحة ولم تُشغّل.

## 1. المراجع وطريقة تسجيل القبول

| المصدر | المرجع المثبت |
|---|---|
| قاعدة الفرع، CLAUDE.md وTASKS.md وOWNER-DECISIONS.md | pilot/docs-dashboard-api-1 @ `5381e6df4802770b2bc0851bf78f3d935560c4ea`؛ الرأس مطابق عند الفحص |
| [تصميم اللوحة](DECISION-DASHBOARD-DESIGN.md)، [CAC/LTV/Payback](DASHBOARD-PHASE1-CAC-LTV-PAYBACK.md)، [API والصلاحيات](DASHBOARD-PHASE1-API-PERMISSIONS.md) | نفس قاعدة الفرع؛ CAC الأصلي a15171778f5dd084920a05b35b6c4f0d50656353 |
| [DTO الأصلي](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/70926705d5a4180c82df5165e840842a3df83e44/docs/DASHBOARD-PHASE1-DTO-SPEC.md) | pilot/docs-dashboard-dto-1 @ `70926705d5a4180c82df5165e840842a3df83e44`، blob b2c73b85d30ff4abe12eeb6c919c86edbb264704؛ لم يوجد في فرع الأساس، لكن تم العثور عليه وقراءته مباشرة هنا؛ لا merge |
| [FX](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/5aeef19cccbfd8efb257d711ca2b17386230adc4/docs/FX-RATE-DECISION.md) | pilot/docs-fx-1 @ `5aeef19cccbfd8efb257d711ca2b17386230adc4`؛ قراءة فقط |
| مرجع الكود والاختبارات الحالية | pilot/claude-finance-routes-1 @ `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e`؛ لا نفترض دمجه في فرع الوثائق |

الحالة لكل صف: **ك** = جاهز في الكود كمصدر/حساب حالي (ليس جاهزًا كـDTO لوحة أو إنتاج)؛ **ب** = يحتاج بيانات أو إثبات اكتمال/تاريخ/مصالحة أو query/DTO/route جديد؛ **م** = يحتاج قرار مالك. يمكن اجتماع الحالات. كل صف حالته التنفيذية الآن **NOT RUN**؛ بعد تكليف Claude ودمج العقود المصرح به في فرع تنفيذ مستقل، يسجل المراجع لكل ID: PASS/FAIL/BLOCKED/DEFERRED، SHA التنفيذ الكامل، اسم اختبار وfixture، النتيجة المتوقعة والفعلية، log آمن، قرار المالك إن لزم. لا يسجل PASS لمجرد وجود test أو source. اختبارات المرحلة الأولى لها معياران مختلفان: قبول الإتاحة الرقمية فقط بعد اكتمال البوابات، أو قبول fail-closed (غير متاح) حين المدخلات ناقصة؛ نجاح الثاني ليس جاهزية حساب الأول.

المسارات الجديدة المقترحة في API-1 تحت /reports/dashboard/v1/ غير مسجلة في المرجع؛ اختبارات HTTP الجديدة أدناه تحدد السلوك المستقبلي لا ترسل طلبات الآن. F/H/M/T/A/B/C/L/E/P/S/K أدناه تشير لمصادر التصميم وCAC؛ جميع نتائج fixtures العددية في جداول القبول الحسابية قبل release gates، ولا تُنشر فعليًا إذا n صغير/مجهول أو العقد غير معتمد. لكل مثال نشر أسري ناجح استخدم مجموعة distinct كافية (k=20 مقترح) ومتممات آمنة. اختبار المصدر منفصل عن اختبار release.

## 2. المقاييس العشرة في DTO الأصلي (المرحلة 1)

| ID / metric_key | الحالة الآن ومصدرها / الناقص | اختبار القبول المقترح أو الحالي الذي يبنى عليه | معيار نجاح محدد |
|---|---|---|---|
| D01 meta_cost_per_conversation | ك+ب+م؛ M: ad_spend_daily، meta/queries.ts وservice.ts /meta/spend listing؛ لا aggregate ولا إثبات اكتمال الأيام/partitions؛ spend_basis/rounding DD-O3 | test/meta-spend.test.ts فيه separate account/no conversion/keyset/overlap؛ أضف USD 1000 minor و4 conversations، EGP مستقل، صفين غير متساويي المقام، day مفقود | USD cost=250 minor عند اكتمال المصدر؛ اليوم المفقود يجعل cost=null incomplete_period، لا متوسط نسب يومية |
| D02 meta_cost_per_lead | ك+ب+م؛ M، leads عداد Meta وليس qualified families؛ نفس gaps D01 | USD 1000 minor و2 leads؛ EGP spend!=charged، n=0، complete true-zero spend | cost=500 USD minor؛ n=0 يعطي null/zero_denominator؛ لا currency mix ولا تبديل basis |
| D03 attribution_coverage | ب+م؛ A: families/ads_attribution/merge helpers؛ missing trusted acquisition time, mapping M/D, imports/erasure, classification DD-O1/O2/O7؛ لا payment join | cohort وهمي 40 أسرة canonical، 20 matched و20 unknown، باقي الأربع فئات صفر مثبت؛ merge/طفلان/first touch missing؛ واختبار n=100 matched99/unknown1 | الحالة الآمنة coverage=50% و6 فئات مجموعها 40؛ الحالة 99+1 تحجب **كل** الأعداد والنسبة وn وsmall_sample=null؛ unknown label آمن فقط |
| D04 hours_churn | ك+ب+م؛ H: hoursReport و/reports/hours؛ source round2(stopped/open×100)، stopped=lost+reduction، sample الحالي opening children؛ يحتاج اكتمال التاريخ وعد أسر للحجب | test/reports.test.ts source comparison/empty؛ أضف opening=100، stopped=120 مع starts/stops في الشهر، pause/erased | يحافظ على 120% بلا clamp، erased منفصل؛ opening=0 => null؛ إذا n الأسر مجهول لا نشر |
| D05 student_churn | ك+ب+م؛ H: opening children stopped without closing subscription؛ لا family churn ولا distinct family count في DTO الحالي | opening 40 طفلًا من 40 أسرة، توقف 20 بلا اشتراك بديل، اشتراك changed لطفل له closing؛ n=0 وn=19 | 20/40=50%، البديل لا يزيد البسط؛ opening=0 null، n صغير يحجب |
| D06 trial_outcomes | ب+م؛ T: trials.status/starts_at/rescheduled_from_id/report_submitted_at/offer_sent_at، لا aggregate أو immutable outcome history؛ DD-O2 | 5 attempts: attended، no_show ثم rebook، rescheduled سابق، cancelled، booked unresolved؛ report/offer overlapping | مجموع status buckets=scheduled_attempts=5 في اختبار داخلي؛ booked لا يصبح no_show؛ report/offer لا يضافان للمجموع، الخلية محجوبة لصغر العينة |
| D07 trial_no_show_rate (ويشمل attendance_percent) | ب+م؛ T، مقام attended+no_show مقترح، تاريخ وإعادة حجز واكتمال وDD-O2 | 20 attended و20 no_show من 40 أسرة مختلفة + booked/cancelled/rescheduled مستقلة غير محسوبة في المقام؛ unresolved يمنع final rate إذا لم تكتمل النتيجة | بعد تحقق اكتمال النتائج المؤهلة واعتماد المقام: no_show=50% وattendance=50%؛ unresolved period بلا اكتمال => null؛ لا conversion paid |
| D08 cash_collections | ب+م؛ B/C/L، payments/refunds/sealed reversals؛ لا aggregate، refund date والlegacy overlap والمصالحة DD-O6/B20 | test/billing-credit-notes.test.ts (debt-only no cash)، billing-refunds.test.ts (approval no effect/replay)؛ قبض 100 ثم credit note 20 بلا lot؛ refund مسجل 20 بلا lot أو معه كحالتين؛ to_credit/approval لا نقد | gross=100، net=100 قبل refund ثم 80 بعده لا 60؛ سجل refund-only period السالب إذا اكتمل، وlegacy ambiguity=>null/unreconciled |
| D09 invoice_collection_rate | ب+م؛ invoices/due_date/payment_allocations/credit_notes/credit_applications/reversals؛ ALLOCATED ليس نقدًا ولا as_of تاريخيًا؛ DD-O6 | فواتير مؤهلة due_net=100، cash applied=60، noncash=20 (النوع والسياسة معتمدان)، receipt split، void/replacement/legacy cutoff | collection=60% لا 80%؛ zero due=>null؛ غياب history=>null ولا تخمين historical balance |
| D10 overdue_receivables | ك (planner زمني فقط)+ب+م؛ overdue-planner.ts advisory، ليس رصيدًا؛ current snapshot فقط مبدئيًا؛ balance/reconciliation/config DD-O6 | test/billing-overdue-planner.test.ts due+grace+1 وDST؛ invoice open/partial قديمة 100 مسوّى 40، paid/void، لحظة قبل وبعد midnight، no historical snapshot | قبل الحد لا overdue، عند الحد الرصيد 60 لا 100 ولا marker count؛ تشمل الأقدم من from؛ unsupported historical as_of=>null؛ لا aging buckets قبل اعتمادها |

تنبيه D06/D07: المقترح في DTO scheduled-attempt basis؛ التقرير/العرض timestamps من نفس attempts وليس عدد events مستقلًا. تعريف نسبة كل المحجوز المذكور في التصميم/CLAUDE منفصل ويحتاج اعتمادًا؛ لا تغيير المقام بصمت. D09/D10: لا تاريخ تسوية بنكية مثبت من مجرد created_at، ولا استخدام current status لإعادة إنشاء رصيد تاريخي. لا تعرض fixture صغيرًا لمجرد نجاح الحساب.

## 3. مقاييس المرحلة 1 الإضافية في التصميم وAPI-1

هذه ليست metric_keys إضافية معتمدة في DTO الأصلي؛ نغطيها كاختبارات نطاق/جاهزية كي لا يضيع بند من التصميم. أي metric خارج المسارات المحددة في API-1 يحتاج توسيع عقد مستقل؛ لا إدراج تلقائي. نفس بوابات DD-O7 والنطاقات.

| ID / المؤشر | الحالة الآن / الناقص | الاختبار | معيار نجاح |
|---|---|---|---|
| A01 فانل دخول مراحل المبيعات | ك+ب+م؛ F: /reports/funnel وpipeline/queries.ts، source DISTINCT per period، initial card بلا transition لا يعد؛ canonical family release counts ناقصة | test/reports.test.ts Cairo half-open/renewal؛ نفس الأسرة paid ثم active في شهر ثم renewal شهر آخر | converted source=1 في كل فترة على حدة، لا يسمى أول دفعة؛ لا كشف الخلية الصغيرة |
| A02 spend/conversations/leads (مدخلات D01/D02) | ك+ب+م؛ M listing، لا completeness marker ولا mapping M/D | اختبر nonuniform rows وday/partition مفقود، parent/detail overlap، deleted، charged vs reported | spend/counters من نفس الصفوف ونفس العملة مرة واحدة؛ observed_days وحده لا يجيز available |
| A03 صافي نمو الساعات | ك+ب؛ H opening/closing/added/stopped/erased | opening100+added30−stopped20−erased5 | closing105 وnet growth5 وفق precision المصدر؛ erased لا يضم churn |
| A04 أسباب التوقف | ك+ب+م؛ /reports/stop-reasons، counts اشتراكات لا أسر | شهران؛ سبب يظهر في السابق فقط، cause group 1 أسرة، complementary delta | يحافظ على سبب السابق وفق source؛ لا نشر count/hours/delta القابل لاستنتاج أسرة |
| A05 الساعات الفعلية | ك+ب؛ H taught_hours من held lessons | held 30 و60 دقيقة، scheduled/absent 60 مستقل | taught_hours=1.5؛ لا احتساب غير held، ولا نشر إن n مجهول |
| A06 الساعات المحجوزة والتعاقدية | ك+ب+م؛ reserved_hours وclosing_hours (52/12) | paused/released، package change، شهر خامس أسبوعي | يعرض قيم المصدر منفصلة بلا claim ساعات مفوترة؛ لا استبدال 52/12 بأربع حصص |
| A07 السعة الإجمالية | ك للمدرس المحدد+ب+م؛ /subscriptions/capacity?teacher_id، usedWeeklyMinutes، max_weekly_minutes؛ لا fleet aggregate؛ DD-O7/active snapshot | fixture مدرس واحد مستخدم 90 من100 دقيقة (اختبار داخلي)، fleet كافٍ؛ max=0؛ n teachers=19 | ضغط الفرد 90% في المصدر لا يظهر row/ID في اللوحة؛ fleet فقط إذا آمن وبحد 20 مدرسًا المقترح؛ لا تغيير منع الحجز |
| A08 جودة البيانات/جاهزية المصدر | ب+م؛ source metadata موجود جزئيًا؛ لا coverage/freshness/readiness موحدة | source مكتمل والآخر ناقص، جلب ناجح لكن historical coverage مفقودة، marketing يسأل المال | كل metric حالة مستقلة مع سبب آمن؛ لا global green ولا financial readiness للmarketing |
| A09 الفواتير القائمة | ب+م؛ B/C issuance/draft/void، تاريخ معتمد؛ collections scope يحتاج تثبيت | issued 100، draft 50، void 40 | بعد اعتماد تعريف الفترة total eligible=100 في نفس العملة؛ لا إرسال raw invoices؛ قبل العقد null |
| A10 نسبة تسوية المستحق | ب+م؛ B/C cash vs debt reduction vs credit application DD-O6 | مستحق قبل التخفيض 100، cash60، debt reduction20، policy before reduction | settlement=80% وفق هذا الأساس المعتمد فقط؛ لا خلط مع cash collection، ولا احتساب التخفيض مرتين |
| A11 أعمار الذمم | ب+م؛ D10 snapshot + aging policy غير موجودة، DTO الأصلي يؤجل buckets | فاتورتان متأخرتان بمبلغ متبقٍ 60 و40 في فئتين معتمدتين | قبل تحديد الفئات no buckets؛ لاحقًا مجموع buckets=100 بعد الحجب والمصالحة، لا رقم تاريخي مخترع |
| A12 الإيراد المحاسبي المثبت | ك service+ب+م؛ L readLedgerReport posted single currency بلا route؛ A02، غير محدد بشكل صريح في DTO-1 | قيد posted + draft، deferred receipt، query 501 lines | لا نشر P&L في DTO الحالي؛ بعد عقد مستقل posted only وposting_date، 501=>unavailable/conflict لا subtotal |
| A13 مصاريف الفترة | ك مصادر+ب+م؛ E/P/L، accrual/payment منفصلان؛ خارج DTO/API المالي الأول المعتمد | payroll accrued100 ثم paid100 | قبل عقد مصاريف لا metric جديد؛ لاحقًا accrual=100 وcash=100 منفصلين لا200 |
| A14 lead-to-trial ووقت المرحلة | ب+م؛ A/F/T، trusted cohort ونافذة وزمن معتمد، لا endpoint مخصص | lead cohort 40، 20 booked ضمن النافذة، انتقالات merge/renewal | قبل العقد لا ratio/duration؛ بعده 50% للحجز وmedian من انتقالات مؤهلة فقط |
| A15 غياب الحصص وتغييرات الأسرة | ب+م؛ S lessons.status/changed_by_party/reschedule، لا aggregate في API-1 | student_absent، teacher_absent، cancelled by family، rescheduled chain | قبل عقد مستقل null/omit؛ لاحقًا كل bucket يعكس الوقائع مرة حسب التعريف لا جمع chain مرتين |
| A16 تضاربات التوليد المفتوحة | ب+م؛ S lesson_conflicts.status/opened_at؛ لا safe aggregate | open واحد وresolved واحد عند cutoff | لا row/ID/n صغير؛ داخليًا open count=1 وليس2، بعد الحجب unavailable؛ قبل العقد لا metric |

A09–A13 وA14–A16 ليست إذنًا بزيادة scope؛ عند عدم اعتماد DTO النهائي تكون غير متاحة أو غير مدرجة، لا مؤشرات وهمية. A07 thresholds للحجز تظل كما في الكود؛ قبول السعة لا يثبت جاهزية تغيير الحجز.

## 4. CAC/LTV/Payback (كل مقاييس الوثيقة التسعة)

كلها **ب+م**، المرحلة 1 لا قيمة رقمية فعلية. اختبار النجاح للمرحلة 1 لكل صف: owner/admin يرى readiness value=null (إن عُرض)، غير المصرح لا metric key مطلقًا؛ اللاحق في الجدول اختبار فتح البوابة بعد قرار مالك وبيانات ناضجة ومصالحة، ليس شرط تفعيل المرحلة الأولى.

| ID / المقياس / مرحلة الإتاحة | الناقص والمصدر | الاختبار اللاحق ببيانات وهمية | معيار نجاح قابل للتحقق |
|---|---|---|---|
| C01 CPA الإعلان — 2 | M/D+A+B/C، first-paid طوال التاريخ، mapping/funnel ليس المقام، spend basis DD-O1/O2/O3 | صرف400 USD، 20 أسرة مؤهلة، تجديد/دمج/طفلان | بعد البوابات 20 USD للأسرة، لا عد تجديد ولا اسم CAC الكامل |
| C02 CAC الكامل — 2 | C01+E/P، sales cost allocation/DD-O4 | صرف400+sales200 لنفس 20 أسرة؛ sales ناقصة في fixture آخر | CAC=30 USD؛ إذا sales مجهولة null حتى إن CPA موجود |
| C03 Revenue LTV proxy — 3 | B/C/L+A، basis/A02/B20، age/cutoff ثابت | R=1000 USD/20 أسرة أصلية، مع توقف بعضها | 50 USD حتى العمر المعلن، لا مقام survivors ولا اسم LTV margin |
| C04 Realized LTV — 3 | C03+V من E/P/S/H، تخصيص الخدمة | R=1000، V=400، N=20؛ V مجهول | 30 USD مساهمة محققة حتى t؛ V مجهول=>null |
| C05 Estimated LTV — 3 | family churn/retention/model/history، H ساعات/طلاب ليس بديلًا؛ DD-O5 | مساهمة شهرية10 USD وعمر متوقع6 أشهر مؤيد بنموذج معتمد؛ churn=0 أو غير معروف | 60 USD مع estimation_kind=estimated و«تقديري — غير مؤكد»؛ لا LTV لا نهائي أو توقع مع churn صفر |
| C06 Payback محقق — 3 | C(F,c), Q(F,c,t) لنفس الفوج والعملة | C=600، Q M1=200/M2=450/M3=650، نسخة cutoff M2، M2 missing | 3 أشهر عند M3؛ M2 مكتمل not_recovered حتى شهر2 وvalue=null؛ missing=>unavailable لا 0 |
| C07 Payback تقديري — 3 | CAC كامل+متوسط مساهمة شهرية موجبة واعتماد نموذج | CAC30/مساهمة10؛ مساهمة≤0 | 3 أشهر موسومة تقديريًا؛ غير موجب=>null |
| C08 استرداد الإعلان نقديًا — 3 | C01+net cash history، لا هامش | صرف400، cash cumulative200 ثم450 | 2 شهر كمؤشر نقدي إعلاني مستقل، لا اسم CAC payback |
| C09 LTV:CAC — 3 | C04/C05+C02 بنفس cohort/currency/basis | LTV60/CAC30، CAC=0 أو estimate مقابل observed | 2x مع توضيح تقديري/محقق، صفر مقام=>null؛ لا هدف 3x مفروض |

اختبار مشترك C00: EGP spend وUSD revenue/cost ناقص في نفس العملة، أو FX تغير؛ جميع ratios العابرة للعملة unavailable، لا conversion. B20: debt-only credit بلا lot غير نقدي، refund recorded بلا lot/مع lot نقد خارج مرة واحدة، approvals لا أثر نقدي؛ إذا legacy refund غير reconciled لا رقم. first-paid ليس stage_history.converted؛ تعريف أول دفع مؤهل وimport/reversal/refund يحتاج مالك. phase 2/3 الأخرى في التصميم (first-paid، conversion المدفوع، CPQL، ROAS/ROI، referral cost، retained cohorts، ARPA، MRR، per-hour revenue/cost، lifetime ROAS) خارج إطلاق 1؛ اختبار scope: لا قيمة أو metric جديد مُعلن كتفعيل حالي؛ العقود والتغطية والتعريفات في التصميم وتكليف مستقل.

## 5. FX المعلوماتي (B26)

لا جدول exchange-rate أو route لوحة مثبت؛ contracts/types.ts تعليق فقط، ad_spend_daily.egp_per_usd اختياري في صف EGP وNULL لصف USD، ليس مرجع FX؛ لا إعادة استخدام أو backfill. جميع البنود **ب+م** ما عدا فصل العملتين في المصدر المالي (ك، يحتاج DTO). لا تخمين السعر الحالي، ولا اتصال خارجي في الاختبارات.

| ID / المقياس أو السلوك | الموجود/الناقص | الاختبار المقترح | معيار نجاح |
|---|---|---|---|
| X01 rate (السعر المؤكد) | ب+م؛ جدول fx_rate_versions وread path جديد، نوع/مصدر القرار | آخر سعر مؤكد وهمي50، اقتراح feed52 دون confirm، ثم owner confirms | rate يبقى50 قبل التأكيد، 52 بعده فقط؛ 0 صف سعر جديد من fetch، actor/evidence لا يظهران |
| X02 as_of/source/rate_type | ب+م؛ metadata تاريخ السريان Cairo والمصدر والنوع وowner approval | effective day1، تأكيد day2؛ manual vs suggested | as_of=day1 لا day2، source/type مطابقان، confirmed_at إن أضيف مستقل؛ لا PII |
| X03 stale/missing | ب+م؛ حد 3 أيام Cairo مقترح؛ لا source history | confirmed date day1 عند day4 ثم day5؛ missing history، timeout/429 | عند عمر3 ليس stale وفق «أقدم من3»، عند عمر4 stale=true؛ لا قيمة مؤكدة=>rate=null؛ فشل feed لا يحجب الأصلي |
| X04 الفصل عن المال | ك ledger/Meta currencies+ب DTO+م B26 | USD100 وEGP5000، rate50 ثم52 | صفان بلا total/combined/equivalent/converted_minor؛ كل KPI/إيراد/ربح والتصدير الأصلي لا يتغير بتغير rate؛ chip مستقل غير محاسبي |
| X05 immutable rate history | ب+م؛ مقترح migration على الورق في API-1، revision/supersedes/unique guards | owner confirms revision1 ثم correction2، replay، UPDATE/DELETE/REPLACE وclose race | صفان immutable بنفس logical key وإصدارين؛ replay لا ثالث، guard يمنع التعديل/التفرع؛ لا effective change لفترة مغلقة مؤثرة، لا إعادة فتح أو تسعير ledger |

أي تقدير بالجنيه في المستقبل ليس من المرحلة1، ويحتاج قرارًا منفصلًا وrate_id/basis/cutoff؛ لا export أو KPI. missing_fx يخص هذا التقدير المحتمل فقط، **ليس** سبب عدم إتاحة أي مبلغ أصلي في المرحلة الأولى. إدخال المالك المؤكد مرجع، الخلاصة اقتراح transient فقط، لا تخزين تلقائي أو fetch في GET. FX نفسه optional gate غير معطل للمال.

## 6. قبول API والخصوصية (بوابات إلزامية قبل نشر أي رقم)

| ID | اختبار قابل للتنفيذ لاحقًا | معيار النجاح |
|---|---|---|
| G01 | كل 11 route مقترحة × الأدوار الستة + anonymous/token/stale session، exact grant/scope/active human | matrix API-1 بالضبط؛ 401/403 للباقي؛ owner/admin فقط collections/readiness المالي، marketing تشغيل فقط؛ sales team denied، coordinator/teacher denied dashboard؛ لا accountant role |
| G02 | overview/composite وطلب param role/scope/IDs وexport غير مصرح | لا financial key ولا currency/n/reason مالي في payload marketing، 403 للمال المباشر؛ لا رفع grant؛ /meta/spend الحالي sales/all مستقل، لا تغيير RBAC |
| G03 | seeded fictional names/phones/notes/report.plan/ctwa_clid/IDs/hashes في المصدر واختبار recursive key/value allowlist | صفر key أو marker شخصي في response/error/cache/export/tooltips حتى owner؛ لا raw list rows؛ رفض unknown/duplicate params |
| G04 | k=20 canonical family لكل خلية/بسط/مقام/متمم: 0/1/19/20/null، 19+1 و99+1، cross-route/delta/export/overlap | D03 whole-metric suppression عند أي خطر، كل الأعداد والنسبة وn وsmall_sample null؛ لا استنتاج مكمل. غير D03 حجب القيمة والعدد، small_sample حسب العقد النهائي؛ 20 ليس ضمانًا |
| G05 | Cairo fixed completed months، current partial، DST، inclusive/exclusive، snapshots | from inclusive/to exclusive في event flows، month invalid=>400؛ snapshot overdue spans all prior invoices، لا historical claim؛ لا arbitrary filters/overlap |
| G06 | no-data، صفر مثبت، n=0، incomplete source، unsafe amount، 501 ledger lines، response cap المقترح100 | null «غير متاح» عند المفقود/مقام صفر، لا NaN/Infinity أو unsafe integer/subtotal؛ صفر فقط مثبت وآمن؛ currency-specific minor units وrounding version |
| G07 | family merge/anonymization + registry fixture، مقارنة DB before/after GET، locked/reopen, job/events logs | لا double count ولا PII من merged/erased؛ أي family-linked table مصنف بالكامل؛ GET لا writes/emit/job/commit؛ لا تعديل ledger أو Meta rate |
| G08 | قياس D1/Workers على fixtures كبيرة، queries indexed/limit وغياب external fetch لكل GET | داخل الحدود المجانية المثبتة في بيئة الاختبار، لا full events scan أو paid service أو Cron ثالث، cap fail closed؛ log القياس وSHA قبل إطلاق |
| G09 | tests للمصادر + tests جديدة DTO/HTTP/privacy/FX + typecheck/build على SHA تنفيذ | نتيجة كل test مثبتة، فشل أو missing contract يبقى BLOCKED؛ 011 يراجع التنفيذ لا اسم الملف فقط؛ لا merge/production approval ضمن الوثيقة |

**اختلافات الوثائق التي يجب حسمها قبل العقد** (لم نعدل أيًا منها): DTO-1 §3.1 (الفرع المنفصل الأقدم) يحجب كل coverage إذا n=0–19 أو مجهول، ويجعل small_sample=null مع الحجب، ويفرض completed non-overlapping month snapshot واحدة دون filters؛ API-1/CAC-1 الأحدث يقترح حجب 0<n<20 وsmall_sample=true إذا ثبتت العينة الصغيرة، ويتيح current month جزئيًا لبعض المقاييس. اختيار القبول المحافظ D03/G04: تطبيق DTO-1 الأكثر تحفظًا لتغطية الإسناد تحديدًا، إلى أن يحسم DD-O7 المالك وClaude العقد الموحد. بقية المقاييس تستخدم حد الأسر الأحدث مع الحجب التكميلي؛ فتح current-month للأسري غير آمن دون مراجعة differencing. DTO-1 يسمي availability وmetric-specific fields؛ API/CAC يقترحان status/value_minor/value_decimal وreason_code؛ لا ندعي أن schema واحدًا نهائيًا موجود. اختبار exact keys ينفذ بعد توحيد العقد، ولا يجمع الحقول تلقائيًا. DTO-1 D10 snapshot دون aging buckets؛ API-1 يذكر الأعمار، فـA11 مؤجل حتى تعريف مستقل. DTO-1 n لبعض المؤشرات opening_student/trial_attempt/payment/invoice؛ هذه ليست distinct canonical families المطلوبة للقمع؛ نحتفظ بوحدة القياس ونحسب privacy population منفصلة في الخادم، لا ننشر عددًا غير آمن. phase1 original 10 keys وAPI-1 11 endpoints ليست تطابقًا واحدًا لواحد، ولا نوسع العقد من قائمة الاختبارات.

## 7. ما لا نعرفه بعد

- **البيانات الواقعية:** لم تُفحص D1 أو production أو حجم العينات أو مدة التاريخ أو completeness. لا نعرف كم يومًا مفقودًا من Meta أو تغطية partitions، وهل M/D متصالحان، وهل مصادر الدفع/refund مكتملة. observed_days ليس proof. لا نعرف نسبة الأسر القابلة للإسناد أو أثر الاستيراد/الدمج/الإخفاء.
- **التعريفات:** DD-O1/O2 first-paid qualifying/import/refund/merge، تاريخ acquisition موثوق ونافذة نضج/mapping/تصنيف unknown. CLAUDE يذكر first touch والدفع النهائي؛ لا نختلق سياسة نافذة أو تخصيص من مجرد هذه القاعدة. DD-O3 basis/rounding؛ DD-O4 تكلفة المبيعات والخدمة وتخصيصها بكل عملة؛ DD-O5 family churn/pause/retention وعمر الفوج وتاريخ النموذج؛ DD-O6/A02/B20 raw vs posting/refund settlement والتسوية/المتأخرات/المهلة/aging، تاريخ as-of غير مثبت. عدد أشهر نضج LTV وmodel validation ليس معلومًا، فلا threshold مصطنعة.
- **الصلاحيات والخصوصية:** DD-O7 team membership، sales.adSpend.read الحالي وقرار الإبقاء/التقييد، marketing.revenueAggregate بلا route مثبتة، حدود k=20 الأسرة/المدرس والحجب التكميلي، release/caching/export policy. لا ضمان anonymization بمجرد k؛ تعارضات DTO/API المذكورة فوق تحتاج قرارًا.
- **FX:** قرارات B26 (أ–ح) ما زالت مفتوحة: عرض فقط أم تقدير مستقل، مصدر ونوع، دورية، تقريب، صلاحية تصحيح وقفل، التقادم، KPI. التوصية الحالية معلوماتي manual-confirmed فقط. لا جدول أو migration منفذ أو feed مختبر في staging، ولا تحقق جديد من شروط الخدمة أو الزوج الحي في هذه المهمة. لا أثر FX على المال.
- **التنفيذ:** daily_stats مذكور في CLAUDE لكن عقده وجاهزيته للوحة غير مثبتين؛ لا نعرف حجم D1 reads/CPU والاستعلامات النهائية، cap/retention أو خطة materialization آمنة. لا endpoints جديدة مسجلة، ولا test acceptance منفذ، ولا تأكيد أن كل فروع الكود/الوثائق دُمجت. test/reports.test.ts وreports-matrix.test.ts وmeta-spend.test.ts وbilling-overdue-planner.test.ts وbilling-credit-notes.test.ts وbilling-refunds.test.ts وprivacy-registry.test.ts أعيد فحص مقتطفات حالات الاختبار في المرجع، لا نتائج تشغيل؛ لا claim coverage كاملة. TASKS يشترط اختبارات ومعايير وأسبوع تشغيل فعلي لمرحلة السيستم الأولى، لم يتحقق هنا.

## 8. قرار التمام والتسليم

هذه قائمة قبول تصميمية وليست release sign-off. أولًا Claude يثبت العقد والأدوار والـowning queries والسياسات مع المالك، يكتب الاختبارات المقترحة ويشغّل regression للمصادر دون تغيير semantics، ثم يسجل نتائج G وD/A/X، وC يظل deferred مع نجاح اختبار null/omission فقط. لا PASS عام للوحة قبل نجاح الأمان والخصوصية والفصل، وإثبات التغطية والمصالحة لكل قيمة متاحة، ومراجعة 011 على SHA التنفيذ؛ لا ادعاء جاهزية إنتاج حتى مع نجاح الاختبارات دون شروط TASKS/قرار المالك. الملف الوحيد في هذا التسليم docs/DASHBOARD-PHASE1-ACCEPTANCE.md؛ لا تغيير contracts/dispatcher/module.ts أو src/migrations/permissions/privacy، لا merge/deploy/spend ولا commits وسيطة. Claude يملك التنفيذ بتكليف منفصل.
