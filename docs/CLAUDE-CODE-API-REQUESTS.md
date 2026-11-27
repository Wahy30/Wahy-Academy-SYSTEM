# طلبات تكامل API إلى Claude Code — Billing screens

**الحالة:** technical decision, owner unconfirmed. Money logic reviewed by ChatGPT only, not an independent human review. ده ملف تسليم للتكامل، مش إعلان إن الـ API موجود أو إن الصلاحيات اتغيرت. لا merge ولا deploy ولا owner approval ولا تفعيل مصادر مالية أو دفع أو إنفاق. بيانات الاختبار المطلوبة وهمية فقط.

## 1. النطاق والمراجع المثبتة

| المصدر | Commit |
|---|---|
| pilot/screen-invoice-1 — docs/SCREEN-invoice.md + src/modules/billing/ui/invoice/{client,types,validation}.ts | e1e81657f94541b03cd5d432aff2458da459636c |
| pilot/screen-expense-1 — docs/SCREEN-expense.md + src/modules/billing/ui/expense-client.ts | 7aab406dbca33db87ce0412c8e601770e5e0337e |
| pilot/screen-payroll-1 — docs/SCREEN-payroll.md + src/modules/billing/ui/payroll-client.ts | f9102c4bac6e9371a0a849181741013f1ecd2d46 |
| pilot/accounting-review-11 — src/modules/billing services + contracts/permissions.ts | cb78df75066c6f5c4e86beb7d6cebb5a0c878b49 |
| UI base — pilot/polish-2d | 6fc2e210a49883aa9431d96d7a1e307e6c340f14 |

المطلوب 22 route مقترحة (6 invoice + 8 expense/ad spend + 8 payroll)؛ كل المسارات بالنسبة إلى /api. الـ client الحالي بيستخدم same-origin api()؛ مفيش route من الـ 22 متسجلة في billing/module.ts على مرجع الحسابات. dependencies الموجودة بالفعل منفصلة في §7. قرارات الشاشة: agreed by engineer, ChatGPT and Main; unconfirmed by owner. شروط التكامل الإضافية أدناه مطالب قبول، مش ادعاء إنها اتنفذت. Claude Code هو المسؤول عن billing/module.ts، handlers، permissions.ts، contracts، dispatcher، jobs، وتعديلات الخدمات اللازمة بعد المراجعة. الـ document branch يضيف الملف ده فقط.

## 2. الصلاحيات والأخطاء المشتركة (AC لكل route)

المفاتيح المقترحة في عمود Route permission هي **المفاتيح الموجودة بالفعل** لاختبار ModuleDef (مفتاح واحد لكل route). المجموعات دي بتحدد باقي الشروط الإلزامية داخل الـ handler والخدمة:

| Gate | Route permission حسب الجدول | Effective service access |
|---|---|---|
| I | billing.recordPayment | human owner/admin؛ billing.read=all + billing.recordPayment=all |
| E | payroll.manage | human owner/admin؛ payroll.manage=all + billing.recordPayment=all |
| A | adSpend.read للـ GET؛ adSpend.manage للـ POST | owner فقط؛ adSpend.read=all + adSpend.manage=all + billing.recordPayment=all |
| PR | payroll.read | human owner/admin؛ payroll.read=all + billing.recordPayment=all |
| PW | payroll.manage | human owner/admin؛ payroll.read=all + payroll.manage=all + billing.recordPayment=all |
| PO | payroll.read | teacher فقط؛ payroll.read=own + active user + linked active teacher؛ dedicated own service، ليس ledgerAuth الإداري |

**AC-G01 — Live authorization:** نفّذ ledgerAuth فعليًا لكل handler إداري (I/E/A/PR/PW)، حتى GET list/detail/categories/policy/accounts، قبل أي قراءة مالية. ledgerAuth يتطلب authorization.permission=billing.recordPayment وscope=all، principal.kind=user، role owner/admin (ownerOnly عند الحاجة)، tx.actor='user:'+userId، tx.pending=0، وusers row مطابق للدور ونشط وغير محذوف. sales لديه billing.recordPayment=all لكنه ليس إدارة. مجرد route grant أو إخفاء زر ليس حماية. اختبر 403 بدون أي بيانات لدور sales، marketing، teacher، service token، user موقوف/محذوف أو role قديم. PO استثناء صريح محدود النطاق، §6، وليس توسيع ledgerAuth.

**AC-G02 — تركيب الصلاحيات:** ledgerAuth الحالي ينادي requireScope على authorization.permission بالاسم، لذلك auth الناتج من route عليه payroll.read/manage أو adSpend.read/manage لا يكفي لوحده. Claude Code يضع integration authorization مركزي موثوق يتحقق من كل grant/scope من principal الحقيقي ويكوّن context صالح للخدمة بعد التحقق، أو يعيد تنظيم الحارس المشترك مع الحفاظ على كل قيوده؛ لا تبدّل permission لمجرد إرضاء requireScope، لا تخترع principal أو تتجاوز middleware. اختبر missing grant واحد مع بقاء الباقي، وفقد الصلاحية بين read/confirm. payroll-client حاليًا يختبر payroll.read/manage ودور الإدارة؛ billing.recordPayment الإضافي إلزامي في السيرفر حتى لو الشاشة سمحت بسبب مصفوفة مستقبلية مختلفة.

**AC-G03 — Route ordering & strict inputs:** سجّل /billing/payroll/mine و/billing/payroll/categories قبل /billing/payroll/:id، وكل static segment قبل أي param متعارض. تحقق من ULID للـ path، inject الـ id الموثوق إلى service input (draft_id/expense_id/payroll_id)، ارفض body id مختلف بـ400، لا تسمح للـ body بتجاوز id أو decision أو actor. ارفض unknown fields وquery parameters غير المتفق عليها؛ GET بدون body. اختبر static route لا يتم تفسيره كـ id، وpath/body mismatch لا يكتب شيء. في invoice client لا يرسل draft_id في body أصلًا؛ الـ handler هو اللي يضيفه.

**AC-G04 — Error envelope:** استخدم {error:{code,message}} الحالي. رموز الجداول اختصارات لتطبيق القواعد على كل صف: B=400 validation، U=401 unauthorized، F=403 forbidden/csrf، N=404 not_found، C=409 conflict، R=429 rate_limited، S=500 internal. كل route: U/F/R/S مشتركة، والـ B/N/C الموضحة بالصف حسب الحالة. بعض خدمات read الحالية ترمي conflict عند غياب السجل؛ على Claude تحديد mapping صريح للغياب/عدم الإتاحة (404 للـ scoped missing دون كشف وجود سجل، 409 لتعارض الحالة/التسوية)، لا تعرض exception خام أو تخلط 409 مع 400. 403/404/network في UI = غير متاح؛ 400 = راجع الإدخال؛ 409 = تعارض، وليس كل 409 دليل قفل أو overlap؛ 401 يحترم session handling. malformed success/انقطاع بعد كتابة = نتيجة غير مؤكدة، لا success ولا retry تلقائي ولا صفر. لا رسائل فيها أسماء أو معرفات أو تفاصيل غير لازمة.

**AC-G05 — DTO & privacy:** return allowlisted shapes فقط؛ لا تسرب raw history/journals/notes/contact data، ولا actor details أو أرقام حقيقية. IDs في JSON حسب الحاجة، في UI داخل details expander فقط. missing/null = غير متاح، لا fake zero أو empty ناجح عند منع القراءة. bounded pagination مستقرة، cursor آخر صف معروض فقط إذا فيه صف زائد، لا duplicate IDs، ولا silent truncation. افصل USD/EGP.

**AC-G06 — Money:** كل المبالغ integer minor units آمنة (Number.isSafeInteger؛ USD/EGP؛ 2 decimal places)، صريحة العملة، بلا FX ضمن هذه الشاشات، بلا cross-currency totals، بلا -0، بلا float decimal arithmetic. create expense/payroll positive؛ base manual ad يسمح صفر فعلي، adjustment signed nonzero. invoice line positive، discounts nonnegative وnet positive. اختبار كسور/overflow/unknown currency/mixed currency/-0 والحد الأقصى، مع عدم حدوث أي write عند الرفض. لا تثق في totals/cap من العميل. معاينة exact أو persisted draft؛ لا تقريب عائم.

**AC-G07 — Durable idempotency:** createPayroll/createExpense/enterManualAdSpend UUIDv4 إجباري، normalization للحروف ثم operation-specific key hash (correctionKey)، لا raw UUID في DB/audit. same key + same normalized facts + same created_by actor يعيد نفس acknowledgement؛ اختلاف أي fact أو actor =409 دون كتابة (حتى بعد reload أو simultaneous requests؛ تحقق من winner عند race). اختبر same actor retry، different actor، changed amount/currency/dates/category/reason، invalid UUID=400، concurrent identical requests ينتج أثر واحد. Expense receipt normalize حسب الخدمة. revise/cancel/confirm يتبع expected_version أو immutable draft identity حسب الـ route، لا اختراع UUID لهذه العمليات. createInvoiceDraft حاليًا بلا idempotency، فلا production قبل durable request key/hash + actor + recovery/replay (والـ revise يحتاج recovery لحالة الرد المفقود أيضًا)؛ client الحالي لا يرسل المفتاح. اتفق على schema/نسخة العميل الجديدة قبل التفعيل، لا تتظاهر إن المفتاح موجود. لا تكفي in-memory UI guard.

**AC-G08 — Atomic confirm:** revalidate كل شروط التأكيد في نفس transaction/batch التي تسجل source + history + journal + events/audit: active actor/grants، version/state، dates، source enabled، category/account mapping، family/subscription أو teacher scope، currency، cap، overlap، period lock، replay. استعمل guardActor/guardDraft/guardPayroll/guardExpense وcanonical predicates من الخدمات/SQL migrations؛ لا تعمل نسخة SQL مختلفة في HTTP handler. لو preflight رجع صالح وحصل تغيير قبل commit لازم reject/rollback كامل. اختبار failure snapshot لكل الجداول المتأثرة، اختبار concurrent confirmations وstale state؛ التأكيد لا يسجل cash settlement. source flags تظل كما هي.

**AC-G09 — Dates & locks:** ISO Cairo dates. due_date إجباري بدون تاريخ افتراضي مخترع؛ invoice period_end > period_start. payroll period_end <= Cairo today؛ مطلوب قبول جديد period_end > period_start، لكن المصدر المثبت payrollFacts وpayroll-client يقبلان المساواة (start<=end) والفترة شاملة الطرفين: TODO توحيد صريح بين UI/service قبل production بعد قرار owner، لا تدّعي إن الشرط الصارم موجود بالفعل. اختبر رفض equal/reversed/future payroll في create/revise/confirm الجديد وفق الطلب، مع إمكانية قراءة historical same-day data دون إعادة تعريفها. expense_day لا مستقبل؛ locked period =409 مش400. expense/payroll confirm يرسل deferral_reason:null؛ no automatic deferral. الفاتورة: lock على **تاريخ posting المحسوب من السيرفر** داخل stageNewInvoiceLedger/stageJournal ومسار DB guard، لا period_start/due_date بديلًا عنه؛ تحقق من lock/source race داخل batch، closed posting=409 وليس invoice validation أو generic 500. locked period لا ينتج journal أو invoice/history جديد. لا expose stageJournal/postJournal كـ HTTP عام.

## 3. Sales invoice — 6 routes مقترحة

Discount={mode:'amount'|'bps',value:int} (bps 0..10000). DraftInput={family_id,period_start,period_end,due_date,currency,discount,lines:[{subscription_id,currency,amount,discount}]}، 1–20 distinct subscriptions. DraftView={id,status,version,invoice_id:null|ULID,standard_cap_bps:null|int,owner_override:null|0|1,family_id,period_start,period_end,due_date,currency,subtotal,discount_mode,discount_value,invoice_discount,discount_total,total,cap_bps,lines:[{subscription_id,currency,amount,discount_mode,discount_value,line_discount,invoice_discount}]}. Status draft/superseded/cancelled/confirmed/voided/returned. Reason correction/duplicate/service_cancelled/other.

| ID | Method/path | Route permission / gate | Request → Response | Actual service / errors |
|---|---|---|---|---|
| INV-01 | GET /billing/invoice-discount-policy | billing.recordPayment / I | none → {actor_role,cap_bps,standard_cap_bps} | ledgerAuth + discountPolicy; N/C |
| INV-02 | POST /billing/invoice-drafts | billing.recordPayment / I | DraftInput → {draft_id} | createInvoiceDraft; B/N/C |
| INV-03 | GET /billing/invoice-drafts/:id | billing.recordPayment / I | path → DraftView | readInvoiceDraft + safe projection; B/N/C |
| INV-04 | POST /billing/invoice-drafts/:id/revise | billing.recordPayment / I | {reason_code,draft:DraftInput} → {draft_id} new ID | reviseInvoiceDraft; B/N/C |
| INV-05 | POST /billing/invoice-drafts/:id/cancel | billing.recordPayment / I | {reason_code} → {draft_id} same ID | cancelInvoiceDraft; B/N/C |
| INV-06 | POST /billing/invoice-drafts/:id/confirm | billing.recordPayment / I | {} → {invoice_id} | confirmInvoiceDraft → stageDraftInvoiceIssuance + stageNewInvoiceLedger; B/N/C |

معايير قبول لكل صف، بالإضافة إلى AC-G:

- INV-01: effective cap للـ actor من settings؛ standard cap وrole مطابقان؛ default الحالي 2000 bps standard و10000 owner غير مؤكدين (لا hard-code في client). invalid setting=409؛ read-only بلا side effects، discountPolicy قد يضيف assertions إلى transaction context فلا commit كتابة لمجرد القراءة.
- INV-02: due_date موجودة وصحيحة، family canonical live، line ids distinct، valid currency/amounts/discounts؛ normalizeDraft يحسب من facts، create immutable draft + history فقط؛ لا invoice/journal/payment في هذه الخطوة. durable key requirement §2 AC-G07 قبل production.
- INV-03: exact ID، authorized live family (readInvoiceDraft الحالي لا يطبق live-family check بنفسه؛ مطلوب للـ route)، كل normalized facts وcap/owner_override/line allocations/dates وinvoice_id إن أكد؛ لا كشف history/actor. لا يجوز الترحيل إذا قراءة المسودة لا تطابق preview.
- INV-04: reason من القائمة؛ new immutable draft/version lineage، supersede السابق atomically؛ family/currency/period ثابتة، due_date والخصم/lines وفق validation؛ stale أو terminal=409. لا duplicate revision عند رد مفقود دون reconciliation.
- INV-05: reason إجباري؛ draft فقط؛ append history ولا journal أو cash؛ exact ID acknowledgement؛ رفض terminal/stale بدون تغيير.
- INV-06: لا تربط issueInvoice مباشرة؛ قد ينشئ invoice دون atomic ledger مع draft history. استعمل confirmInvoiceDraft، يعيد invoice_id عند replay الصحيح لمسودة مؤكدة مع live actor/family؛ actual issue+ledger+history+event في batch واحدة. فحص cap للـ actor الحالي (حتى لو غير منشئ المسودة)، تجاوز السقف =400 validation برسالة آمنة "invoice discount cap exceeded" / "الخصم يتجاوز الحد المسموح لحسابك" وليس 409. الـ client العام يتجاهل raw message، فلو مطلوب تمييز دقيق بين أنواع 400 اتفق على stable safe discriminator قبل تغيير العقد. **owner_override=1 draft لا يؤكده admin حتى لو cap ارتفع**؛ null metadata fail closed للـ admin في التكامل الجديد. هذا الشرط مطلوب إضافته server-side، ليس السلوك الكامل الحالي (الخدمة تعيد حساب current cap). اختبر owner creates over standard/admin confirm=400 cap validation، cap raised/admin owner_override still denied (403 أو 400 ثابت متفق عليه للـ override نفسه؛ لا يصدر فاتورة)، cap changed أثناء confirm=rollback. راجع persisted lines وsubtotal/discount_total/total، active source/period lock، family/subscription eligibility/overlap؛ failed confirm لا يغير history أو يترك partial invoice. بعد confirm read-only، correction route خارج النطاق.

**Invoice money & overlap:** normalizeDraft يستخدم half-up BigInt للـ bps: (base*bps+5000)/10000 integer division؛ line discounts أولًا ثم invoice discount على remaining subtotal؛ يوزع invoice discount بالتتابع على line net حسب subscription_id ascending، حتى استنفاد المبلغ. المعاينة تطابق هذا أو تعرض persisted DraftView؛ اختبار ترتيب مدخلات مختلف، rounding half-cent، combined cap، 100% يؤدي إلى zero net مرفوض، mixed currencies. راجع normalizeDraft + stageDraftInvoiceIssuance، FAMILY_AND_MERGED_SQL / OVERLAP_IDS_SQL / DRAFT_NO_OVERLAP_SQL في invoice-issuance.ts؛ **invoice half-open** period_start < other_end AND period_end > other_start (touching boundaries ليست overlap). تشمل merged ancestors وحالات الفواتير كلها إلا controlled returned replacement lineage وفق canonical SQL (void + exact period/currency + prior draft root + reversed allocations وغيرها من الشروط). لا تستخدم ignore-all-voided أو payroll inclusive SQL للفواتير. اختبر adjacent، overlapping، merged ancestor، unrelated voided invoice، allowed returned replacement وrace. فحص الإقفال على actual posting date في stageNewInvoiceLedger/stageJournal (§2).

## 4. General expense — 6 routes مقترحة

ExpenseFacts={category_code,currency,amount,expense_date,payee_label,description,receipt_ref:null|'internal_receipt'}. payee_label وdescription أكواد فعلية من expense-labels.ts لا نص حر أو category مخترعة. receipt_ref محفوظ null أو receipt_<expense_id>. ExpenseView envelope={expense:{expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,receipt_ref,journal_id,posting_date},payment_status,paid_amount,outstanding}؛ status draft/confirmed/cancelled/voided؛ payment_status paid/partial/unpaid/not_payable/null؛ paid_amount/outstanding nullable minor units؛ journal_id/posting_date null للـ draft/cancelled.

| ID | Method/path | Route permission / gate | Request → Response | Actual service / errors |
|---|---|---|---|---|
| EXP-01 | GET /billing/expense-categories | payroll.manage / E | none → {can_manage:boolean,rows:[{code,label}]} | new bounded catalog projection using expenseCategory + ledger-catalog; N/C |
| EXP-02 | POST /billing/expenses | payroll.manage / E | {expense:ExpenseFacts,idempotency_key:UUIDv4} → {expense_id,version:1} | createExpense; B/N/C |
| EXP-03 | GET /billing/expenses/:id | payroll.manage / E | path → ExpenseView envelope | readExpenseDraft/readExpense minimal DTO; B/N/C |
| EXP-04 | PATCH /billing/expenses/:id | payroll.manage / E | {expense_id,expected_version,expense:ExpenseFacts} → {expense_id,version} | reviseExpense; B/N/C |
| EXP-05 | POST /billing/expenses/:id/confirm | payroll.manage / E | {expense_id,expected_version,deferral_reason:null} → {expense_id,version,journal_id} | confirmExpense; B/N/C |
| EXP-06 | POST /billing/expenses/:id/cancel | payroll.manage / E | {expense_id,expected_version,reason_code} → {expense_id,version} | cancelExpense; B/N/C |

- EXP-01: ledgerAuth + grants، active latest expense-category mapping وactive expense account فقط؛ max500، no silent truncation أو IDs بدل labels؛ can_manage=true بعد authorization الحقيقي وإلا 403/explicit unavailable capability، لا settings.manage ولا تعديل catalog. Empty rows فقط عند successful authorized empty.
- EXP-02: validate expenseDay (Cairo today حد أقصى)، approved label codes، category mapping، currency/positive minor amount؛ receipt optional؛ UUIDv4 hash + replay AC-G07؛ draft/history فقط. الخدمة تسمح draft على يوم مقفول لأن مفيش posting؛ لا تدّعي أنه مؤكد. رفض replay مختلف بـ409.
- EXP-03: exact id/version/state؛ live authorization؛ minimal fields فقط لا history/payments/journals/lines. paid/outstanding من readExpense balance أو null إن غير متاح؛ paid only if confirmed and paid_amount=amount and outstanding=0. draft/cancelled/voided not_payable لا outstanding حقيقي؛ لا infer paid أو zero من غياب بيانات.
- EXP-04: path/body match، expected_version current، draft فقط، نفس facts يرجع نفس version أو changed +1، validated category/date/labels/amount، no journal. stale/terminal=409.
- EXP-05: explicit review للـ amount/currency، deferral_reason=null؛ open period، source enabled، category/payable mapping and actor/version rechecked in transaction. Dr expense / Cr expense_payable؛ one journal + history atomically، version+1؛ locked date=409، لا تحويل لـ400 أو auto deferral، no payment. exact service replay لا duplicate.
- EXP-06: expected_version + reason_code (correction/duplicate/expense_cancelled/retired_category من accounting-reasons.ts)، draft فقط، version+1، no posting; terminal/stale=409. confirmed records never edited/cancelled من هذا المسار؛ reversal لاحقًا.

Expense payment/void/list historical (غير مطلوب في client الحالي) خارج النطاق؛ لا route مخترعة. لا recordExpensePayment من زر confirm.

## 5. Manual ad spend — قرار قبل الـ routes + 2 routes مقترحة

**AC-AD0 — Permission contradiction (integration gate):** ROLE_GRANTS: owner FULL، marketing adSpend.manage=all، admin مفتاح adSpend.manage محذوف، بينما enterManualAdSpend يستعمل ledgerAuth (human owner/admin + billing.recordPayment). تقاطع السياسة الحالية = owner-only manual ledger manage؛ admin وmarketing لا manual form ولا POST، unavailable مصمم بدل زر يضرب 403. لا توسع ledgerAuth لـ marketing. TODO Claude Code والـ owner: تثبيت السياسة قبل تسجيل routes، وفصل grant للـ ledger لو لزم لاحقًا (لا key جديدة في الملف ده ولا منح permissions). 

المساران ليسا واحدًا: POST /meta/spend الحالي (adSpend.manage؛ meta service يكتب ad_spend_daily، ومعه POST /meta/spend/import) وPOST /billing/ad-spend/manual المقترح (enterManualAdSpend يكتب ad_spend_entries). لا fallback لـ Meta ولا dual-write ولا نسخ تلقائي. قبل integration اتفق على مصدر الحقيقة، account/day/currency identity، reconciliation وdeduplication بين المسارين بحيث لا يُحتسب نفس الصرف مرتين. لا تغيير Meta grant ضمن هذا الطلب.

ManualSpend={account_id,day,campaign_key:'account',currency,amount,kind:'base'|'adjustment',reason_code:null|string,idempotency_key:UUIDv4}.

| ID | Method/path | Route permission / gate | Request → Response | Actual service / errors |
|---|---|---|---|---|
| AD-01 | GET /billing/ad-spend/accounts | adSpend.read / A | none → {can_enter_manual:boolean,rows:[{id,label,currency,sync_start_date:null|ISODate}]} | new restricted list using ad_spend_account_state/readAdSpendAccount; N/C |
| AD-02 | POST /billing/ad-spend/manual | adSpend.manage / A | ManualSpend → {entry_id} | enterManualAdSpend + required transactional period guard; B/N/C |

- AD-01: owner-only effective grants + ledgerAuth؛ active accounts bounded max500، account label safe (لا external ID/token)، explicit currency، sync_start_date صحيح؛ capability true فقط لو مسموح، denied no form؛ لا fetch/submit للـ admin/marketing؛ no settings mutation.
- AD-02: UUIDv4 hash + identical key/facts/actor replay؛ day <= today، daily account total campaign_key='account' فقط؛ currency matches account، base >=0 reason null، adjustment signed nonzero مع سبب correction/recording_error/platform_credit وbase موجود. enforce account active/version، sync cutover (manual base قبل sync start فقط)، account-level exclusivity، unchanged base evidence in batch؛ conflicts=409، invalid input=400. **enterManualAdSpend الحالي لا يفحص lock ولا يرحّل journal**؛ add canonical closed-period guard atomically (closed=409، no deferral)، race test. ACK entry_id يعني spend entry فقط، مش cash/payment/posting؛ no ad-ledger posting or provider call. Test distinct actors and replay, no Meta write, no duplicate across sources upon reconciliation policy.

## 6. Manual teacher payroll — 8 routes مقترحة

PayrollFacts={teacher_id,category_code,period_start,period_end,amount,currency}. PayrollRow=PayrollFacts+{payroll_id,version,status,posting_date,category_label,paid_amount,outstanding}. status draft/confirmed/cancelled/voided؛ posting_date null for draft/cancelled؛ category_label nullable؛ paid_amount/outstanding nullable nonnegative minor units. PayrollPage={rows:PayrollRow[],next_cursor:null|ULID}; client يضيف teacher_name من profile محليًا، وليس لازمًا في API. ConfirmBlock=null|{kind:'closed_period'}|{kind:'overlap',period_start,period_end}؛ جديد safe read-only projection لا يثبت approval.

| ID | Method/path | Route permission / gate | Request → Response | Actual service / errors |
|---|---|---|---|---|
| PAY-01 | GET /billing/payroll | payroll.read / PR | limit=25, optional cursor → PayrollPage | new bounded state list, not readPayrollByPeriod (GL movement report); B/N/C |
| PAY-02 | GET /billing/payroll/mine | payroll.read / PO | limit=25, optional cursor → PayrollPage own confirmed/voided | new own service; B/N/C |
| PAY-03 | GET /billing/payroll/categories | payroll.manage / PW | none → {rows:[{code,label}]} | new active expenseCategory/catalog projection; N/C |
| PAY-04 | GET /billing/payroll/:id | payroll.read / PR | path → {row:PayrollRow,confirmation_block:ConfirmBlock} | readPayrollDraft/readPayroll + new eligibility read; B/N/C |
| PAY-05 | POST /billing/payroll | payroll.manage / PW | {payroll:PayrollFacts,idempotency_key:UUIDv4} → {payroll_id,version:1} | createPayroll + guardPayrollTeacher + expenseCategory; B/N/C |
| PAY-06 | PATCH /billing/payroll/:id | payroll.manage / PW | {payroll_id,expected_version,payroll:PayrollFacts} → {payroll_id,version} | revisePayroll; B/N/C |
| PAY-07 | POST /billing/payroll/:id/confirm | payroll.manage / PW | {payroll_id,expected_version,deferral_reason:null} → {payroll_id,version,journal_id} | confirmPayroll; B/N/C |
| PAY-08 | POST /billing/payroll/:id/cancel | payroll.manage / PW | {payroll_id,expected_version,reason_code} → {payroll_id,version} | cancelPayroll; B/N/C |

- PAY-01: ledgerAuth + payroll.read all، bounded state list (limit 25 client؛ cursor stable، max response 100 client)، لا aggregate report بديل؛ safe read balances حسب الحالة، لا false zeros/no pagination leak؛ teacher/sales/admin missing billing grant rejected.
- PAY-02: **خدمة جديدة mandatory**؛ readPayroll/readPayrollDraft يستعملان ledgerAuth فلا reuse مباشر أو fake admin principal. derive teacher_id من authenticated active user role=teacher، active linked teacher غير محذوف (راجع policy لحالات suspension، fail closed حيث مطلوب)، payroll.read own؛ query scoped في DB before pagination and projection، no caller teacher_id أو bypass filter. confirmed/voided own only، no draft/cancelled/history/journals/other actor details. الـ client يتأكد من GET /teachers/me profile ويطابق teacher_id؛ mismatch/missing linked teacher=404، wrong grant=403. اختبر مدرسين وdraft/confirmed/voided، spoofed id/cursor، revoked/disabled link، missing profile، وعدم تسريب teacher آخر. لا تجعل هذا الاستثناء يُستخدم لباقي routes.
- PAY-03: ledgerAuth + payroll.read/manage all؛ active latest expense mapping + active expense account؛ max500 no silent truncation؛ لا settings permission/write.
- PAY-04: exact id and gate؛ safe DTO/readPayroll balances؛ ConfirmBlock required (null أو closed_period أو overlap dates فقط)، non-draft block=null؛ نفس lock/overlap predicates من confirmPayroll، لا نسخ SQL مختلفة؛ إذا قفل وتداخل معًا lock may take precedence. لا disclosure لـ other teacher أو journal/history IDs. Race بعد GET يعاد فحصه بالـ confirm. اختبر missing/invalid block يمنع confirmation في client، 409 يعيد قراءة تفاصيل البلوك الفعلية بدل اختراع dates.
- PAY-05: UUIDv4 hash + actor/facts replay، positive amount، explicit currency، nondeleted teacher (guardPayrollTeacher الحالي يسمح inactive nondeleted للتعويض التاريخي، لا تخلط مع active authenticated actor)، approved category، period_end <= Cairo today، strict end>start المطلوب مع caveat AC-G09. create draft فقط، no accrual.
- PAY-06: path/body match + expected_version، draft only؛ no-op same version، changed +1؛ نفس validations PAY-05؛ stale/terminal=409؛ no journal.
- PAY-07: exact confirmed facts, expected_version، deferral_reason=null، actor + teacher + category + source payroll_accrual + period + overlap rechecked atomically؛ version+1، Dr expense / Cr salary_payable، مش payment؛ replay نفس confirmation يعيد original journal وفق service version/date/reason، no duplicate. closed=409، no deferral؛ transaction race leaves no new history/journal. 
- PAY-08: reason correction/duplicate/incorrect_calculation/retired_category، expected_version، draft only، version+1، no journal؛ stale/terminal=409. لا cancel confirmed.

**Payroll overlap (AC-PAY-OVERLAP):** confirmPayroll في payroll-ledger.ts يستعمل **inclusive endpoints** لنفس teacher، يستبعد نفس payroll_id، confirmed history فقط مع NOT EXISTS voided history؛ predicate: h.period_start<=new_end AND h.period_end>=new_start. استخرج/reuse نفس canonical SQL constant أو owning-service query للـ ConfirmBlock والـ confirm والـ transaction assertion، لا copy/paste بديل. حافظ على معنى voided exclusion، لا تستبعد paid أو currency-different confirmed record بلا قرار (الـ SQL لا يفلتر currency). اختبر touching both endpoints، overlap containment، disjoint by one day، voided ignored، same teacher different currency، different teacher، concurrent two confirmations. الـ period_end هو natural posting date؛ closed-period race يعاد فحصه. الفاتورة لها predicate مختلف (§3).
recordPayrollPayment وvoidPayroll والـ rates/automatic calculation والـ deferred late_salary خارج نطاق هذه الشاشة؛ confirmed not editable؛ لا تحسب paid/outstanding من button click.

## 7. Existing read dependencies (لا route جديدة)

الـ HTTP shapes هنا من clients المثبتة، والـ service role هو existing scope مع guard الشاشة الإضافي. كل route يطبق AC-G03/G04/G05 بالقدر المتصل به؛ مش مطلوب توسيع route scopes لمجرد الشاشة.

| Method/path | Permission / actual role | Request → response expected by client | Acceptance / errors |
|---|---|---|---|
| GET /families | families.read=all، invoice selection owner/admin gate I | limit=25, optional cursor → {families,next_cursor}؛ client يأخذ id,name فقط | authorized page only، stable cursor، search current page، N/F/B/C/R/S/U؛ لا retain phone/notes |
| GET /families/:id | families.read=all، invoice gate I | path → {family,children,...} | exact live canonical family/child membership، id/name فقط للـ selection؛ scoped missing N، B/F/C/R/S/U |
| GET /subscriptions | subscriptions.read=all، invoice gate I | family_id,limit=200 → {subscriptions}؛ id,child_id,family_id,start_date,end_date,currency,agreed_amount,package.key | no active-only filter؛ historical eligible overlap، reject foreign family/child، missing amount/currency unavailable، limit warning and no completeness claim؛ B/N/F/C/R/S/U |
| GET /teachers | teachers.read=all للـ administrative payroll selector (existing API own scope حسب الدور)، PR/PW | optional active filter (payroll uses unfiltered) → {teachers:[{id,user_id,name,gender,subjects,languages,max_weekly_minutes,active,updated_at}]} | include historical inactive nondeleted teacher for authorized selector؛ label not raw id؛ B/N/F/C/R/S/U |
| GET /teachers/me | teachers.read=own للـ teacher payroll؛ existing allowed scope للـ profile | no body → {teacher,availability} | authenticated link matches me.user.id؛ missing profile=404 "مش مدرس/لا يوجد ملف مدرس مرتبط" في سياق profile detection، مش generic server error أو empty payroll؛ F/U/R/S، N for missing، C/B per actual validation |

Invoice selection يحتاج purpose-built minimal scoped lookup + pagination قبل production (existing broad response مش server redaction). لا تضف route لحد تحديد contract؛ don't assume missing labels or amounts from IDs. Payroll teacher-own service لا يعتمد على client profile ID كـ authorization.

## 8. أزرار ميتة / existing permission mismatches — لا إعادة فتح الصلاحيات

المراجعة دي على billing/module.ts وbilling/service.ts وbilling/requests.ts وreports/module.ts وreports/service.ts وteachers module/client. بعض الـ gates موجودة بالفعل في UI base؛ المطلوب acceptance regression، وليس ادعاء إن كل زر ظاهر حاليًا. HTTP shape التالي كما يحتاجه existing client؛ ليست routes جديدة من الـ22.

| Route | Route permission / actual service role | Request → Response | Acceptance & errors |
|---|---|---|---|
| POST /billing/payments | billing.recordPayment all؛ direct record owner/admin فقط | {family_id,amount,currency,paid_at,idempotency_key,allocations:[{invoice_id,amount}]} → {payment_id,amount,currency,allocations:[{invoice_id,amount,status}]} | sales لديه المفتاح لكن direct payment=403؛ hide/disable action؛ B validation, C conflicts, U/F/N/R/S؛ لا fake success |
| GET /billing/payments | billing.read all؛ administrative detailed reads | limit=25, optional cursor → {rows:[{id,family_id,kind,amount,currency,paid_at}],next_cursor} | sales no detailed read؛ 403 not empty، B/N/C/U/R/S حسب العقد |
| POST /billing/payment-requests | billing.recordPayment all؛ owner/admin أو sales حسب existing own family guard | نفس payment Draft → {request_id,status} | sales مسموح **طلب** تسجيل فقط ضمن scope؛ لا direct record؛ B/F/N/C/U/R/S، pending ليس payment |
| POST /billing/payment-requests/:id/confirm | billing.recordPayment all؛ requireDecisionAdmin owner/admin | {} → {request_id,status,confirmed_payment_id} | sales ممنوع 403؛ لا self-decision، validate pending/allocations؛ B/N/C/U/R/S؛ مسار decision ثابت من handler |
| POST /billing/payment-requests/:id/reject | billing.recordPayment all؛ requireDecisionAdmin owner/admin | {reason_code,reason_note?} → {request_id,status,confirmed_payment_id:null} | sales ممنوع 403؛ approved reason policy؛ UI requires settings.manage للـ reason lookup، لا توسعها؛ B/N/C/U/R/S |
| GET /billing/payment-requests | billing.read all؛ owner/admin | limit=25,cursor?,family_id?,status? → {rows:PaymentRequest[],next_cursor} | no global list to sales، F/B/N/C/U/R/S |
| GET /billing/payment-requests/mine | billing.recordPayment all؛ owner/admin/sales scoped creator | نفس query → {rows:PaymentRequest[],next_cursor} | only created_by authenticated actor، sales legitimate own flow stays؛ F/B/N/C/U/R/S |
| GET /billing/rejection-reasons | settings.manage؛ existing reason admin restriction | none → {rows:[{code,label,active,requires_note}]} | no sales decision/reason admin access؛ F/B/N/C/U/R/S |
| GET /reports/funnel | reports.read all؛ service requireAll، sales=team | from,to Cairo dates half-open max31 days → {source,timezone,status,basis,from,to,to_exclusive,entered,converted,samples,...notes} | sales 403/no button، لا treat team as all؛ B/N/C/U/R/S |
| GET /reports/hours | reports.read all؛ requireAll | month=YYYY-MM → {month,opening_hours,closing_hours,added_hours,new_hours,upgrade_hours,stopped_hours,lost_hours,reduction_hours,erased_hours,reserved_hours,taught_hours,hours_churn_percent,students_active_start,students_stopped,student_churn_percent,small_sample,stopped_by_reason,samples,...meta} | sales 403، actual null unavailable؛ B/N/C/U/R/S |
| GET /reports/stop-reasons | reports.read all؛ requireAll | month → {month,previous_month,samples:{current,previous},reasons:[{stop_reason_key,count,hours,small_sample,previous_count,previous_hours,previous_small_sample,count_delta,hours_delta}],...meta} | sales 403، month bounds 1001-01..9998-12، 19/20 small-sample boundary؛ B/N/C/U/R/S |
| POST /meta/spend | adSpend.manage؛ existing Meta route (owner/marketing, not admin) | existing Meta contract؛ **ليس client route لأي من الشاشات الثلاثة** | لا ننقل request/response للـ ledger أو نخترع shape؛ لا fallback؛ B/F/N/C/U/R/S حسب existing route |
| GET /billing/ad-spend/accounts + POST /billing/ad-spend/manual | adSpend.read/manage + billing.recordPayment + owner | shapes AD-01/02 | marketing/admin unavailable/hide؛ 403 قبل DB financial access؛ لا توسعة ledgerAuth |
| GET /teachers/me | teachers.read؛ linked authenticated profile | كما في §7 | 404 في profile detection يعني مش مدرس/مش مرتبط، لا generic error؛ لا تسريب بيانات آخر |

PaymentRequest={id,family_id,amount,currency,paid_at,status,created_by,reason_code,confirmed_payment_id,allocations:[{invoice_id,amount}]}. لا تحول request pending إلى cash. فرق reports.read all vs team يظل TODO لنطاق sales الحقيقي؛ لا تخترع team data scope. 

## 9. مفاتيح مستقبلية / قرارات مفتوحة

لا إضافة permissions.ts في هذا الفرع. billing.invoice.manage (اختياري لاحقًا)، expenses.read/expenses.manage (فصل عن payroll)، separate payroll confirm key (اختياري لاحقًا)، وربما separate ledger manual-ad key بعد حسم مساري الصرف. كلها مفاتيح غير موجودة، لا grants حاليًا، technical decision, owner unconfirmed. المطلوب الحالي الـ existing keys والتقاطع الموضح أعلاه. Owner-only manual ledger default لا يغير Meta marketing permission. TODO owner/Claude: policy owner_override historical restriction، strict payroll period vs existing same-day compatibility، idempotent invoice draft recovery contract، source-of-truth/dedup ad spend، minimal lookup projections، stable error discriminator، دور sales/team قبل أي توسيع. لا تضف تسوية أو reversal/credit-note endpoints غير مطلوبة من هذه الـ clients.

## 10. Acceptance run / handoff

- Claude Code يراجع الـ diff بين accounting وUI chains قبل integration؛ يربط 22 route بعد حسم blockers المذكورة، ويضمن static order والـ strict DTOs والـ auth الحقيقي. لا توصيل مباشر لـ issueInvoice أو generic journal posting.
- اختبارات HTTP + direct service integration بقاعدة D1 وهمية لكل صف وAC-G01..09 وAC-AD0 وAC-PAY-OVERLAP: role/grant/scope denial، active actor/race، path/body mismatch، exact replay vs changed actor/facts، closed period/race، cap/owner_override، invoice half-open vs payroll inclusive/voided، own scope، DTO bounds/redaction، no partial writes. Use existing test infrastructure؛ لا تعديل الاختبارات الأصلية هنا.
- Engineer يشغل typecheck وfull suite وweb build وfake-fetch/browser states بعد integration؛ verify exact reviewed amount/currency and saved draft, keyboard/mobile, no raw identifiers in main view. Source docs فيها test status مستقل لكل شاشة؛ لا تستنتج منه إن routes الحالية شغالة. Reports-23 verification reported by engineer: four of four chosen boundary variants detected؛ ليس دليل دمج الشاشات.
- هذا commit docs فقط، no code/tests authored or executed by ChatGPT في المهمة دي. كل acceptance criteria أعلاه مطلوب التحقق منها فعليًا؛ no merge, no deployment, no owner approval.
