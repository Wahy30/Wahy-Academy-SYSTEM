# Audit retention options — الاحتفاظ بالسجلات وتنظيفها

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

مرجع ثابت: `pilot/impl-int-10-1` عند `07f0248209a3dda9b6fcec95905769060edf0443`. حصر من قراءة migrations ومسارات الكتابة والتنظيف والوثائق والاختبارات، وليس قياسًا على D1 حقيقي. أحمد (المستخدم، ليس مالكًا قانونيًا) يحدد اتجاه العمل؛ اعتماد سياسة الاحتفاظ القانونية والمالية للمالك والمختصين. المال: reviewed by ChatGPT only, not an independent human review. بيانات وهمية فقط؛ لا تغيير schema أو source أو tests أو settings أو نشر أو حذف.

## 1. الوضع الحالي والقرارات القائمة

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- `CLAUDE.md:132,269,444–445` و`TASKS.md:16–22`: تاريخ الحالة وaudit، كل كتابة أعمال تُسجل، ولا route لتعديل/حذف audit. `migrations/0002_core_foundation.sql:30–51` يفرض append-only؛ `0003_audit_redaction.sql:1–27` يسمح بمحو القيم الشخصية بتصريح مقيد ويمنع حذف التصاريح؛ `0004_audit_redaction_strict.sql:1–23` يشدد التعديل ثم `0007_families.sql:183–248` يعيد تعريف حارس UPDATE للمفاتيح المتداخلة والمصفوفات. DELETE يظل ممنوعًا. هذا قرار سابق محفوظ لا نقترح تجاوزه بصمت.
- `src/worker/tx.ts:9–15,82–93,126–164,220–246`: سطر audit لكل استدعاء tx.run عند نجاح batch، وليس لكل صف متأثر؛ حتى UPDATE بلا صف مطابق قد يولد audit. emit يزيد events دون audit مستقل؛ enqueueJob يزيد jobs وaudit. حالات outbox وتقدم jobs وheartbeat استثناءات بنية تحتية موثقة. `src/worker/app.ts:143–154` يضيف سطرًا للطلب غير GET الناجح بلا audit من Tx. الفشل قبل commit لا يضيف أثر batch، لكن بعض مسارات الخطأ تلتزم بكتابة مقصودة، مثل فشل الدخول؛ وبعض التنظيف على batches مستقلة.
- `TASKS.md:33` ينص أن login_attempts والجلسات المنتهية لا تُنظف بعد، ويقترح job يومي بدفعات. `TASKS.md:45,55` يذكر payload/errors/title. `docs/OWNER-DECISIONS.md:753–775` (P08/P09) و:791–801 (P11) يتركان الاحتفاظ/الخصوصية مفتوحة؛ :439–460 (A06) يحمي الأدلة المالية؛ :803–813 (P12) سياسة الدخول؛ :827–835 (P14) النسخ والاسترجاع. لا مدة قانونية معتمدة في هذه المراجع.
- `docs/DECISIONS.md:83,94–101` يحافظ على append-only والـ settings history؛ `migrations/0060_payment_allocation_audit_reconciliation.sql:1–21` يستخدم audit إنشاء الدفعات والتخصيصات داخل مصالحة الدفتر. لذلك ليس audit كله log تشخيصيًا قابلًا للانتهاء بعد عدد أيام.
- `src/modules/core/module.ts:10–56` لا يسجل job/hook retention أو route حذف audit. `src/worker/cron.ts:71–145` يشغل hooks والطوابير، لا سياسة purge لهذه الجداول في المسارات المقروءة. لا دليل تشغيل retention على هذا الـ SHA؛ قد توجد عمليات إدارية خارج الريبو غير معلومة.

## 2. ما يبقى اليوم ومعدل النمو

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

كل مسار أدناه نسبي إلى الـ Base. «ينمو» يعني عدد صفوف جديدة ملتزم بها، لا عدد SQL writes أو حجم صفحات D1 أو رسوم. لا معدل مستخدمين/أحداث/أخطاء مقاس؛ الأعداد لكل فعل من المصدر، ولا سقف يومي عام مثبت من عدد ticks.

| الجدول/السطح | ماذا يبقى / كيف يتغير اليوم | معدل النمو من الكود | مصدر |
|---|---|---|---|
| audit_log | actor، user_id، entity/id، action، before/after JSON، request_id، at، redaction_id/at. لا حذف؛ redaction يقيد القيم ويترك الصف. | +1 لكل tx.run ملتزم؛ +1 لكل enqueueJob ملتزم؛ +1 fallback لطلب كتابة ناجح بلا audit؛ +صفوف صريحة للمحو والتنبيهات/requeue. UPDATE جماعي ليس audit لكل صف. GET العادي وinfra bookkeeping لا يضيفان بذاتهما. | `migrations/0002_core_foundation.sql:30–51`، `0003:25–27`؛ `src/worker/tx.ts:9–15,82–93,147–164,220–246`؛ `app.ts:143–154` |
| audit_redactions | تصريح مفتوح/مغلق، target/field JSON، reason، actor، rows_redacted والتواريخ؛ لا حذف، إغلاق فقط؛ audit يشير للتصريح بـ FK. | +1 تصريح و+1 audit receipt لكل صفحة ناجحة حتى 100 صف؛ حتى طلب helper صحيح بلا عمل جديد يضيف تصريحًا وصف audit. الحقول والأهداف تتكرر في التصاريح والإيصالات، فيمكن أن يكبر الحجم مع بقاء عدد صفوف الهدف ثابتًا. | `migrations/0003_audit_redaction.sql:6–27`؛ `src/worker/audit-redaction.ts:14–15,66–161` |
| events | name/payload_json، actor، at، pending/done/failed، attempts، lease، last_error، updated_at، next_attempt_at وfailure_kind. النجاح لا يحذف الصف. | +1 لكل emit ملتزم؛ الأحداث المتسلسلة من handlers تزيد صفوفًا أخرى. claim/retry/complete/requeue تعدل نفس الصف، لا +1 لكل محاولة. | `migrations/0002_core_foundation.sql:5–19`، `0063_outbox_retry.sql:2–5`؛ `src/worker/tx.ts:126–145,168–186`؛ `outbox.ts:44–117` |
| event_handlers_done | (event_id,handler,at) مع FK إلى events وUNIQUE للزوج؛ يبقى دليل التنفيذ. | +1 لكل handler ملتزم لأول مرة لكل حدث؛ صفر عند تخطي handler مكتمل، ويحتفظ requeue بالعلامات. ليس صفًا لكل retry. | `migrations/0002_core_foundation.sql:22–27`؛ `src/worker/outbox.ts:62–86`؛ `tx.ts:168–186` |
| jobs | type، payload_json، cursor، progress، attempts، lease، queued/running/done/failed، error والتواريخ/deleted_at. إنهاء العمل لا يحذف الصف. | +1 لكل enqueueJob مع +1 audit create؛ كل دفعة تغير الصف نفسه، وأعمال الدفعة تضيف audit حسب tx.run وevents حسب emit. نجاح الدفعة يصفر attempts ويزيل error؛ الفشل يحدث نفس الصف. | `migrations/0002_core_foundation.sql:54–69`؛ `src/worker/tx.ts:147–164`؛ `jobs.ts:27–112` |
| user_sessions | hash التوكن وIP hash، user_agent محدود 200 حرف، user_id/stage/mfa_at/expires_at/auth_version/timestamps؛ logout/revoke soft-delete. | +1 لكل createSession مع +1 audit create؛ جلسة دخول full مباشرة = صف واحد، دخول يحتاج MFA ثم upgrade ناجح = صف جزئي + صف full (2)، القديم يُلغى ولا يُحذف. انتهاء الزمن لا ينشئ صفًا جديدًا ولا يمحو القديم. revokeAllSessions قد يغير عدة جلسات بسطر audit واحد للاستدعاء الجماعي بالإضافة لسطور تحديث المستخدم والاستثناء. | `migrations/0005_auth_users.sql:23–38`، `0009_auth_version.sql`؛ `src/modules/core/auth.ts:17–21,95–104,201–248,278–289,324–346,411–418`؛ `TASKS.md:33` |
| login_attempts | صف لكل key_hash (username/IP)، fail_count وwindow/locked_until والتواريخ؛ نجاح يمسح العداد لا الصف. | +1 فقط للمفتاح الجديد؛ عادة فشل credentials أو TOTP المسجل يحدث مفتاحين (حتى +2 صفوف إذا جديدان) ويضيف +2 audit login_failed كل مرة تلتزم. إعادة نفس المفاتيح تزيد العدادات لا الصفوف. clearFailures يضيف +1 audit reset لكل استدعاء ملتزم حتى إذا لم يغير صفًا. طلب مرفوض قبل تسجيل الفشل لا يتبع معدل +2. | `migrations/0005_auth_users.sql:52–63`؛ `src/modules/core/auth.ts:112–150,181–196,255–294`؛ `TASKS.md:33` |
| api_tokens | name/token_hash/scopes/active/deleted_at والتواريخ؛ لا expires_at في schema أو شرط تاريخ في resolver. | لا صف لكل استعمال، ينمو بإنشاء توكنات جديدة (مصدر إصدارها/عددها الفعلي غير معلوم هنا). لا TTL أو purge معتمد؛ تعطيل/إلغاء ليس محوًا. | `migrations/0005_auth_users.sql:40–50`؛ `src/modules/core/auth.ts:72–89` |
| events.last_error / jobs.error | آخر خطأ في نفس الصف، ليس error table؛ events يجمع رسائل handlers ويقص كل جزء إلى 500 والمجموع 2000؛ jobs يقص إلى 2000. عند نجاح/requeue event يمسح الخطأ؛ نجاح job يمسحه؛ الفشل النهائي قد يحتفظ به. | 0 صف خطأ مستقل لكل فشل؛ +كتابة لنفس الصف، وقد يتغير حجم النص حتى الحد. تنبيه الفشل منفصل أدناه. البيانات النصية ليست آمنة لمجرد القص. | `src/worker/outbox.ts:66–117`؛ `jobs.ts:53–64,93–112`؛ `tx.ts:184–185` |
| tasks / audit تنبيهات الفشل | task عنوان وحالة/dedupe_key؛ تنبيهات outbox النهائية تحمل IDs داخلية لا raw error؛ لكن hook failures قد تنقل جزء رسالة خطأ إلى عنوان ومحتوى audit. | outbox: حتى تنبيه جديد واحد لكل failure_kind/يوم القاهرة (نوعان)، +1 audit create عند أول إنشاء، ثم +1 audit append/reopen عند إضافة ID جديد/إعادة فتح، لا صف task جديد لكل حدث. jobs النهائي dedupe حسب job ID؛ hook كل 5 دقائق dedupe لكل hook/ساعة UTC واليومي لكل hook/يوم القاهرة. | `migrations/0002_core_foundation.sql:75–100`؛ `src/worker/dead-event-alerts.ts:5–19`؛ `alerts.ts:22–55`؛ `outbox.ts:23–24,105–117`؛ `jobs.ts:80–109`؛ `cron.ts:71–117` |
| notification_queue | intent مهيكل، last_error_code محدود، لا body/recipient خام؛ terminal history لا DELETE. | +صف لكل intent جديد مقبول/فريد؛ lease/retry/cancel تعدل الصف. ليست error rows مستقلة. | `migrations/0027_notification_foundation.sql:43–87,98–118`؛ `src/modules/tasks/notification-delivery.ts:42–53` |
| Workers Logs (خارج D1) | request_rejected structured log: method/path بلا query، reason، request_id؛ unhandled/dispatch console.error موجودان. | سجل لكل استدعاء log على المسارات المعنية، لا صف D1 منه بذاته. حجم/مدة platform logs غير مثبتة من schema، ولا ندعي إعداد احتفاظ خارجي حالي. | `src/worker/app.ts:40–60,99` |
| settings heartbeat/health | آخر run لكل من every5m/daily في مفتاح ثابت، وhealth check marker ثابت. لا سجل تاريخ كل tick هنا. | heartbeat حتى 288 تشغيلًا مجدولًا كل 5 دقائق +1 يومي = 289 upsert/يوم طبيعي، صفان ثابتان بعد الإنشاء، 0 audit للheartbeat ذاته. authenticated health POST يضيف +1 audit لكل كتابة marker ناجحة، وربما تنبيه stale deduped لليوم. | `src/worker/cron.ts:11–17,38–68,128–145`؛ `tx.ts:9–15`؛ `src/modules/core/service.ts:17–29,47–55` |

المسارات المختصرة مثل app.ts وjobs.ts وtx.ts في الجدول تشير إلى `src/worker/`، والمigrations ذات الرقم المختصر في `migrations/`. لم يُفحص أي DB خارجي. لا TTL معلوم للصفوف النهائية للطوابير؛ backoff 5–60 دقيقة ومحاولات 5 في outbox (`src/contracts/events.ts:122` و`outbox.ts:19–24,99–134`)، و5 محاولات job (`jobs.ts:10–14,93–112` مع unknown type نهائي فورًا)، ليست مدد retention. حد 50 dispatch لكل tick و5 دفعات jobs ليس حد عدد الصفوف المنشأة، ولا يلغي dispatch بعد الطلب.

### 2.1 حساب إعادة الإخفاء بدقة

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/worker/audit-redaction.ts:182–228` ينفذ redactRelated ويكتب دائمًا سطر `families/redact_related` واحدًا لكل familyId حتى لو لا أحداث/jobs/tasks مطابقة. `src/modules/families/service.ts:732–752` يناديه لكل كارت في سلسلة الدمج. `redactAudit:101–161` يصدر تصريحًا وreceipt لكل صفحة ملتزمة؛ حتى لو كل الصفوف مغطاة مسبقًا، commitPage([]) يحافظ على إيصال الطلب. لا حذف audit؛ تحديث الصفوف القديمة لا يضيف صفًا لكل واحد.

للطلب الكامل `POST /families/:id/anonymize` الناجح، حتى لو مكرر:

- K = عدد كروت الأسرة المعنية (الأصل + المدموجة). +K سطور redact_related، قبل batch الإخفاء.
- +8 سطور audit في batch الأسرة: 6 استدعاءات tx.run للجداول families, family_contacts, children, qualification_answers, family_objections, ads_attribution (`families/service.ts:760–786`) +2 لجدولي import_family_rows/import_child_rows من eraseImportRows (`families/import-privacy.ts:11–16`). +1 event family.anonymized من :787، بدون audit منفصل للـ emit.
- P = عدد صفحات redactAudit الملتزمة للطلب المباشر، P ≥ 1؛ كل صفحة حتى 100 صف من الأهداف غير المغطاة. +P audit receipts و+P permits. في snapshot ثابت دون race، P = max(1, ceil(U/100)) حيث U عدد الصفوف غير المغطاة وقت الفحص النهائي، ويشمل ما أضيف في الطلب؛ ليس بالضرورة صفرًا عند إعادة الإخفاء. late rows/اختلاف تغطية الحقول قد يستدعيان صفحات إضافية.
- المجموع المباشر المشروط باكتمال الطلب = K + 8 + P سطور audit، وP تصاريح وحدث واحد. مثال وهمي K=1, P=1 ⇒ +10 audit لا +1 للـ route كله. «سطر واحد لكل repeat» صحيح للـ receipt الواحد داخل helper أو redactRelated لكارت واحد، لا إجمالي الـ endpoint.
- handlers لاحقة قد تضيف audit/permits وأحداثًا إضافية؛ عددها حسب rows والعمل الفعلي وليس ثابتًا هنا. الفشل بعد بعض batches لا يمحوها، وإعادة المحاولة قد تزيد receipts. `test/families-anonymize-retry.test.ts:23–56` يثبت هدف استكمال المحو بعد فشل مرحلة audit؛ لم أشغل الاختبار.

### 2.2 قياس الحجم قبل اختيار مدة

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

مقترح قياس بدون بيانات شخصية أو نقل سجلات: عدد الصفوف الإجمالي واليومي حسب table/status/action، عمر أقدم pending/failed، عدد التصاريح وصفحات المحو، عدد الصفوف المنتهية/المُلغاة للجلسات، distinct counter rows، وأحجام JSON/errors الإجمالية من أطوال الحقول وليس المحتوى. استخدم حدود التاريخ المؤشرة (audit.at/events.at/session.expires_at/jobs.status,created_at) وقياس bytes/rows_read/rows_written/CPU من البيئة المعزولة. لا full dump أو مسح دوري شامل على production. لا تُطبع keys أو IDs أو نصوص خطأ أو حسابات. راجع تكاليف الفهارس ومسح الصفحات بعد القياس، ولا تساوي عدد الصفوف بحجم التخزين.

مثال تخطيطي وهمي مستقل عن بيانات الأكاديمية: 100 استدعاء كتابة أعمال ملتزم يوميًا، و40 emit (يشمل المتسلسل)، و10 enqueueJob، و20 handler completion، و8 جلسات جديدة، و5 إخفاقات دخول مسجلة ⇒ 100 + 10 + 8 + 10 = 128 audit على الأقل إذا كانت الفئات منفصلة (100 تستثني audits jobs/session/failure)؛ قبل resets/logins/alerts/redactions/handlers الأخرى، 3840 على 30 يومًا. +1200 events و600 marks و300 jobs و240 session rows على 30 يومًا دون cleanup. login_attempts قد يزيد 0–10 صفوف/يوم لهذه الإخفاقات بحسب المفاتيح الجديدة؛ 10 audit failure rows/day ضمن الحساب. ليس توقعًا للحمل، ولا حصة Cloudflare مؤكدة. لا نسب أو تكلفة شهرية فعلية دون measurements.

## 3. خيارات retention

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

| الخيار | الفائدة | العيب / الشروط |
|---|---|---|
| A — إبقاء كل الصفوف كما اليوم | لا تغيير في append-only أو idempotency أو أدلة المال؛ بسيط للـ pilot. | نمو غير محدود عمليًا للسجلات، full scans في المحو، metadata حساسة وraw errors بلا مدة؛ ليس سياسة إنتاج معتمدة. |
| B — احتفاظ طبقي + تنظيف انتقائي | يحافظ على audit/permits والحقائق المالية وأدلة تنفيذ الحدث، يقلل النص الخام وصفوف الجلسات والعدادات التي لا تحتاج البقاء. | يحتاج حصر dependencies ومراجعة قانونية/أمنية، مدد معتمدة وjob محدود؛ لا نعد بحذف كل السجل أو تحرير bytes بمجرد تنظيفه. |
| C — أرشفة ثم إزالة تاريخية/تقليص audit | قد يحد من النمو المحلي على المدى الطويل. | يتعارض حاليًا مع منع DELETE (0002:50–51، 0003:18–23) ومع FK والأدلة التي تستخدمها 0060؛ أي تغيير يتطلب موافقة صريحة من المالك ومحاسب/مختص خصوصية وتصميم migration منفصل يثبت التكافؤ والمصالحة وإمكانية الاسترجاع. لا أرشفة إلى خدمة مدفوعة، ولا تعطيل triggers أو نقل النص الخام تلقائيًا. Time Travel ليس archive طويل المدى. |

## 4. توصية واحدة — B، تدريجيًا قبل الإنتاج

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

احتفاظ طبقي، مع بقاء الـ append-only الحالي. يبدأ بقياس وهمي على staging، ثم تنفيذ منفصل بعد القرارات. لا أغير سياسة `CLAUDE.md:444–445` أو `TASKS.md:22,33`؛ السبب أن المحو الشخصي المقيد يحمي الأدلة المالية وidempotency، بينما الجداول التشغيلية لها دورة حياة مختلفة. القيم التالية **مقترحات قابلة للتعديل للنقاش والاختبار فقط، غير معتمدة من المالك، ولا مدة قانونية أو قيمة مطبقة**.

| الفئة | قاعدة مقترحة |
|---|---|
| audit_log + audit_redactions | الاحتفاظ دون purge في الـ pilot؛ الاستمرار في redactAudit المحدد النطاق عند طلب المحو المصرح به. لا إسقاط الصفوف/إعادة كتابة before/after المالية/فك FK أو حذف إيصالات تغطية الحقول. حدد مدة قانونية لاحقًا؛ أي تغيير append-only يحتاج مسار A06/P09 مستقل. |
| errors | منع كتابة raw exception text الجديد إلى events/jobs/task titles/console على مسار معتمد منفصل، واستعمال safe fixed codes مع أقل metadata لازمة. اقتراح 7 أيام كحد تشخيصي للـ legacy operational error text بعد قبول الأثر؛ إزالة النص فقط من صفوف غير قيد التنفيذ/تحقيق بعد حفظ code آمن، لا حذف الحدث أو محو audit القائم خارج redaction المصرح. لا نسخ خام إلى archive أو AI. |
| events + event_handlers_done | إبقاء الزوج وpayload اللازم وmarkers في pilot؛ pending/retryable/failed النهائي أو leased لا purge تلقائيًا؛ الفشل النهائي يحتاج disposition واعتماد. اقتراح مراجعة done بعد 90 يومًا من terminal completion لتقييم eligibility (ليس حذفًا). أي تقليص/أرشفة لاحقة يتطلب إثبات عدم حاجة handlers أو replay أو تقارير وتاريخ/مرجع/marks، وحفظ idempotency؛ لا حذف markers منفردة أو FK orphan أو إعادة تنفيذ أثر. |
| jobs | queued/running/leased وfailed غير المحسوم محفوظ؛ اقتراح تقييم done بعد 90 يومًا من آخر تحديث terminal، بعد التأكد من import rows/outcomes وFKs وأي آثار/مصالحة. مراجع import staging إلى jobs في `0019_imports.sql:2–26,39–47` و`0020_subscription_imports.sql:2–14` تمنع افتراض أن delete آمن. لا حذف jobs بالسن وحده أو إعادة إنشاء job. |
| user_sessions | اقتراح 30 يومًا بعد expiry أو revocation الفعلي للجلسة غير الصالحة (حد محافظ: كلا التاريخين الموجودين أقدم من cutoff)، مع استثناء hold والتحقق من عدم اعتماد سجل آخر عليها. الحفاظ على audit create/revoke، عدم تمديد TTL الحالي أو المساس بجلسة حية. |
| login_attempts | اقتراح 30 يومًا من آخر تحديث بعد انتهاء أي lock/window وبلا hold؛ لا تنظيف أثناء قفل/نافذة أو حذف counter حديث/متسابق. عدم تغيير سياسة 5/15/15؛ audit الأمني يبقى. |
| api_tokens / notification_queue / tasks | لا حذف آلي ضمن العمل الأول. حسم token expiry/rotation مستقلًا، وحفظ notification terminal/dedupe ومسارات تنبيه الفشل حتى قرار احتفاظ صريح. |
| logs الخارجية والنسخ | التحقق من إعدادات Workers Logs ومنع المحتوى الخام عند المصدر؛ المدة الخارجية غير معلومة. Time Travel نافذة 30 يومًا بحسب `docs/BACKUP.md:3–11`، لا يعتبر محو live إتلافًا للنسخ السابقة. بعد restore يعاد تطبيق المحو/القيود قبل إتاحة البيانات. Google Drive export مؤجل (:46–52) ولا خدمة جديدة. |

مقترح التنفيذ بعد إذن منفصل: reuse الـ daily hook أو job runner الموجودين حسب `TASKS.md:33`؛ لا Cron ثالث. مرحلتان: dry-run يعرض counts/age فقط، ثم batches صغيرة ذات سقف معلن وcursor ثابت وحد CPU/D1، مع إعادة فحص الحالة/lease/updated_at والـ hold لحظة commit. لا تنظيف مبدئيًا لـ audit/permits أو event/handler/jobs history؛ الأولوية لقيم الخطأ الآمنة والجلسات والعدادات المؤهلة. لا حذف في GET، لا route عام أو SQL يدوي، لا توسيع RBAC. سجل لكل batch ناجح audit ملخص غير شخصي (count، policy version، table/class، cutoff، run ID داخلي، actor) بدل صف لكل عنصر؛ عدم إضافة audit عند dry-run/no-op periodic bookkeeping إلا إذا فرضت سياسة المراجعة إيصالًا. هذه قاعدة جديدة محتملة تتطلب مراجعة عقد Tx قبل التنفيذ، ولا تعدل middleware الحالي. إذا فشل شرط أو مصالحة أو يوجد اعتماد مجهول توقف ولا تعتبر الصفوف مؤهلة.

## 5. ما يحتاج أحمد قبل التحويل إلى مهمة تنفيذ

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

| القرار | المطلوب |
|---|---|
| أولوية العمل | الموافقة على B كتوجه للـ pilot، وبدء القياس دون حذف. |
| المدد | قبول/تعديل 7/30/90 يومًا المقترحة كقيم اختبار، اختيار مدد الإنتاج مع المختصين؛ لا مدة افتراضية للـ audit المالي أو ادعاء اعتماد قانوني. |
| معنى سجل أمني/مالي واجب الاحتفاظ | مراجعة المالك والمحاسب/المختص لقواعد A06/P08/P09/P11/P12، legal hold ومرجع قرارات المحو، ومين يصرح بعملية cleanup/restore. |
| الطوابير والفشل النهائي | حسم متى يعتبر failed محلولًا، ومتى يغلق حق requeue، وماذا يبقى لإثبات idempotency والمصالحة. لا purge لمجرد اختفاء alert. |
| الجلسات والتوكنات والعدادات | اعتماد الفصل بين TTL/idle timeout/lockout وبين retention؛ لا تخفيف الحماية بتقليل الاحتفاظ، ومراجعة metadata الضرورية للتحقيق. |
| النسخ والسعة | إذن staging معزول وقياس free tier واسترجاع وهمي وتحديد مسار إعادة تطبيق المحو؛ قرار أي export لاحق منفصل. |

القرارات دي مفتوحة. أحمد يمكنه اختيار الاتجاه الفني، لكن لا يكفي لتفويض حذف سجلات قانونية أو تفعيل سياسة إنتاج. لا تعديل قرارات سابقة أو ملفات سجل القرارات في هذه المهمة.

## 6. معايير القبول المكتوبة — not run

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

| سيناريو اختبار وهمي مستقبلي | المتوقع |
|---|---|
| audit الحالي | `test/audit.test.ts:13–45,60–80` يبقى كما هو: +1 لكل Tx write، fallback، GET لا كتابة، UPDATE/DELETE العاديان مرفوضان. |
| redaction | `test/audit-redaction.test.ts:38–92` و`test/audit-redaction-strict.test.ts`؛ 0/1/100/101 صف غير مغطى، إعادة نفس الحقول، retry بعد خطأ، صف متأخر؛ إيصال وتصريح لكل صفحة، حتى empty؛ لا محو سطر أو قيمة مالية، لا فقد دليل 0060. |
| repeat anonymize | reuse `test/families-anonymize-retry.test.ts`؛ قياس delta منفصل للـ route المباشر وللـ handlers، K+8+P في الحالة الموصوفة، لا فرض +1 للطلب كله. حماية السجل المالي وبيانات المحو. |
| outbox/jobs | reuse `test/outbox-backoff.test.ts:17–102` و`test/jobs-cron.test.ts:54–94`؛ retry/requeue لا يفقد marks أو يكرر أثرًا، pending/leased/failed غير المحسوم مستثنى، terminal مرتبط بـ import مستثنى. |
| sessions/counters | reuse `test/auth-atomic-counter.test.ts` و`test/auth-version.test.ts`؛ cutoff قبل/عند/بعد، جلسة حية أو قفل فعال أو تحديث متسابق لا ينظف، المنتهية المؤهلة فقط بعد مدة معتمدة. لا تغيير سلوك MFA أو auth_version. |
| cleanup + retention | dry-run لا حذف؛ missing approval/hold/unknown dependencies ⇒ skip؛ دفعة تكرر بلا مضاعفة، فشل ذري أو استئناف آمن، count audit بدون نص خام؛ قياس CPU والقراءات والكتابات على staging. |
| logs/restore | codes لا raw PII، لا كشف payloads أو IDs في تقرير القياس؛ restore على بيانات وهمية يعيد تطبيق المحو قبل الوصول، مع تحقق المصالحة والأدلة. |

المهمة وثائق فقط؛ الاختبارات أعلاه مواصفة قبول مكتوبة لا executable tests. Tests/typecheck/D1/restore: not run. الافتراضات: المعدلات مبنية على عمليات ناجحة في المصدر؛ لا إحصاء فعلي أو إثبات حجم التخزين أو إعداد platform logs؛ 7/30/90 أيام خيارات مقترحة وليست قرارات. لا ملفات كود أو اختبارات موجودة عُدلت ولا migration أو purge أو deploy منفذ.
