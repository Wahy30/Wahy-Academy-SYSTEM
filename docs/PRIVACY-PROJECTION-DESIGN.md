# Privacy projection design — الأسر والاشتراكات والتجارب والحصص

**Delegation attribution — unverified:** the retained wording `delegated by Ahmed, the user` is an unverified attribution, not evidence of a historical delegation, legal ownership, authorization or owner approval. Review evidence is separate and scoped to the actual run/review and SHA, or explicitly unknown SHA.

**تنبيه بشأن التفويض — غير متحقق منه:** عبارة «بتفويض من أحمد، المستخدم» محفوظة كتسمية منسوبة غير متحقق منها، وليست دليلًا على تفويض تاريخي أو ملكية قانونية أو إذن أو موافقة من المالك. أحمد (المستخدم، ليس مالكا قانونيا). أدلة المراجعة منفصلة ومحددة بنطاقها وSHA الفعلي أو المجهول صراحة.

**اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم)، غير مؤكد من المالك — التفويض غير محقق**

**proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner.** Reviewed by ChatGPT only, not an independent human review. لا تغيير للكود أو الـ permissions أو الـ scopes أو البيانات، ولا موافقة على استعمال بيانات حقيقية. الهدف تثبيت عقد HTTP الحالي أولًا، ثم اقتراح allowlists موحدة لا تُنفّذ إلا بعد اعتماد السياسة ومراجعة Claude Code.

**مصدر الوثيقة:** نُقلت من `pilot/docs-privacy-3` عند `d51dec224a30a60fb56e50e77887e50fb992f2bc` لأنها غير موجودة على قاعدة dashboard-all-1؛ نقلنا ملفي التصميم وprobe list فقط مع تصحيح حالة الأدلة والروابط، لا checklist أو اختبارات. الوسم لا يعني مراجعة reviewer agent run لهذا الـcommit أو قرار مالك.

**Source baseline:** pilot/reports-25 @ b84e1517e9d1e930a94c9fdec4c60478b8b888a9. المراجعة السابقة على pilot/claude-finance-routes-1 @ bd54335982ae4bb1b41cb7652c17d89f413e1bd1؛ تحققت من المصادر المتعلقة بهذا التصميم على الـ base المطلوب، ولا نفترض تطابق بقية الفرعين. CLAUDE.md §11 يحكم أولوية أقل صلاحية، row scope في SQL، وإزالة التليفونات والحقول المالية من HTTP. TASKS.md مهمة 3 تسجل خطر النص الحر في notes/next_step ومهمة 7 تسجل L-05. لا تُعتبر وثيقة التصميم قرارًا في OWNER-DECISIONS.md.

## 1. العقد الحالي المؤكد من المصدر

M=marketing، S=sales، C=coordinator، T=teacher. all/own هنا نطاق الصفوف، وليس إذنًا لكل حقل. 403 = غياب grant/رفض service؛ detail خارج own =404؛ قائمة خارج own = لا صفوف خارج النطاق. الأدلة ثابتة على الـ base أعلاه؛ مسارات الملفات أدناه نسبية إلى src/modules إلا لو ذُكر غير ذلك.

| GET route | M | S | C | T | الحقول الحالية / الدليل |
|---|---|---|---|---|---|
| /families | all، بلا primary_phone | own + primary_phone | all + primary_phone | 403 | F_LIST أدناه؛ families/service.ts:100–131 |
| /families/:id | all، F_DETAIL بدون phone_e164 | own، F_DETAIL مع الهاتف | all، F_DETAIL مع الهاتف | 403 | families/service.ts:57–97؛ families/queries.ts:52–76 |
| /families/lost | all | own | all | 403 | F_LOST؛ families/queries.ts:200–215 |
| /families/lookup | 403 | own visibility | all | 403 | phone_e164 (echo), exists, family_id؛ خارج own قد يظهر exists=true مع family_id=null؛ families/service.ts:135–149. قرار ضرورة existence disclosure مؤجل |
| /pipeline/board | all | own | all | 403 | F_BOARD؛ pipeline/service.ts:45–99 |
| /pipeline/families/:id/history | all | own | all | 403 | F_HISTORY بما فيه note؛ pipeline/service.ts:103–120 |
| /subscriptions | 403 | all: S_BASE | all: S_BASE + S_NOTES | own: S_BASE | subscriptions/service.ts:75–136,187–202 |
| /subscriptions/:id | 403 | all: S_BASE | all: S_BASE + S_NOTES | own: S_BASE | subscriptions/service.ts:154–158,181–184 |
| /subscriptions/packages | 403 | P_BASE بلا prices | P_BASE بلا prices | P_BASE بلا prices | subscriptions/service.ts:170–178؛ static route قبل /:id |
| /subscriptions/hours | aggregate all | 403 | aggregate all | 403 | إجماليات الساعات/الطلاب وأسباب الإيقاف؛ billable_hours=null حاليًا؛ subscriptions/service.ts:226–229؛ subscriptions/queries.ts:399–422 |
| /subscriptions/capacity | 403 | all | all | own | teacher_id + capacityView؛ subscriptions/service.ts:234–240؛ لا عقد سعر أو بيانات أسرة |
| /trials | all: T_BASE | all: T_BASE | all: T_BASE | own: T_BASE | trials/service.ts:106–139,161–184 |
| /trials/:id | all: T_BASE | all: T_BASE | all: T_BASE | own: T_BASE | trials/service.ts:143–158 |
| /trials/slots | all | all | all | own | teacher_id,bookable,client_tz,slots، duration_min عند bookable؛ slots={starts_at,ends_at,cairo,client}؛ trials/service.ts:218–258؛ family_id parameter يحتاج families.read ونطاقه (teacher ممنوع، sales own فقط)، مستقل عن trials.read |
| /lessons | 403 | all: L_BASE + note | all: L_BASE + note | own: L_BASE + note | subscriptions/service.ts:139–151,206–223 |
| /lesson-conflicts | 403 | all: LC_BASE + note | all: LC_BASE + note | own: LC_BASE + note | subscriptions/service.ts:559–575 |

Route keys: families.read (list/detail/lost/pipeline)، families.phones.read (lookup)، subscriptions.read (list/detail/packages/capacity/lessons/conflicts)، subscriptions.aggregate (hours)، trials.read (كل GET للتجارب). دليل التسجيل families/module.ts:14–19,33؛ pipeline/module.ts:12–13؛ subscriptions/module.ts:19–38؛ trials/module.ts:14–17. مصفوفة الأدوار src/contracts/permissions.ts:96–173؛ src/worker/rbac.ts:7–16. نطاق sales للأسرة own لكن trials/subscriptions/lessons all؛ لا نغيّره هنا، ولا نستنتج families.read من حق قراءة trial/subscription.

### 1.1 مجموعات الحقول الحالية (مرجع للـ characterization)

- F_LIST = id,parent_name,source_key,stage_key,priority,next_step,next_step_at,assignee_id,out_of_market,contact_opt_out,timezone,updated_at؛ primary_phone اختياري حسب grant؛ envelope families,next_cursor.
- F_DETAIL = family: SELECT * ثم spread في familyView وتحويل out_of_market/contact_opt_out إلى boolean. يشمل id,parent_name,email,country,state_city,timezone,timezone_source,language,source_key,stage_key,stage_cached_at,priority,priority_suggested,priority_suggested_reason,priority_suggested_at,next_step,next_step_at,assignee_id,lost_reason_key,disqualify_reason_key,out_of_market,contact_opt_out,contact_opt_out_at,notes,merged_into_id,anonymized_at,created_at,created_by,updated_at,deleted_at (FamilyRow، families/queries.ts:6–37). إضافة عمود DB مستقبلًا قد توسع الرد بسبب spread؛ interface لا يفلتر runtime.
- F_DETAIL.contacts = id,relation,is_primary,has_whatsapp,updated_at + phone_e164 إن مسموح. children: SELECT * (id,family_id,name,birth_year,age_at,age_recorded_at,level_key,goal_key,teacher_gender_pref,notes,created_at,created_by,updated_at,deleted_at). qualification_answers: id,question_key,answer,answered_at,updated_at؛ objections: id,objection_key,note,at.
- F_DETAIL.referrals وattribution: SELECT *، وليس DTO محدود. referrals يشمل referrer_family_id,referred_family_id,reward_status,reward_value,reward_currency,approved_by,approved_at وmetadata؛ attribution يشمل family_id,preapproved_id,ctwa_clid,campaign_id/name,adset_id/name,ad_id/name,platform,placement,ad_account,clicked_at,touch وmetadata. دليل migrations/0007_families.sql:71–117,135–178 + families/service.ts:79–97. **مؤكد من المصدر:** حقول reward_value/reward_currency موجودة في الرد حتى للأدوار بلا billing.read (لو الصف موجود)، ومعرف الطرف الآخر في referral قد يكون خارج نطاق sales؛ لا يوجد في هذا الموضع تصفية مستقلة له. لا ندّعي وجود قيم حقيقية أو استجابة production مختبرة.
- F_LOST = id,parent_name,source_key,stage_key,next_step,next_step_at,assignee_id,lost_reason؛ envelope families.
- F_BOARD = id,parent_name,priority,stage_key,cache_pending,next_step,next_step_at,assignee_id,out_of_market,contact_opt_out,stage_since,expected_last_history_id؛ columns={stage_key,label,count,cards,next_cursor}.
- F_HISTORY = family_id,current={stage_key,last_history_id,since,lost_reason_key,disqualify_reason_key},history[]={id,from_stage_key,to_stage_key,reason_key,at,by_user_id,actor,note,merged_from_family_id}؛ pipeline/queries.ts:36–53,79–87.
- LOCAL = tz,date,weekday,start,end,end_date (subscriptions/service.ts:78–82؛ trials/service.ts:98–102).
- S_BASE = id,child_id,family_id,teacher_id,package,source,status,start_date,end_date,paused_at,pause_return_date,pause_reservation_state,pause_hold_until,pause_warning_on,pause_released_on,stop_reason_key,replaces_subscription_id,schedule_tz,lessons_generated_until,schedules,created_at,updated_at؛ package={id,key,lesson_minutes,lessons_per_week}|null؛ schedules[]={id,weekday,start_local,tz,next:{starts_at,local:LOCAL,cairo:LOCAL}}. S_NOTES=stop_note,pause_note. S_MONEY=price_list_id,agreed_amount,currency (billing.read فقط، لا واحد من الأدوار الأربعة لديه).
- P_BASE=id,key,lesson_minutes,lessons_per_week,active؛ P_MONEY=prices[]:{id,currency,amount,effective_from} (billing.read فقط).
- T_BASE=id,child_id,family_id,teacher_id,status,starts_at,ends_at,duration_min,cairo:LOCAL,client:LOCAL|null,rescheduled_from_id,waiting_group_link,group_stage,group_link_deadline_at,group_link_sent_at,group_joined_at,report,offer_sent_at,created_at,updated_at؛ report={level_key,plan,lessons_per_week,submitted_at}|null. plan نص تقرير، وليس حقلًا ماليًا أو رقم هاتف منظمًا.
- L_BASE=id,subscription_id,family_id,teacher_id,schedule_id,local_date,starts_at,ends_at,duration_min,cairo:LOCAL,client:LOCAL|null,status,changed_by_party,rescheduled_to_id,makeup_of_id,updated_at.
- LC_BASE=id,subscription_id,family_id,schedule_id,local_date,teacher_id,starts_at,duration_min,reason_key,status,opened_at,resolution_key,resolved_lesson_id,resolved_at,updated_at,cairo:LOCAL.

**المؤكد مقابل الفرضية:** notes/children.notes/objections.note/qualification_answers.answer/next_step/history.note/lesson.note/conflict.note/report.plan لا تمر على حارس التليفون في الـ projections الحالية. كونها قد تحتوي PII أو مبالغ أو أرقامًا مكتوبة داخل نص احتمال منطقي مدعوم بقبول نص حر (families/service.ts:388–438)، وليس رصدًا لقيم مستخدمين. لا يكفي منع مفتاح phone_e164 لإثبات خلو الرد من أرقام/PII. ولا يصح وصف كل المال بأنه محجوب لأن الإحالات استثناء واضح من المصدر. R24/R25 اختبارات محدودة النطاق وليست شهادة خصوصية شاملة.

### 1.2 ملحق reviewer agent run — synthetic HTTP observations (owner unconfirmed)

نتائج reviewer agent run، scratch، منقولة عبر حساب 010؛ مرجع المصدر 6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e ببيانات وهمية فقط؛ لا إعادة تشغيل من ChatGPT، ولا تقرير خام أو قائمة requests كاملة متاحة لنا. تحققت من المصادر ذات الصلة على الـ SHA ده لتوضيح الأسماء والنطاقات. جميع الملاحظات والقرارات الفنية غير مؤكدة من صاحب القرار؛ السلوك لم يتغير. لا ننقل نتيجة الاختبار إلى SHA آخر ولا نعتبرها موافقة خصوصية أو اعتماد إنتاج.

| البند | النتيجة المبلّغ عنها من reviewer agent run / تأكيد المصدر | قرار مطلوب |
|---|---|---|
| 011-P01 | Marketing: GET /families/:id يعيد email وnotes دون phone_e164؛ يتفق مع §1.1 وfamilies/service.ts:57–97. | اعتماد أقل حقول للأسرة والأطفال والإسناد |
| 011-P02 | C: GET /subscriptions و/:id يعيدان stop_note وpause_note؛ canSeeNotes يتحقق من subscriptions.write=all، وليس billing.read (subscriptions/service.ts:85–86,122). | هل يحتاج C النصين؟ لا تغيير للوضع الحالي |
| 011-P03 | S/C/T: GET /lessons و/lesson-conflicts يعيدان note؛ T في own فقط، S/C all (subscriptions/service.ts:139–151,206–223,559–575). | اعتماد ضرورة النص لكل دور على حدة؛ لا يترتب على منع stop_note منع lesson.note |
| 011-P04 | M وT (own) يحصلان على 200 في GET /trials وفي التقرير المقدم يظهر report.plan؛ S/C أيضًا all من المصدر. detail يستخدم نفس trialView (trials/service.ts:106–139,155–184). | هل يرى M نص الخطة أو تفاصيل الطفل؟ وهل يحتاج T خطة التقرير كاملة لتشغيل عمله؟ |
| 011-P05 | M: GET /families/lost يعيد lost_reason ونص الخطوة القادمة؛ reviewer agent run وصفه بنص الرسالة المعتمد. المصدر يحدد الحقل next_step وليس message_text ولا يربط القالب في الرد (families/queries.ts:200–215؛ families/api.ts:20–23). نص القالب message_text يظهر في GET /preapproved-messages المنفصل (families/service.ts:502–505). لا نؤكد أن next_step مصدره قالب معتمد أو أنه خالٍ من PII. | ضرورة الاسم وlost_reason وnext_step ونصوص القوالب للتسويق |
| 011-P06 | S/C: GET /teachers مرئي (all)، وT own وM 403 وفق المصدر. teacherView يعيد id,user_id,name,gender,subjects,languages,max_weekly_minutes,active,updated_at (teachers/service.ts:49–75؛ teachers/queries.ts:43–51؛ contracts/permissions.ts:104–167). | تحديد ضرورة user_id والاسم وباقي حقول ملف المدرس؛ لا توسيع النطاق |

**Finance review boundary:** reviewer agent run المبلّغ عنه أفاد أن الـ GETs المالية التي فحصها ترجع 403 للأدوار M/S/C/T. قائمة المسارات التي شملها الفحص غير مرفقة، لذلك لا نعمّم على كل GET مالي. المصدر على 6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e يؤكد حراس الإدارة (billing/finance-auth.ts:16–51 وfinance-api.ts:11–44) مع استثناءات مشروعة في التنفيذ الحالي: S يقرأ /billing/payment-requests/mine ضمن الطلبات التي أنشأها (requests.ts:119–138)، T المرتبط النشط غير المعلق يقرأ /billing/payroll/mine ضمن نفسه (finance-auth.ts:58–68؛ finance-api.ts:31)، T لديه payroll.read=own لمسار /teachers/:id/rates ضمن نطاقه، وM/S لديهما adSpend.read لمسار /meta/spend. لا استنتاج أن كل مالية محجوبة ولا تغيير grant؛ يجب تثبيت حالات النجاح والنطاق أيضًا في الاختبارات. الملاحظة السابقة حول reward_value/reward_currency داخل family detail باقية.

### 1.3 Query-parameter field-level review (011-P07; partially observed, remaining open)

reviewer agent run الأول المبلّغ عنه لم يفحص كل صيغة query على مستوى الحقول. ملحق §1.4 يسجل نتائج التشغيل اللاحقة المبلّغ عنها؛ باقي الـ variants لا تزال OPEN. ما سبق من قراءة source/scope ليس نتيجة HTTP verified. نحتاج exact execution SHA ونتائج كل role × route × query class ثم اعتماد السياسة.

| GET route | Query classes / expected current access to verify |
|---|---|
| /reports/funnel | from,to؛ M all؛ S team grant لكن service يطلب all؛ C/T denied |
| /reports/hours | month؛ نفس roles |
| /reports/stop-reasons | month؛ نفس roles |
| /meta/spend | from,to,account,limit,cursor؛ M/S all، C/T denied؛ الحقول المالية الإعلانية مقصودة في access الحالي |
| /subscriptions/hours | month؛ M/C aggregate all، S/T denied |
| /subscriptions/capacity | teacher_id؛ S/C all، T own، M denied |
| /teachers/:id/availability | from,days,client_tz أو family_id؛ S/C all، T own، M denied؛ family_id يتطلب families.read مستقلًا |
| /trials/slots | teacher_id,from,days,duration_min,client_tz أو family_id؛ M/S/C all، T own؛ family_id guard مستقل |
| /teachers | active filter؛ S/C all، T own، M denied |
| /teachers/:id و/teachers/me | detail/profile and embedded availability؛ S/C all، T own، M denied؛ me يعتمد على الحساب المرتبط، غير المرتبط 404 |
| /billing/payment-requests/mine و/billing/payroll/mine | filters/pagination حسب العقد؛ اختبار الاستثناءات أعلاه، لا تعميم 403 |

مسارات reports/module.ts:8–10؛ meta/module.ts:7؛ subscriptions/module.ts:20–26؛ teachers/module.ts:15–24؛ trials/module.ts:14–17؛ billing/module.ts:16,36 على SHA المراجعة. أضف filters/family_id/pagination الموجودة في مصفوفة §4 كذلك إلى مراجعة الاستجابات، لا تفترض أن كل query route قد تم فحصه. راجع الإحصائيات الصغيرة وإمكانية الربط بين النتائج دون اعتماد threshold أو تغيير calculation هنا.

### 1.4 ملحق نتائج تشغيل query probes — reviewer agent run

النتائج أدناه من reviewer agent run، scratch، منقولة عبر حساب 010 ببيانات وهمية؛ exact execution SHA والتقرير الخام غير مرفقين. مرجع المصدر السابق 6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e، وليس إثباتًا أن التشغيل الجديد عليه. لا تغيير في السلوك. جميع الخيارات التالية **unconfirmed by owner, owner decision needed**؛ لا تعتبر اعتماد خصوصية. التفاصيل ومعرفات الاختبارات في [PRIVACY-QUERY-ROUTES-PROBE-LIST.md](PRIVACY-QUERY-ROUTES-PROBE-LIST.md) §6.1.

| Route ID | نتيجة التشغيل المبلّغ عنها | خيار صاحب القرار |
|---|---|---|
| Q11 GET /families/lookup | S لرقم موجود خارج نطاق أسرته: exists=true,family_id=null؛ C يرى family_id بحسب المصدر/التقرير السابق (لم يُعد اختباره في reviewer agent run). وجود الرقم قابل للاستدلال رغم حجب ID. | تضييق وجود الرقم لنطاق own للمبيعات (مقترح) أو قبول disclosure للغرض التشغيلي، وتحديد ضرورة وصول C. |
| Q10 GET /families وQ12 GET /pipeline/board | M يرى parent_name وnext_step النصي؛ Q10 phone filter=403 لـM. | إخفاء الاسم والنص أو DTO تشغيلي أضيق أو قبول مبرر. |
| Q14 GET /subscriptions | C يرى stop_note,pause_note. | إخفاء أو تضييق/قبول النصين للدور. |
| Q15 GET /lessons | reviewer agent run المبلّغ عنه (scratch، منقولة عبر حساب 010؛ رقم Part وSHA التنفيذ غير متاحين): sales يرى حصص أسر موظفي sales آخرين مع note؛ coordinator وadmin يرون الكل؛ teacher حصصه فقط؛ marketing 403. | قرار نطاق الصفوف للمبيعات منفصل عن قرار إظهار note؛ لا تغيير غير معتمد. |
| Q16 GET /lesson-conflicts | تشغيل مبلّغ عنه: marketing 403، sales/coordinator/teacher/admin 200. رؤية صفوف موظفي sales الآخرين للمبيعات قراءة كود فقط، لم تُشغَّل؛ 200 لا يثبت نطاق الصفوف أو note. | استكمال تحقق النطاق والحقول قبل اعتماد الحجب أو القبول. |
| Q17 GET /trials | report.plan ظاهر لـM/S/C/T own بعد submitted_at. | إخفاء الخطة للتسويق أو قبول مبرر؛ تضييق النص للأدوار التشغيلية بحسب الضرورة. |
| Q04 GET /meta/spend | reviewer agent run (scratch، منقولة عبر حساب 010؛ رقم Part وSHA التنفيذ غير متاحين): sales/marketing/admin 200؛ spend_charged وegp_per_usd في صف EGP، والحقلان null في صف USD؛ coordinator/teacher 403. | DD-O7 مفتوح: نطاق الحقول الحالية مستقل عن /fx-rate وشريحة اللوحة owner/admin فقط؛ لا دمج عملات أو تعديل grant. |
| Q08 GET /trials/slots وQ07 GET /teachers/:id/availability | duration_min مطلوب في Q08 (400 عند غيابه)، slot نافذة حرة كاملة؛ duplicate client_tz=200؛ max days 14/31. reviewer agent run وصف timezone parameter كمطلوب، لكن trials/service.ts:218–229 يسمح بعدم إرسالهما معًا (null)؛ أعد اختبار teacher_id+from+duration_min بلا timezone على exact execution SHA. إرسال الاثنين معًا ممنوع. | قبول العقد الحالي أو اعتماد تحقق أشد لاحقًا؛ لا تعميم 400 للمفاتيح المكررة خارج validators المثبتة. |
| Q18–Q22 /billing/invoices، /billing/payments، /billing/payment-requests، /billing/payment-requests/mine، /imports/:importId/report؛ FQ01–FQ04 /billing/payroll، /billing/payroll/mine، /billing/correction-invoices، /billing/correction-invoices/:id/preview | تاريخيًا لم تُبذر بيانات مناسبة وكان FQ04 محجوبًا بالـ setup. استُبدلت هذه الحالة للطلبات التي شملها تشغيل scratch اللاحق المبلّغ عنه أدناه؛ لا تعميم على كل variants. | البوابات والـ variants المتبقية والقرار النهائي مفتوحة. |

**متابعة reviewer agent run المبلّغ عنها (scratch، منقولة عبر حساب 010؛ رقم Part وSHA التنفيذ غير متاحين):** استُخدمت البذرة `test/support/privacy-query-seed.ts` من `75a3723e1b48280e8f65225f16a891880a53e1ae` على checkout المالية `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e` ونجحت بحسب التشغيل المبلّغ عنه. تحققت من وجود الملف ومرجع الكود، ولم أشغّل الاختبارات أو أتحقق من سجل التنفيذ الخام أو SHA لتجميعة scratch. Q18–Q20 وQ22 وFQ01/FQ03/FQ04: M/S/C/T = 403 بلا entity payload، وadmin = 200 بالمفاتيح المتوقعة في الحالات المبلّغ عنها. Q21: S يرى الطلبات التي أنشأها فقط؛ FQ02: T يرى صفوفه فقط وadmin = 403 على /mine. Q22: 100 صف من 104 بلا خلايا خام. FQ04: معاينات admin المؤهلة نجحت؛ لم تعد BLOCKED للحالات المبلّغ عنها. FQ03 يعيد `family_name` للـowner/admin فقط بحسب finance-credit.ts:133–148؛ لا تغيير للسلوك. في وقت هذا التشغيل السابق لم تكن Q15/Q16/Q04 متحققة؛ المتابعة الجديدة أدناه تحدّث نطاقها. رؤية coordinator لـfamily_id في Q11 ورفض المفتاح المكرر تحديدًا في reports/meta لم يُعد اختبارهما بحسب التقرير السابق؛ لا نعمم ملاحظات المؤشر الجديدة عليهما. التفاصيل في [probe list §6.2](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#62-follow-up--011-reported-seeded-scratch-results-not-committed-execution). الباقي OPEN، ولا اعتماد سياسة أو إنتاج.

**متابعة أحدث — reviewer agent run (scratch بلا commit):** اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم)، غير مؤكد من المالك — التفويض غير محقق. نتائج منقولة من المستخدم، لا SHA تنفيذ دقيق أو سجل خام ولا تشغيل من ChatGPT. نتيجة Q04 من reviewer agent run (scratch بلا commit): GET /meta/spend الحالي أعطى sales وmarketing وadmin = 200، وفي صف EGP ظهر spend_charged وegp_per_usd، وفي صف USD الحقلان null؛ coordinator وteacher = 403. هذا تعارض مع تعميم عبارة «السعر owner/admin فقط»، وليس مع القيد المحدد لمسار /fx-rate وشريحة السعر الاسترشادي المؤجلين. السعر التاريخي في صف الإنفاق ليس السعر الاسترشادي المؤكد من المالك. DD-O7 قرار مفتوح: هل يبقى الوصول والحقول الحالية أم يضيقان بتكليف مستقل؟ لا تغيير للصلاحيات أو الحقول أو الحسابات، ولا اعتماد مالك. Q15: نتيجة تشغيل مبلّغ عنها؛ sales يرى حصص موظفي sales آخرين مع note، coordinator/admin الكل، teacher حصصه، marketing 403. Q16: marketing 403 والباقي 200؛ نطاق صفوف sales قراءة كود فقط ولم يُشغَّل. التفويض قبل التحقق في كل المسارات المفحوصة (403 بدل 400 للممنوع)، نجحت الصفحة الثانية في 7 مسارات قوائم لم ترد أسماؤها منفصلة، ومقارنة payroll غير حاسمة. المؤشر مرتبط بالمسار والاستعلام لا بالدور، دون إثبات تجاوز scope؛ المؤشر المعبث أو المكرر 400 في الحالات المبلّغ عنها. Q22 يقبل مفتاحًا غير معروف أو after_kind وحده (200) في تحكم admin، منخفض الخطر؛ ليس فجوة إضافية هنا لأن الوثيقة تميز validators ولا تدّعي صرامة موحدة. FQ04: مدخل معاينة سيئ 400، وحالة الفاتورة غير الموجودة المبلّغ عنها 400 `invalid path id`؛ لا تعميم على كل معرف صالح غائب. راجع [probe list §6.3](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#63-latest-reviewer-agent-run-scratch-observations--no-committed-execution). القرارات كلها مفتوحة، لا كود أو قاعدة أو اعتماد مالك.

**S2 Part 44 — واقع التشغيل المبلّغ عنه على scratch dashboard-line (contract-4 + mutants-1)، لا سياسة معتمدة:** worker يمنح adSpend.read للـowner/admin/marketing/sales، وadSpend.manage للـowner/marketing. GET /api/meta/spend يعيد نفس الشكل للأدوار الأربعة، ويشمل spend_charged وegp_per_usd للتسويق؛ coordinator/teacher 403. لا مسار attribution مسجّل؛ تظهر صفوف ads_attribution بما فيها ctwa_clid الخام في GET /families/:id للـowner/admin/marketing/sales/coordinator؛ teacher 403. في S2 Part 44 لم يكن للأسرة المستخدمة assignee للمستخدم sales المفحوص، ولذلك لم تثبت الحالة نطاق own للأسرة المسندة إليه. أُبلغ في S2 Part 51 على worktree scratch لـtest-release-scripts-2 عند `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1` أن النطاق يعمل على القائمة والتفاصيل بما فيها إسناد الأسرة ضمن النطاق. مسارات اللوحة المقترحة /attribution و/ad-spend و/collections تعطي 404 لكل الأدوار، وهو متسق مع بوابة الإصدار الحمراء وليس تحقق صلاحيات أو DTO. dashboard-3/4 يقصران meta_cost_* وattribution_coverage على owner/admin، والوثائق تقترح owner/admin/marketing للمسارين. **DD-O7 قرار منتج مفتوح غير مؤكد من المالك:** أي الجهات تغلب عند توحيد السلوك (الـworker الحالي أم الشاشة الأضيق أم العقد المقترح)؟ لا نختار هنا، ولا نعدل الصلاحيات أو الحقول أو العقد. [Part 44 — probe list §6.4](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#64-part-44--dashboard-line-scratch-findings). لا تشغيل جديد أو SHA لتجميعة scratch.

**S2 Parts 51/54/55 — متابعة مفتوحة:** reviewer agent run، scratch، منقولة عبر حساب 010؛ S2 Part 51 (worktree scratch على `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`)، وS2 Part 54 (تقرير واحد، 112 استدعاء؛ 54a/54b ملصقا نقل فقط؛ input `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`)، وS2 Part 55 (تقرير واحد، 256 calls, 8 principals x 32 routes؛ 55a/55b ملصقا نقل فقط؛ worktree scratch على `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`). نطاق الأسرة الخاص بالمبيعات مثبت في الحالات المبلّغ عنها، لكن نطاق الاشتراكات والدروس والتجارب والحقول وكتابة التجارب والملاحظات والإنفاق يحتاج قرار منتج منفصل. [تفاصيل القراءة والكتابة وحدود الفحص](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#65-s2-part-51--family-funnel-and-lesson-observations). أُبلغ أيضًا في S2 Part 55 عن 400 لتقرير trial لمدرس آخر (التحقق قبل النطاق) وعن 400 لـsales_other POST /families؛ لا تعني 400 نجاح الكتابة أو اجتياز النطاق بمجردها. لا سياسة معتمدة ولا تنفيذ جديد.

أضف في مرحلة A اختبارات characterization لكل ملاحظة بالمسار نفسه، ومرحلة B تستهدف absent keys والنطاق المعتمد بعد القرار فقط. Q11 presence vs ID قرار scope مستقل عن إخفاء phone_e164؛ Q15/Q16 scope مستقل عن note. Q15 تشغيل مبلّغ عنه يثبت أن families.read=own لا يضيّق تلقائيًا نطاق الحصص الحالي للمبيعات؛ لا تعميم هذه النتيجة على Q16 الذي بقي نطاق صفوف sales فيه قراءة مصدر فقط. قبول الوضع أو تضييقه قرار مالك مستقل. لا تضع توقع اختفاء حقل مؤكد ظهوره حاليًا كاختبار BASE ناجح. لا يوجد إثبات لنصوص أو أرقام حقيقية.

## 2. Allowlist مقترحة — ليست عقدًا معتمدًا

هذه **سياسة تصميم مرشحة** لتقليل البيانات مع عدم توسيع row scopes الحالية. كل مجموعة معرفة حرفيًا؛ الحقول خارج المجموعة لا تظهر حتى لو كانت null. العناصر marked HOLD غير معتمدة؛ التوصية عدم عرضها في العقد الجديد حتى يتحدد الغرض والإذن. حذف حقل مطلوب من UI قرار breaking contract يحتاج اعتماد وتحديث client قبل التفعيل. لا نعطي teacher حق قراءة family أو marketing حق قراءة اشتراك تفصيلي. لا يُنفّذ أي تغيير في هذا الفرع.

| الكيان / شكل الرد | Marketing | Sales | Coordinator | Teacher |
|---|---|---|---|---|
| Family list/lost/board | F_LIST/F_LOST/F_BOARD ناقص parent_name,next_step (HOLD)؛ بلا هاتف | F_LIST + primary_phone؛ F_LOST/F_BOARD كما هما، own | نفس sales، all | deny |
| Family detail | FM_CORE + FM_ATTR؛ بلا contacts/children/qualification_answers/objections/referrals (HOLD necessity) | FO_CORE + F_CONTACT + F_CHILD + F_Q + F_O + F_REF + F_ATTR، own | نفس sales، all | deny |
| Family history | F_HISTORY ناقص note,actor,by_user_id,merged_from_family_id | F_HISTORY ناقص note,merged_from_family_id (HOLD) | نفس sales | deny |
| Subscription list/detail | deny؛ aggregate منفصل | S_BASE بلا S_MONEY؛ S_NOTES محجوبة | S_BASE؛ S_NOTES HOLD لحين اعتماد ضرورة النص (حاليًا ظاهر) | S_BASE own بلا S_MONEY/S_NOTES؛ family_id/child_id HOLD إذا لم تلزم الشاشة، لا family dereference |
| Package list | deny | P_BASE بلا prices | P_BASE بلا prices | P_BASE بلا prices |
| Trial list/detail | TM_CORE؛ بلا family_id,child_id,teacher_id,client,report.plan,report.level_key (HOLD ضرورتها) | T_BASE مع report محدود TR_SAFE؛ all | نفس sales؛ all | T_BASE مع TR_SAFE؛ own |
| Lesson list | deny | L_BASE بلا note (HOLD) | L_BASE؛ note HOLD (حاليًا ظاهر) | L_BASE own؛ note HOLD (حاليًا ظاهر) |
| Lesson conflict list (مرتبط بالحصص) | deny | LC_BASE بلا note (HOLD) | LC_BASE؛ note HOLD | LC_BASE own؛ note HOLD |

**تعريفات الـ allowlists المقترحة التفصيلية:**
- FM_CORE={id,source_key,stage_key,priority,out_of_market,contact_opt_out,created_at,updated_at,assignee_id,country,language} داخل family. parent_name,email,notes,next_step,state_city وسائر التفاصيل الشخصية HOLD للتسويق؛ لا أعمدة جديدة تلقائيًا. FM_ATTR=attribution[]:{id,campaign_id,adset_id,ad_id,platform,placement,ad_account,clicked_at,touch}. ctwa_clid وحقول الأسماء الحرة HOLD لجميع الأدوار غير الإدارية.
- FO_CORE={id,parent_name,email,country,state_city,timezone,timezone_source,language,source_key,stage_key,stage_cached_at,priority,next_step,next_step_at,assignee_id,lost_reason_key,disqualify_reason_key,out_of_market,contact_opt_out,contact_opt_out_at,anonymized_at,created_at,updated_at}. email مقترح للاستخدام التشغيلي لـ S/C ضمن نطاق الأسرة، لا يُعد اعتمادًا. notes وnext_step النصي يحتاجان مراجعة الغرض؛ next_step في FO_CORE وlist/board اقتراح إبقاء تشغيلي بشرط اعتماد سياسة النص الحر، وإلا يحذف.
- F_CONTACT=contacts[]:{id,relation,is_primary,has_whatsapp,updated_at,phone_e164} بشرط families.phones.read يغطي الصف نفسه. F_CHILD=children[]:{id,family_id,name,birth_year,age_at,age_recorded_at,level_key,goal_key,teacher_gender_pref,updated_at} (اسم/عمر الطفل للغرض التشغيلي فقط، owner/legal review؛ children.notes HOLD).
- F_Q=qualification_answers[]:{id,question_key,answered_at,updated_at}؛ F_O=objections[]:{id,objection_key,at}. answer/note HOLD؛ لا يُستنتج أنها آمنة من نوع السؤال أو السبب. F_REF=referrals[]:{id,reward_status} فقط بعد فحص الغرض؛ لا reward_value/reward_currency ولا الطرف الآخر خارج scope ولا approved_by. F_ATTR=FM_ATTR؛ لا raw attribution.
- TM_CORE={id,status,starts_at,ends_at,duration_min,cairo,rescheduled_from_id,waiting_group_link,group_stage,group_link_deadline_at,group_link_sent_at,group_joined_at,offer_sent_at,created_at,updated_at,report:{lessons_per_week,submitted_at}|null}؛ حتى المعرفات القابلة للربط تبقى PII محتملة؛ TODO owner هل الأفضل aggregate trials بدل row-level للتسويق؟ لا نغير grant تلقائيًا.
- TR_SAFE={level_key,lessons_per_week,submitted_at}|null؛ report.plan HOLD للأدوار التشغيلية بما فيها teacher (قد يلزم لاستكمال التقرير؛ راجع UI قبل الحذف). Teacher own يرتبط بالمدرس الفعلي وليس teacher_id من العميل.
- حقول audit الداخلي، deleted_at، created_by، raw hashes وحقول جديدة غير معتمدة ليست allowlisted. لا نقل صفوف كاملة داخل nested objects. كل aggregate له DTO مستقل؛ لا S_BASE داخل hours أو أسعار داخل capacity. lookup/preapproved/slots تبقى contracts منفصلة: lookup وجود خارج own قرار مستقل، template message_text ليس مكانًا لبيانات أسرة، slots timezone من family_id يخضع لنطاق الأسرة الحالي.

**قرارات مفتوحة يجب عدم تخمينها:** هل يرى marketing parent_name/email/notes/next_step وبيانات الطفل وأجوبة التأهيل والاعتراضات وتقرير التجربة؟ هل sales/coordinator/teacher يحتاجون الملاحظات الحرة وما حدودها؟ هل sales subscriptions/trials/lessons all مقبول أم own؟ هل يكفي referral status؟ هل lookup existence خارج own مقبول؟ ما حق الوصول للتليفون عند teacher (§14 س13)؟ لا قرار هنا؛ لا إضافة grant أو تخفيف gate، ولا اعتبار الحجب المقترح موافقًا عليه. الترشيح لحقول أقل لا يُطبق قبل اعتماد المالك والمراجعة القانونية عند الحاجة.

## 3. تصميم shared projection (مقترح معماري، بدون كود)

هدف التصميم: **وظيفة واحدة لكل كيان**، وليس مجموعة شروط متفرقة على handlers. تبقى ملكية business data في وحدتها. تصور أسماء الملفات فقط: src/shared/privacy-projection.ts (policy/context/typed explicit pick)، families/projection.ts، subscriptions/projection.ts، trials/projection.ts، subscriptions/lesson-projection.ts (مع view kind conflict). Claude Code يختار المكان بعد مراجعة الاعتماد. لا ملفات مصدر جديدة هنا.

| Function (conceptual) | Input | Output / call sites |
|---|---|---|
| projectFamily | verified principal/role + scope, scoped family DTO input, view=list/detail/lost/board/history | exact family/child/contact/qualification/objection/referral/attribution response fields؛ families service + pipeline؛ lookup منفصل لا يعيد استخدام full family |
| projectSubscription | verified principal/role + scope, scoped row/derived package/schedule, view=list/detail/package | exact S_BASE/P_BASE and approved conditional fields؛ list/detail/write ACK + packages |
| projectTrial | verified principal/role + scope, scoped trial/derived times, view=list/detail | exact T_BASE/TM_CORE subset + explicit report object؛ shared read and write response |
| projectLesson | verified principal/role + scope, scoped lesson or conflict/derived times, view=lesson/conflict | exact L_BASE/LC_BASE + approved conditional note؛ list and any returned write view |

Shared context يأتي من Authorization الحقيقي في السيرفر، لا role/scope من query/body ولا trust UI. يتضمن principal kind/id، route permission، verified scope، relevant grants، row evidence (علاقة الأسرة/المدرس) عند الحاجة؛ role+scope شرط لازم وليس بديلًا لملكية الصف. Unknown role/scope/view/grant → fail closed، لا fall-through إلى all. Service tokens تحتاج عقد منفصل مشتق من scopes الفعلية؛ لا إسناد role وهمي ولا تغيير السلوك الحالي بدون tests/decision.

Pipeline: (1) authenticate/authorize route؛ (2) owning query applies row scope/active link and canonical/deleted/anonymized semantics؛ (3) join only necessary scoped related rows؛ (4) build approved explicit fields recursively via entity projector؛ (5) HTTP envelope + error mapping. Projection pure deterministic لا DB writes ولا query ولا side effects، يستهلك DTO input minimal/derived وليس raw response spread؛ لا يحسب المال أو التواريخ من جديد. رفض غير المخول 403/404 يتم في authorization/owning service، وليس نجاحًا فارغًا لإخفاء الخطأ. لا حذف أو تغيير مسارات الأحداث والكتابة أو audit أو ledger.

لا تستبدل src/worker/privacy.ts (registry للإخفاء/حذف البيانات) أو audit-redaction أو RBAC بالـ projection: أغراض مختلفة. لا تعتمد على regex phone فقط؛ النص الحر قد يحمل PII متعدد الأشكال. الأفضل عدم عرض النص إلا لمن اعتمد الغرض؛ لو قرر المالك redaction بدل الحذف، يلزم عقد مستقل واختبارات للغات والأشكال المتنوعة ولا ادعاء ضمان كشف كل PII. لا تنسخ نصوصًا من production في prompts/logs/tests.

قابلية التوسع: إضافة دور تستلزم ROLES وROLE_GRANTS، user schema/validation والجلسة، scope helpers (families own=assignee؛ subscriptions own=teacher active link؛ trials own يميز teacher/other)، policy allowlist لكل view، UI access، HTTP positive/negative tests؛ لا تعديل migrations القديمة. canSeeMoney وcanSeePhones موجودان كحارسين مشتركين جزئيًا، canSeeNotes منفصل؛ familyView spread وlessonViews/conflictView/getHistory/trialView لا تستخدم سياسة نص موحدة. اربط read/write responses بنفس سياسة الحقول المعتمدة؛ لا تغير خدمة داخلية لمجرد أنها تعيد row لأغراض business logic. لا تكرر rules في UI/server، ولا توسع finance GATES أو exports/AI ضمن هذه المهمة.

## 4. HTTP test plan — tests first, no refactor yet

**مرحلة A (current characterization):** test file جديد مقترح test/privacy-projection-http.test.ts. R24-01 يثبت السلوك الحالي لـ marketing family detail، R24-02 وR25-01 يثبتان حجب المال في subscription detail/package list لأدوار بلا billing.read؛ لا تعديلهم أو families-harness أو اختبارات أصلية هنا. اكتب الباقي باستخدام HTTP harness وD1 وهمي فقط؛ pin exact response field sets الحالية بما في ذلك nested arrays، لا تثبيت بيانات حساسة فعلية. فرق بين characterization لموضع يحتاج قرارًا (ليس security acceptance) وregression لحماية قائمة بالفعل.

| Route(s) — كل مسار له case مستقل | M | S | C | T | Acceptance على العقد الحالي |
|---|---|---|---|---|---|
| GET /families | all | own | all | 403 | exact F_LIST + phone gate؛ search by phone M=403؛ cursor/stage لا تتجاوز scope |
| GET /families/:id | all | own | all | 403 | exact F_DETAIL nested keys؛ email/notes/answer/note الحالية characterization؛ admin/owner phone control؛ referral amounts characterization؛ foreign sales=404 |
| GET /families/lost | all | own | all | 403 | exact F_LOST؛ overdue/inactive؛ no opted-out/anonymized/deleted |
| GET /families/lookup | 403 | own id visibility | all | 403 | exact echo/exists/family_id؛ own/foreign/unknown + canonical merged case؛ characterization للوجود خارج النطاق |
| GET /pipeline/board | all | own | all | 403 | exact F_BOARD, scoped counts/cursor، لا phone/email structured |
| GET /pipeline/families/:id/history | all | own | all | 403 | exact F_HISTORY؛ foreign sales=404؛ note exposure characterization |
| GET /subscriptions | 403 | all | all | own | exact S_BASE/S_NOTES؛ non-null stored S_MONEY, absent keys لغير billing.read؛ filters/canonical family |
| GET /subscriptions/:id | 403 | all | all | own | R24-02 + other teacher 404؛ list/detail equal allowed field set |
| GET /subscriptions/packages | 403 | P_BASE | P_BASE | P_BASE | R25-01 nonempty effective price control، prices omitted؛ no teacher scope leak |
| GET /subscriptions/hours | aggregate | 403 | aggregate | 403 | exact aggregate keys من queries.ts:399–422؛ لا row IDs/PII/price؛ billable_hours null |
| GET /subscriptions/capacity | 403 | all | all | own | current capacityView keys، own/foreign teacher؛ no family or money data |
| GET /trials | all | all | all | own | exact T_BASE؛ report nonnull/null، nested plan characterization؛ filters لا توسع own |
| GET /trials/:id | all | all | all | own | نفس T_BASE؛ foreign teacher 404؛ no family email/phone |
| GET /trials/slots | all | all | all | own | exact slot DTO؛ family_id guard منفصل: M/C all، S own فقط، T forbidden، client_tz direct مستقل |
| GET /lessons | 403 | all | all | own | exact L_BASE + note؛ substituted teacher case (lesson.teacher_id)؛ no cross-teacher |
| GET /lesson-conflicts | 403 | all | all | own | exact LC_BASE + note؛ open/resolved، status/subscription filters |
| GET /imports/families/:id، /imports/children/:id، /imports/subscriptions/:id | 403 | 403 | 403 | 403 | كل import status route denied (imports.manage)، no import row payload |
| GET /preapproved-messages | global catalog | global catalog | global catalog | 403 | template DTO الحالي raw preapproved_map row (families/service.ts:502–505)، مش family row؛ fixtures خالية من بيانات أسر، لا scope expansion |

**Fixtures & checks لكل case:** أسرتان بإسناد مختلف، مدرسان نشطان بحسابين مرتبطين، child/subscription/trial/lesson/conflict مستقل لكل أسرة، notes/objection/answer/report.plan بقيم وهمية مميزة، phone من نطاق أرقام المثال المحجوزة، email example.test، سعر وهمي ساري nonzero وprice_list_id غير null، referral reward وهمي معتمد حسب constraints. لا استخدام real PII أو secrets. admin/owner positive control يؤكد وجود الحقول قبل assert absence؛ لا تختبر غياب قيمة كانت null/غير مزروعة أصلًا. assert status + envelope + sorted exact keys لكل nested object + قيمة الحقل الصحيح + row IDs المتوقعين + عدم ظهور غير المخول في النص المرسل (عند اعتماد الحجب). لا تساوي omission بـ null/empty؛ احفظ null للحقول المصرح بها عندما هي null. unauthorized route 403 حتى لو id موجود أو غائب؛ own detail 404؛ list لا ترجع صفًا خارج scope؛ لا تعيد body حساس في الخطأ. revoked/disabled actor/link، missing grant، role/scope غير مدعوم، reassignment، merged/anonymized/deleted fixtures، two-page list/board cursor. تحقق من عدم حدوث كتابة في GET؛ تجنب fixture تستدعي network أو money logic خارج النطاق.

**مرحلة B (approved target tests):** بعد owner decision فقط، اكتب اختبارات target allowlist من §2 بعد تعديلها بالقرار، منفصلة بوضوح عن A. استخدم fixture واحدة لكل حقل مرشح للحجب مع positive control لمن له الحق؛ اختبر غياب reward_value/reward_currency وctwa_clid وPII الممنوعة داخل nested response؛ no leak عبر alternate route أو write response. لا تترك characterization القديم يتعارض مع عقد معتمد: update/replace فقط الاختبارات المملوكة لهذا العمل بتفويض صريح، ولا تضعف الاختبارات الأصلية. Expected failures مؤقتة في فرع tests-first ولا merge قبل نجاحها. اختبارات projection unit تستعمل allowlists مستقلة متوقعة، لا تولّد expected من الدالة نفسها. اختبر إضافة unknown field في input وعدم نسخه؛ حذف حارس field/row أو إضافة field غير معتمد يجب أن يكشفه probe. Tests لا تختبر على production.

**Write-response parity (خطة لاحقة قبل أي refactor):** راجع كل HTTP endpoint يعيد نفس الكيان، حتى لو ليس GET. families POST create/PATCH detail/opt-out/contacts (POST/PATCH/DELETE)/children (POST/PATCH/DELETE)/qualification/objections/merge/anonymize؛ referrals create/reward له DTO مستقل. subscriptions POST create/change/pause/resume/stop؛ lessons attendance/substitute/cancel/reschedule وlesson-conflicts resolve؛ trials POST book/rebook/attendance/group/cancel/offer/report؛ pipeline move. لكل دور جرّب permission/scope المتوقع، ثم successful response حيث يعيد view مع exact allowed fields، وعدم كشف field بواسطة ACK أو error. مصادر route tables المذكورة في §1؛ families/service.ts getCard call sites، trials/service.ts getOne call sites، subscriptions/service.ts getOne/listLessons call sites. لا تغير منطق الكتابة أو تضف routes لمجرد الاختبار.

### 4.1 Absent-keys matrix — إضافات reviewer agent run (كل دور وكل route)

نفّذ كل row في §4 و§1.3 كحالات مستقلة لكل دور M/S/C/T، حتى المسارات التي تعيد 403. استخدم لكل route exact nested allowlist مستقل (لا يُشتق expected من production projector) + forbidden paths صريحة. في 403/404 افحص error envelope فقط، لا أي entity payload أو nested data. في 200 افحص جميع عناصر القائمة وكل الصفحات، لا أول عنصر فقط؛ استخدم object own-property check وrecursive traversal، حتى لو القيمة null/empty. positive control لنفس الحقل المخزن والـ route أو DTO المصرح به، مع fixture nonempty. لا تعتبر غياب البيانات بسبب 403 أو صف فارغ دليلًا على field projection. لا تختبر اختفاء حقل ظاهر حاليًا كـ passing baseline.

| Route / view | A — absent keys الآن (M / S / C / T بحسب الوصول) | B — absent keys مقترحة بعد الاعتماد |
|---|---|---|
| /families, /families/lost, /pipeline/board | M: email,notes,qualification_answers,answer,answers,ctwa_clid,phone_e164,primary_phone؛ S/C: email,notes,answers,ctwa_clid، primary_phone في list فقط؛ T: no payload | M: أيضًا parent_name,next_step؛ قرار lost_reason حسب الغرض؛ S/C: next_step حسب قرار النص الحر |
| /families/:id | M: structured phones absent فقط بالنسبة للحقول الحساسة محل القرار؛ email,notes,children.notes,qualification_answers[].answer,objections[].note,attribution[].ctwa_clid موجودة حسب البيانات؛ S/C: exact F_DETAIL ولا مفاتيح خارجها؛ T: no payload | M: family.email,family.notes,children[].notes,qualification_answers وanswers/answer وobjections[].note,attribution[].ctwa_clid,contacts/phones,referrals؛ S/C: notes/answer/objection.note/ctwa_clid/reward_value/reward_currency وغيرها وفق §2 |
| /families/lookup | M/T: no payload؛ S/C: no email,notes,answers,ctwa_clid، exact echo/exists/family_id | نفس الحقول؛ قرار existence disclosure منفصل |
| /pipeline/families/:id/history | M/S/C: no email,notes (plural),answers,ctwa_clid,phones؛ history[].note موجود؛ T: no payload | M: note,actor,by_user_id,merged_from_family_id absent؛ S/C: note وmerged_from_family_id وفق §2 |
| /subscriptions و/subscriptions/:id | M: no payload؛ S/C/T: agreed_amount,price_list_id,currency,prices,email,answers,ctwa_clid,phones absent؛ S/T: stop_note,pause_note absent؛ C: present characterization | C: stop_note,pause_note absent إذا اعتمد الحجب؛ باقي S/T كما هو مع قرار IDs |
| /subscriptions/packages | M: no payload؛ S/C/T: prices,amount,currency,price_list_id,agreed_amount,PII absent | نفس العقد |
| /trials و/trials/:id | M/S/C/T: email,notes,qualification_answers,answers,ctwa_clid,phones,agreed_amount,price_list_id,currency absent؛ report.plan present إن التقرير موجود | M: report.plan/report.level_key/family_id/child_id/teacher_id/client absent وفق TM_CORE؛ S/C/T: report.plan absent فقط لو اعتمد TR_SAFE |
| /lessons و/lesson-conflicts | M: no payload؛ S/C/T: email,notes (plural),answers,ctwa_clid,phones,agreed_amount,price_list_id,currency absent؛ note موجود | S/C/T: note absent إذا اعتمد الحجب؛ own للمدرس لا يتغير |
| /teachers, /teachers/:id, /teachers/me | M: no payload؛ S/C/T المصرح لهم: لا phone/email/notes/answers/ctwa_clid أو أجور ضمن teacherView؛ user_id present؛ me 404 لو لا ملف | user_id وأي حقول إضافية يقرر المالك ضرورتها؛ لا حجب غير معتمد |
| /preapproved-messages | M/S/C: exact template row، message_text present؛ T: no payload | لا بيانات أسرة أو نص شخصي مخزن داخل template؛ قرار منفصل لنطاق النص |
| reports/*، /subscriptions/hours، /subscriptions/capacity، /teachers/:id/availability، /trials/slots | OPEN §1.3: pin exact successful response keys and nested objects لكل دور/فلتر؛ assert absence of email,notes,answers,ctwa_clid,phones، وعدم ظهور price/payroll في هذه الـ DTOs غير المالية؛ denied roles no payload | نفس قاعدة absent keys بعد اعتماد DTO لكل مسار، وعدم ظهور IDs شخصية في aggregate |
| /meta/spend | OPEN: M/S allowed financial ad-spend DTO؛ assert no family email,notes,answers,ctwa_clid,phones، ولا subscription/payroll data؛ C/T no payload | لا تحجب spend/currency المسموح بهما لمجرد أن الأدوار بلا billing.read |
| administrative billing GETs / imports / teacher rates / finance mine | تحقق من denied routes في matrix منفصلة لكل دور وexact error envelope؛ لا PII ولا financial entity payload في الخطأ. اختبر S payment-requests/mine وT payroll/mine وteacher rates ضمن own كحالات نجاح؛ لا طلبات/أجور غيره أو hash/internal notes غير المسموح بها | حافظ على الاستثناءات المصرح بها؛ لا تعميم 403 أو منع currency في DTO مالي معتمد |

للتسويق تحديدًا: target absent-keys لـ email وnotes وanswers (اسم المجموعة الفعلي qualification_answers والمفتاح answer) وctwa_clid في أي response غير مصرح به، بما في ذلك nested arrays وكل query variant. في A تظل هذه المفاتيح في detail characterization إذا ظهرت من المصدر؛ في B حجبها اختبار acceptance بعد قرار المالك فقط. اختبر note/next_step/report.plan وmessage_text كحقول مختلفة، لا regex على اسم notes وحده. لا تستبدل اختبارات الـ role scope أو positive controls بفحص absent keys. لا اختبارات جديدة أو تنفيذ في هذه الإضافة التوثيقية.

## 5. ترتيب التنفيذ وملفات العمل ومعايير التسليم

1. اعتماد القرارات المفتوحة في OWNER-DECISIONS.md بواسطة المسؤول المخول؛ تحديث checklist بعد الاعتماد الفعلي فقط. لا نفترض أن المستخدم مالك قانوني.
2. Engineer يثبت baseline A على commit محدد، يسجل typecheck/full suite وHTTP tests؛ review gaps ويعرض تعارض UI مع target. Claude Code يتولى contracts/RBAC/handlers عند الحاجة، لا تغيير grant بالخطأ.
3. Tests B أولًا ثم refactor ضيق لكل كيان مع shared context؛ لا تعديل original tests/families-harness، لا اعتماد على client hiding، لا تعديل schema/migrations التاريخية أو financial services.
4. Acceptance: كل دور × كل route ينجح بالعقد المعتمد، positive controls، negative row + field checks، no fallback، nested and write parity، no PII logs؛ full suite/typecheck/web build على exact integration commit، فحص UI (list/detail/filters/forms) وreview مستقل قبل حقيقية البيانات. أي فرق مقصود عن baseline موثق وapproved؛ zero accidental behavior changes.
5. نطاق المهمة الأصلية كان docs/PRIVACY-PROJECTION-DESIGN.md وdocs/OWNER-APPROVAL-CHECKLIST.md. في هذا التجميع استوردنا وثيقتي الخصوصية فقط وحدثنا الأدلة المبلّغ عنها؛ لا تعديل checklist أو source/test، لا تشغيل مني، لا merge/deploy، لا owner approval.

**Reviewed by ChatGPT only, not an independent human review.**
