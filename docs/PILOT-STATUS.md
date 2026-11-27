# حالة مشروع وحي — ملخص للمالك
**آخر مراجعة توثيقية: 27 نوفمبر 2026.** هذا ملخص للتجارب البرمجية (pilot)، وليس تصريحًا بالتشغيل أو سجلًا جديدًا لاعتماد القرارات.

## 1. وصلنا لفين؟
- النظام الأساسي لإدارة الأسر والمدرسين والتجارب والاشتراكات والتقارير موجود. الفروع التجريبية أضافت المحاسبة، وتقارير التقدم والترشيحات والموافقات والتسويق، والمساعد الداخلي، واختبارات المحاكاة.
- أبلغ المهندس عن نجاح التحقق على reports-12@58d6315 (worker 1444 incl. src unit tests، من تقرير المهندس؛ الأمر غير مذكور في التقرير)، ثم c0f52ea وb26e437 (docs، أخضر حسب المهندس)، وعلى reports-11@53a3954 (docs). رأس reports-10 هو 5464ebe. صيغة تسجيل نتائج التشغيل: `worker N incl. src unit tests`، حيث N من التشغيل الفعلي مع SHA والأمر. لا يُفترض أن نتيجة فرع تثبت نجاح فرع آخر أو نسخة مدمجة. Reports-13@a80eec4: المهندس أكد 8 اختبارات وworker 1452 incl. src unit tests؛ الأمر غير مذكور. Reports-13@60aa997: أُعيد إنتاجها بشكل مستقل بواسطة المراجع المستقل: 1454 passed، وقُتلت الطفرتان. Independent reviewer result reported by the engineer for reports-13@60aa997; exact commands/logs were not supplied here. ChatGPT did not execute the worker mutation runs. No mutated code committed. Independent reviewer evidence (reported by engineer; not executed by ChatGPT): reports-12 was merged INTO accounting-review-3 on a temporary branch in one tested order only. privacy.ts auto-merged without conflict; no duplicate migration numbers; all migrations applied successfully; test/ 1781 passed. Exact temporary merge SHA, parent SHAs, migration/test commands and full logs were not supplied here. This is evidence for that trial and order only, not approval of merge order, renumbering, production use or the untested reports-13 delta. Recheck on the selected integration heads; review auto-merged registry contents and keep B3f and remaining integration/privacy gates.
- كل التجارب هنا ببيانات وهمية. نجاح الاختبارات ليس اعتمادًا ماليًا أو قانونيًا أو إذنًا بتشغيل حقيقي. منطق المال راجعه ChatGPT فقط، وليس مراجعة بشرية مستقلة.
- لا دمج أو نشر أو خدمة مدفوعة أو بطاقة دفع أو R2 ضمن هذه الخطوة. الأعمال على الفروع المختلفة ليست نسخة واحدة جاهزة للإنتاج.

## 2. خريطة الفروع
الجدول الأول يحتفظ بلقطة الفروع السابقة كمرجع تاريخي، والجدول المُحدّث بعده يحدد الرؤوس وحالة المراجعة التي أبلغ عنها المهندس في 27 نوفمبر 2026. لا تُنقل نتائج الاختبار بين الرؤوس ولا يُستنتج الدمج من اسم الفرع. الأسماء المختصرة تبدأ بـ `pilot/` باستثناء main وtask-0 إلى task-7. كل الصفوف: technical decision, owner unconfirmed.

| الفرع | المرجع | ماذا يحتوي |
|---|---|---|
| main | 6ab5cc8 | الفرع الأساسي؛ لا تعني لقطة الرأس اعتماد الإنتاج. |
| task-0-scaffold | 650f9f7 | هيكل البداية. |
| task-1-foundation | c863a86 | أساس النظام. |
| task-2-auth | 67f60b1 | تسجيل الدخول والمصادقة. |
| task-3-families | 296c96d | الأسر. |
| task-4-pipeline | 9fff0dd | مراحل العملاء. |
| task-5-teachers | 0c1935c | المدرسون. |
| task-6-trials | 2c2891d | التجارب. |
| task-7-subscriptions | 4f2b0f4 | الاشتراكات والحصص. |
| accounting-review-2 | b731c98 | فرع مراجعة محاسبية R2؛ ليس اعتمادًا. |
| accounting-review-3 (historical comparison) | 690c763 | At 690c763, Git compare from fcc8da6 is four commits, tests/docs only (six changed paths); no runtime fix inferred. B3f still it.fails (test/accounting-aud-011b-job-fence.test.ts:46), and remains P0. Mutation follow-up and residual post-final-check/B5/B7 trust/cost/coverage limits are documented in [R3 historical handoff](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/690c763b526908d83ea19cb87750230832f05be8/docs/INTEGRATION-HANDOFF.md). ليس اعتمادًا. |
| test-chatgpt-push | 15cb20c | تجربة صلاحية رفع ملف إلى GitHub، ليست ميزة. |
| ci-baseline | 5680fa4 | تشغيل CI لفحص الأنواع والاختبارات وبناء الواجهة. |
| task-7b-pause-hold | 521cac4 | إيقاف مؤقت وحجز مكان، مهمة تنبيه يوم 23، فصل خدمة الإيقاف. |
| task-8-prep | 17e6f72 | تجهيز الاستيراد وإعادة استخدام عمليات الحصص وتوقيت القاهرة. |
| task-8a-import | d52bf98 | استيراد الأسر والمدرسين، رفض إعادة الاستيراد الغامضة وتنظيف staging. |
| task-8b1-import | a7be266 | استيراد الاشتراكات واختبارات الخصوصية والسباق. |
| task-8b2-import | 1506560 | استكمال واجهة الاستيراد والتحويل وحد حجم البيانات. |
| task-screens-1 | 300ff1a | شاشات الأسر والفانل واختبارات حراس المبيعات. |
| task-screens-2 | 816b033 | شاشات التجارب واختبارات الحجز وصلاحية الأوقات. |
| task-screens-3 | 81bed33 | شاشات الاشتراكات واختبار استرجاع الباقات التاريخية. |
| backend-billing-1 | a69e97c | أساس الدفع والفوترة واختبارات الحراس. |
| backend-billing-2 | 63f657b | ربط الدفع بالفانل واختبار تاريخ التحويل المحذوف. |
| backend-billing-3 | 1f621cc | تقوية حراس طلبات JSON والدفع. |
| backend-requests-1 | 7c67ff9 | طلب الدفع والمراجعة البشرية؛ تسجيل مباشر للمالك والإدارة فقط. |
| backend-meta-spend-1 | cb3b089 | إدخال مصروف الإعلانات وحماية منع تكرار المجاميع والتفاصيل. |
| backend-reports-1 | c9531c9 | اختبارات حراس التقارير؛ رسالة آخر commit تقول UNREVIEWED. |
| backend-config-1 | 109ef32 | أساس الإعدادات وتاريخ تغييراتها والتذكيرات الوهمية وسياسة AI وعلامات مراجعة طلبات الدفع. |
| billing-gap-1 | e99cfbc | إصدار الفواتير، مخطط المتأخرات، أساس المرتجع واختبارات حدود التخصيص. |
| accounting-1 | b4ef6e1 | مراحل المحاسبة A–H: دفتر القيود والفترات والفواتير والائتمان والعكس والإعلانات والمصروفات والأجور والتقارير؛ خدمات داخلية. |
| accounting-audit | 3642ef9 | فحوص ثوابت المال وملاحظات AUD، ليس إصلاح كل المشكلات. |
| accounting-fixes | 7fd3e74 | إصلاحات AUD وA06/A19/A20/P01 ومراجعة R2؛ المهاجرات 0045–0061؛ القيود المتبقية أدناه. |
| finance-sim | 3624cf4 | محاكاة مالية I+H بأوراكل حسابي مستقل وأرصدة وعملتين منفصلتين. |
| simulation-f | 2c3f1cc | محاكاة F1–F6، مسار العميل والمواعيد والتنافس والخصوصية والحدود؛ نتائج ومشكلات موثقة. |
| reports-1 | 438ec15 | تقارير تقدم الطلاب الشهرية، مراجعة وتصحيح ومعاينة وإرسال وهمي. |
| reports-2 | 08bc43d | اقتراح طلب الترشيح، موافقة مستقلة وفحص أهلية ودفع وهمي؛ لا مكافآت. |
| referral-privacy-notes | 69c5b03 | توثيق P1–P3 لتسريب الحقول الشخصية وقراراتها. |
| docs-privacy-1 | 149617c | إعادة تأكيد P1–P3 على أساس reports-2 (technical baseline, not owner approval)؛ ملف قرار منفصل يحتاج توحيدًا. |
| reports-3 | 02f65f4 | موافقات آراء الأهالي النصية، سحب الموافقة والاستخدام الوهمي. |
| reports-3-fix | 0d4ade8 | إصلاح اختبار الخصوصية بإعادة DB نظيفة والتحقق من revision=0. |
| reports-4 | 7c1df56 | تقارير المدرسين والأفواج التعليمية، قراءة فقط؛ لا مهاجرة جديدة. |
| reports-5 | 90574fc | شرائح الجمهور وموافقة تسويق مستقلة، معاينة محجوبة/تصدير وهمي؛ نقل إصلاح التنظيف المشترك وليس كل reports-3-fix. |
| reports-6 | ace82bb | تحليل إعلانات وهمي وربط أرقام المنصة بالأكاديمية، منع جمع العملات والحجب التكميلي. |
| reports-7 | 6a144d4 | مسودات متابعة ثابتة، مراجعة لكل نسخة وسجل append-only وحد يومي. |
| reports-8 | 126e993 | ملخص أسبوعي بأعداد وهمية محمية وسجل إفصاح دائم، معطل افتراضيًا. |
| reports-9 | de372fb | اقتراح أولوية المتابعة بإشارات وهمية، رفض التواصل مانع، التعارض مراجعة بشرية، معطل افتراضيًا. |
| reports-10 | 5464ebe | إنذار تكرار تغيير المواعيد؛ مهاجرة 0108؛ وحدة assistant؛ محلي ببيانات وهمية فقط، معطل افتراضيًا والإعدادات غير مؤكدة من المالك. |
| reports-11 | 53a3954 | إنذار الغياب المتتالي لكل اشتراك مستقل؛ مهاجرة 0109؛ وحدة assistant؛ محلي وبيانات وهمية فقط؛ تعارض الحضور يحتاج مراجعة بشرية؛ معطل افتراضيًا والإعدادات غير مؤكدة من المالك. |
| reports-12 | 406716b | متابعة رضا المشترك الجديد بعد 14 يومًا بتقويم القاهرة؛ مرة لكل اشتراك منطقي؛ مهاجرة 0110؛ assistant، بيانات وهمية ومحلي فقط؛ الإعدادات غير مؤكدة. |
| reports-13 | a80eec4 | تقرير المتابعات المتأخرة، assistant، محلي وهمي فقط، بلا migration؛ تعديل مشترك families/queries.ts وpipeline/queries.ts؛ FB-008 regression، 8 اختبارات وworker 1452 incl. src حسب المهندس. |

مصدر الفروع: Git heads وملفات Handoff وتقارير المحاكاة. فروع reports-1 إلى reports-13 متسلسلة؛ فروع الخصوصية والإصلاح والمحاسبة والمحاكاة الجانبية ليست كلها مدمجة فيها. لا نُعيد تشغيل migration أو نعيد ترقيم تاريخ مطبق دون خطة Claude Code.

### الرؤوس المُحدّثة وحالة المراجعة — 27 نوفمبر 2026

Final status reported by the engineer on 27 Nov 2026; exact supplied commit references are recorded. Money logic reviewed by ChatGPT only, not an independent human review. No new test execution or independent review by ChatGPT. A no-blocker review applies to its named head and reviewed scope only, not to integration, financial/legal acceptance or subsequent heads. Nothing was merged, nothing deployed, and there is no owner approval in this refresh or for the proposed integration. The historical temporary merge trial below/in the original evidence is not an integration merge or approval.

| Branch (`pilot/`) | Head / evidence SHA | Verification / review state | Decision status |
|---|---|---|---|
| accounting-review-3 | `014c4b90fe9ac559b7bda2c20e115e24e66749e4` | Independent review done, no blocker | technical decision, owner unconfirmed |
| reports-18 | `a23572be2a5a594f11a6f77a972b004565394316` | Independent review done, no blocker; engineer verified 1640 incl. src; parent of reports-19 | technical decision, owner unconfirmed |
| reports-19 | `04d9caec46dd312f38d58ad4b326587a55016f2a` | Independent review done, no blocker; parent reports-18 | technical decision, owner unconfirmed |
| screen-billing-1 | `c268fdb22879b7cf5a6bbe368d321e68f8045b9e` | Independent review done, no blocker | technical decision, owner unconfirmed |
| screen-reports-1 | `6d1907addfc6c402a5572b2587fd2ad074f9ca2f` | Independent review done, no blocker | technical decision, owner unconfirmed |
| accounting-review-4 | `0728e5cfdda23913264e91a241df4faeb5912ca4` | Independent review done, no blocker | technical decision, owner unconfirmed |
| reports-20 | `2df77dd045aa9cdc8fdb1ed7f75cad89b9eeace9` | Independent review done, no blocker; engineer verified 1704 incl. src | technical decision, owner unconfirmed |
| accounting-review-5 | `a80c2be1a5c1761e2ffc50568cfade3ebec1d33a` | Independent review done, no blocker; engineer verified 1744 incl. src | technical decision, owner unconfirmed |
| reports-21 | `7b61af06659cf4912ec6d807803a2b1d354cc335` | Independent review done, no blocker; engineer verified 1711 incl. src | technical decision, owner unconfirmed |
| reports-22 | `8f3827706439792cdca3473cf47bbff1740c7064` | Independent review done, no blocker; engineer verified typecheck 0, 1722 incl. src | technical decision, owner unconfirmed |
| accounting-review-6 | `02fcea8a61c3a203c208b5c4d610ba9fd3b5a78d` | Independent review done, no blocker | technical decision, owner unconfirmed |
| screen-tasks-1 | `8cd0de55bad964b68c3ed0c67b2ec37356121144` | Independent review done, no blocker; engineer verified typecheck 0, web 1585, build OK, desktop and mobile screenshots checked | technical decision, owner unconfirmed |
| accounting-review-7 | `ef19c8f471744750b7a4788165bfe5cbd61719d3` | Engineer verified: 1754 incl. src; independent review pending | technical decision, owner unconfirmed |
| accounting-review-8 | `92aba5937d21bcfe55fc5a4d940eb442c54b3055` | Engineer verified; docs only; independent review pending | technical decision, owner unconfirmed |
| screen-funnel-1 | `fa41e9672aafd6f137c17894b23bbc77a8f5aa7d` | Engineer verified: read-only sales funnel screen, web 1596, build OK, screenshots checked; independent review pending | technical decision, owner unconfirmed |
| docs-refresh-1 | `36fbd86d11a7e716f6add64f4573115a9798b3f4` | Engineer verified; independent review pending; superseded by docs-refresh-2 | technical decision, owner unconfirmed |

Known integration item (screen-tasks-1): GET /families/lost returns next_step to every families.read user within the existing authorized row scope; the field gating is UI-side only. This is existing server behaviour, not server-side field enforcement. Review the server-side projection for real integration; no backend change or owner approval here. technical decision, owner unconfirmed.

لا دمج أو نشر أو موافقة من المالك. المقارنة التاريخية والمهاجرات أدناه تظل مرتبطة بالرؤوس الأصلية المذكورة في مصادرها.

## 3. المهاجرات الجديدة
المحاسبة على مسار منفصل، وملفات 0044–0061 ليست موجودة كلها على reports-13؛ القائمة حتى 0061 كما تحققنا من accounting-fixes@7fd3e74. هذه أرقام الملفات الفعلية، وليست ترتيب تطبيق على الإنتاج.

| المحاسبة | الغرض |
|---|---|
| 0044 payroll_posting | ترحيل استحقاق وتسوية الأجور. |
| 0045 ledger_source_uniqueness | منع تكرار قيد المصدر. |
| 0046 invoice_reversal_dependencies | حراسة تبعيات عكس الفاتورة. |
| 0047 allocation_invoice_immutable | منع تغيير invoice_id للتخصيص بالتحديث. |
| 0048 allocation_receipt_snapshot_immutable | منع تغيير لقطة حالة الفاتورة للتخصيص بالتحديث. |
| 0049 ledger_cairo_calendar | تقويم القاهرة للترحيل والمطابقة. |
| 0050 invoice_issuance_discount_cap | ضبط إصدار الفاتورة وسقف الخصم وهوية المُصدر. |
| 0051 cairo_correction_dates | تواريخ التصحيح بتوقيت القاهرة. |
| 0052 issued_invoice_money_immutable | حماية مبلغ الفاتورة الصادرة ذات إيصال إصدار؛ لا تشمل كل الفواتير التاريخية. |
| 0053 payment_posting_deferrals | إثبات تأجيل قيد إيصال متأخر إلى فترة مفتوحة دون تغيير تاريخ استلامه. |
| 0054 accounting_reason_allowlists | أسباب تصحيح وتأجيل ثابتة ومحددة لكل عملية. |
| 0055 expense_nonpersonal_labels | مسميات مصروف غير شخصية وإخفاء النص التاريخي في القراءة. |
| 0056 issued_invoice_attribution_immutable | حماية فترة/استحقاق الفاتورة وتقييد انتقال الأسرة إلى السجل القانوني الناتج عن الدمج. |
| 0057 deferral_first_open | حراسة أول يوم مؤهل في أول شهر مفتوح للتأجيل. |
| 0058 issued_invoice_created_at_immutable | تثبيت تاريخ إنشاء الفاتورة ذات إيصال الإصدار. |
| 0059 refund_posting_deferrals | إثبات تأجيل قيد المرتجع التاريخي المؤهل؛ A21 غير مؤكد. |
| 0060 payment_allocation_audit_reconciliation | مطابقة التخصيصات مع دليل الإنشاء في سجل التدقيق؛ كشف التغير وليس منع كل تعديل. |
| 0061 deferred_payment_and_posted_invoice_family_immutable | حصر نقل مرجع الأسرة في الإيصالات المؤجلة والفواتير المرحلة في مسار الدمج القانوني. |

| الوحدات | الغرض |
|---|---|
| 0100 progress_reports | تقارير تقدم شهرية وإصدارات ثابتة. |
| 0101 referral_asks | طلبات الترشيح وسجل الأهلية والموافقة. |
| 0102 testimonial_consents | موافقات آراء الأهالي وسحبها. |
| 0103 audience_segments | موافقات تسويق مستقلة وشرائح الجمهور. |
| 0104 ad_analytics | أبعاد ولقطات تحليل الإعلان الوهمي. |
| 0105 assistant_drafts | تاريخ مسودات المتابعة ومراجعتها. |
| 0106 weekly_summary | هوية الأسبوع الوهمي وسجل الإفصاح والملخص. |
| 0107 priority_suggestions | تاريخ تقييمات الأولوية وسياسة كل نسخة. |
| 0108 reschedule_warnings | إنذار تكرار تغيير المواعيد؛ وحدة assistant، محلي وبيانات وهمية. |
| 0109 absence_warnings | إنذار الغياب المتتالي لكل اشتراك؛ وحدة assistant، محلي وبيانات وهمية. |
| 0110 satisfaction_followups | متابعة رضا المشترك الجديد؛ وحدة assistant، محلي وبيانات وهمية. |

## 4. الإعدادات المؤقتة التي تحتاج تأكيد المالك
كل القيم التالية موثقة في المصادر كتجريبية: **agreed by engineer and ChatGPT, unconfirmed by owner**؛ لا تعني قيم قاعدة الإنتاج. بعضها منفذ للقراءة فقط وبعضها تصميم. لا يُسمح بتعديل حدود الأمان كإعداد عادي. Core يملك كتابة الإعدادات؛ لا توجد شاشة إدارة كاملة لكل المفاتيح. نطاقات القرار الأصلية التي لا تتطلب موافقة رسمية تظل للعلم والمراجعة، ولا تتحول إلى متطلبات اعتماد جديدة.

### 4.1 السجل المركزي والمال
| المفتاح | الافتراضي؛ الحدود الموثقة |
|---|---|
| finance.overdue_grace_days | 7 أيام؛ 0–30، تاريخ الاستحقاق وأيام المهلة مشمولة. |
| finance.future_skew_minutes | 5 دقائق؛ 0–5. |
| finance.backdate_days_sales | 7 أيام؛ 0–30، استثناء المالك/الإدارة البشريين. |
| finance.max_allocations | 10 فواتير؛ 1–50، مفتاح الدفع دائم. |
| payment.request_reminder_hours | 24؛ 1–168. |
| payment.request_escalation_days | 3؛ 1–30. |
| payment.request_late_review_days | 7؛ 1–90، ترتيب زمني صارم؛ لا رفض تلقائي. |
| academic.capacity_block_percent | 100%؛ 1–100، حد الحجز الدقيق غير مربوط بالكامل. |
| subscription.retry_key_retention_hours | 24؛ 1–168، التنفيذ النهائي معلق. |
| notifications.quiet_hours_start / end | 21:00 / 08:00 محليًا؛ 0–23، التساوي مرفوض. |
| notifications.max_send_attempts | 5؛ 1–5. |
| notifications.retry_backoff_base_minutes | 5؛ 1–60، سقف التأخير 60 دقيقة. |
| notifications.trial_reminder_24h_lead_hours / notifications.trial_reminder_1h_lead_hours | 24 / 1 ساعة؛ كل منهما 1–168، الأطول أكبر. |
| finance.invoice_discount_cap_bps | 2000 = 20% للإدارة؛ 0–10000. **قيمة تصميم، غير منفذة على هذا الفرع.** |
| finance.invoice_discount_owner_cap_bps | 10000 = 100% للمالك عند غياب الإعداد؛ نفس الحدود، وإجمالي الفاتورة موجب. **قيمة تصميم، غير منفذة على هذا الفرع.** |
| finance.credit_note_reason_codes | correction, service_cancelled, other. **قيمة تصميم، غير منفذة على هذا الفرع.** |
| finance.refunds_enabled | false؛ المقترح إغلاق المرتجعات افتراضيًا. **قيمة تصميم، غير منفذة على هذا الفرع.** |
| finance.ad_spend_category_code | ads؛ يجب أن يكون تصنيف مصروف نشطًا. |
| payment.methods | قائمة أسماء قابلة للتعديل مقترحة؛ لا قائمة حقيقية معتمدة. |

إعدادات مالية من الكتالوج وليست مفاتيح عامة: كل أنواع الترحيل seeded inactive، الحسابات والتصنيفات والتسوية الفعلية غير معتمدة. لا تغيير تلقائي للتاريخ المالي. أسباب رفض الطلب الثمانية: اختلاف المبلغ، عدم الإثبات، حساب استقبال خاطئ، تكرار، معاملة غير موجودة/لم تصل، عملة خاطئة، بيانات ناقصة، أخرى (ملاحظة لازمة). المرتجع: duplicate_payment / service_cancelled / other. أسباب 0054 وتصنيفات 0055 قوائم ثابتة في المهاجرات والخدمات، وليست إعدادات قابلة للتحرير الآن؛ اعتمادها A20/P01 معلق.

### 4.2 تشغيل الأكاديمية والإشعارات
| البند | الوضع المؤقت |
|---|---|
| حجز مكان عند الإيقاف | 30 يومًا؛ تنبيه يوم 23. |
| تنبيه سعة المدرس | teachers.capacity_warn_percent = 90%؛ المنع المقصود عند 100% إلا مالك/إدارة بسبب مسجل. |
| توليد الحصص | 14 يومًا للأمام، سقف 60 يومًا. |
| رابط جروب التجربة | 12 ساعة من الحجز، وبحد أقصى قبل التجربة بـ60 دقيقة؛ إذا تأخر تصبح المهمة فورية. |
| تعيين المهمة | مسؤول الكارت النشط غير المدرس ثم المنسق المحدد ثم دور coordinator؛ لا مستخدم افتراضي حقيقي محدد. |
| تذكير الموظف بالتجربة | 24 ساعة وساعة؛ مهمة العرض بنهاية يوم التجربة بالقاهرة. |
| المتابعة المقترحة | 1/3/7/14/30 يومًا؛ رضا بعد أسبوعين؛ 3 تغييرات من الأسرة في 30 يومًا تعتبر كثيرة في مقترح الخارطة. |
| تحذير عينة صغيرة للتقرير التجاري | أقل من 20؛ ليس قاعدة خصوصية. |
| التذكيرات الخارجية | fake فقط، live_sending_enabled=false؛ ar/en بلا لغة بديلة، قناة صريحة واحدة بلا إرسال بديل؛ لا سماح بالتخطيط المتأخر. |
| تشغيل مخطط التذكيرات | نافذة 15 دقيقة، دورة مقترحة كل 5 دقائق، حد الدفعة 25، حجز عمل دقيقتين؛ إلغاء المحاولة داخل الهدوء. |
| إعادة حجز بنفس البداية | لا تذكير جديد حتى إن لم يوجد القديم؛ تغيير البداية يسمح بتخطيط جديد. |
| سياسة AI-A0 | معطل، أسماء أولى فقط كحد أقصى في المعمارية، الهاتف والإيميل والملاحظات والأسرار ممنوعة؛ الأعداد/الساعات/الإيرادات وأداء وأجور الموظفين مجمعة فقط؛ حد 5 وحدات خصوصية مميزة، لا تداخل غير مطابق. |
| حد Workers AI المعماري | 10,000 neurons يوميًا؛ لا محرك خارجي يعمل الآن، ولا fallback مدفوع. |

### 4.3 إعدادات الوحدات الجديدة (module-local)
| المفتاح | الافتراضي؛ الحدود أو المعنى |
|---|---|
| academic.progress_report_fill_days | 7؛ 1–28، آخر أيام الشهر بالقاهرة. |
| academic.progress_report_send_days | 5؛ 1–28، بداية الشهر التالي؛ تصعيد أول يوم بعد المهلة. |
| academic.progress_report_format | text_and_pdf؛ text / pdf / text_and_pdf؛ PDF الحقيقي غير مبني. |
| academic.progress_report_corrections | enabled؛ التصحيح لا يتجاوز الاعتماد أو التاريخ. |
| academic.referral_min_rating | 4؛ 1–5. |
| academic.referral_cooldown_days | 90؛ 1–365 يومًا منقضيًا. |
| academic.referral_surah_trigger_enabled | true. |
| academic.referral_require_sent_report | true؛ false يوقف الاقتراح الآلي ولا يتجاوز إرسال التقرير المعتمد. |
| crm_sales.referral_require_consent | true؛ false يوقف التواصل التجريبي ولا يتجاوز الموافقة. |
| crm_sales.referral_manual_trigger_enabled | false؛ المسار اليدوي غير مبني. |
| crm_sales.testimonial_methods | whatsapp, form؛ المكالمة معطلة. |
| crm_sales.testimonial_max_chars | 1000؛ 1–4000 Unicode code points. |
| crm_sales.testimonial_reject_identifiers | true؛ كشف محافظ للمعرفات المحتملة، ليس ضمانًا. |
| academic.cohort_min_group_size | 5؛ 5–1000، حد أدنى للأطفال والأسر المميزة معًا. |
| marketing.audience_min_group_size | 20؛ 20–10000. |
| marketing.analytics_min_group_size | 20؛ 20–10000. |
| assistant.daily_draft_limit | 50؛ 1–200. |
| assistant.draft_retention_days | 90؛ 1–365. |
| assistant.draft_review_roles | owner, admin؛ مجموعة فرعية من الدورين. |
| assistant.draft_languages | ar, en؛ مجموعة فرعية من اللغتين. |
| assistant.weekly_enabled | false؛ محلي فقط. |
| assistant.weekly_min_group_size | 20؛ 20–10000. |
| assistant.weekly_daily_limit | 10؛ 1–50. |
| assistant.weekly_retention_days | 90؛ 1–365. |
| assistant.weekly_start_day | monday؛ monday/sunday، القاهرة. |
| assistant.weekly_review_roles | owner, admin؛ مجموعة فرعية من الدورين. |
| assistant.weekly_languages | ar, en؛ مجموعة فرعية من اللغتين. |
| assistant.priority_enabled | false؛ محلي فقط. |
| assistant.priority_initial_score | 30؛ 0–100. |
| assistant.priority_warm_threshold | 35؛ 1–99. |
| assistant.priority_hot_threshold | 70؛ أعلى من Warm وحتى 100. |
| assistant.priority_signal_weights | schedule_confirmed +40, trial_requested +30, price_inquiry +15, quick_response +10, followup_unanswered -20, price_objection -10, interest_declined -40؛ موجب 1–100 وسالب -100 إلى -1. |
| assistant.priority_daily_limit | 50؛ 1–200. |
| assistant.priority_validity_days | 7؛ 1–30. |
| assistant.priority_retention_days | 90؛ 1–365 ولا تقل عن الصلاحية. |
| assistant.priority_review_roles | owner, admin؛ مجموعة فرعية من الدورين. |

الرفض/opt-out لا يمكن تجاوزه بالأوزان. الاختلاف بين الإشارات يحتاج مراجعة بلا درجة. مسودات المتابعة والملخص والأولوية لا تُرسل ولا تنفذ تغييرات العملاء. حد عدد المراجعات التقني في journal ليس موافقة تجارية. انتهاء صلاحية العرض لا يحذف التاريخ أو معرفات الموظفين؛ سياسة الاحتفاظ القانونية والفصل بين المهام معلقة. لا تشمل هذه القائمة قيم أسر أو أسعار حقيقية أو overrides في قاعدة بيانات لم تُفحص.

## 5. قرارات المالك المفتوحة (فهرس مختصر)
مصدر حصر القرارات هو [OWNER-DECISIONS.md على accounting-fixes@a2b734e](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/a2b734e3b92527275e231a98716f49d0a237029b/docs/OWNER-DECISIONS.md)، وتفاصيل الفروع الأخرى في handoffs. OWNER-DECISIONS سجل قرارات غير مؤكدة، وليس مرجعًا ثبت اعتماد المالك له أو دليلًا على موافقات سابقة. كل بند يحتاج تأكيدًا في نطاقه، ولا تُعد الإشارات لموافقات تاريخية إثباتًا لاعتمادها. ليس هذا سجل اعتماد بديل. عند اتخاذ قرار يُسجل ID والقيمة والنطاق والبيئة والمالك والتاريخ والدليل ومراجعة المختص حيث تلزم.

### 5.1 الفوترة والتجارة
| ID | المطلوب حسمه |
|---|---|
| B01 | الأسعار الفعلية لكل باقة ومَن يعتمدها وتاريخ الاعتماد. |
| B02 | من يصدر الفاتورة وصلاحية الإصدار. |
| B03 | دورة الفوترة وتغطية الفاتورة والاستحقاق والاشتراكات المؤهلة والتجزئة والعملات. |
| B04 | مهلة التأخير وتوقيت احتسابها. |
| B05 | خصم الأخوات وسائر الخصومات ونسبها أو قيمتها وأهلية وموافقة الخصم. |
| B06–B07 | سقف خصم الإدارة وسقف المالك الرقمي. |
| B08 | تقريب الخصومات وتوزيعها على بنود الفاتورة. |
| B09 | سياسة الأسبوع الخامس. |
| B10 | وسائل الدفع والتحصيل الدوري أو اليدوي وإثباته. |
| B11 | التعامل مع الاشتراك التاريخي صفر السعر ومراجعته. |
| B12–B13 | السماح بالتاريخ السابق والتفاوت المستقبلي للدفعة. |
| B14 | أدوار المال، دور المحاسب، وهل يبقى التسجيل المباشر للإدارة أم طلبات فقط. |
| B15 | أسباب رفض الدفع والملاحظات المسموح بها. |
| B16 | مواعيد مراجعة طلب الدفع والتصعيد. |
| B17 | عدد الفواتير المسموح بتخصيص الدفعة لها. |
| B18 | السماح بالمبالغ الزائدة أو الدفعات المقدمة الحرة. |
| B19 | المرتجع: من يطلب ويوافق، الأسباب والصلاحية والإلغاء وإثبات التنفيذ. |
| B20 | أثر المرتجع على الفاتورة والرصيد والتحويل. |
| B21–B22 | أسباب الإشعار الدائن وكيف يقلل الدين وينشئ رصيدًا. |
| B23 | متى تعكس دفعة، والأسباب المسموحة. |
| B24 | صرف الرصيد الدائن أو إعادته. |
| B25 | إلغاء أو عكس أو استبدال الفاتورة. |
| B26 | سعر الصرف وسياسة العملات للمحاسبة والتسويق. |

### 5.2 المحاسبة
| ID | المطلوب حسمه |
|---|---|
| A01 | دليل الحسابات وتصنيفات الإيراد والمصروف. |
| A02 | توقيت الاعتراف بإيراد التعليم (فاتورة أم تقديم الخدمة)، وفصل النقدي والاستحقاقي. |
| A03 | حسابات التسوية الحقيقية للقبض والرد والصرف. |
| A04 | تاريخ إثبات الإيصال والمرتجع. |
| A05 | تفعيل أنواع الترحيل كل نوع منفصلًا بعد المطابقة. |
| A06 | حماية كل الحقائق المالية القديمة من التعديل والحذف والاستبدال، وتصحيحها بسجلات جديدة واحتفاظ قانوني. |
| A07 | ضوابط إغلاق وإعادة فتح الفترة والمراجعة قبل الإغلاق. |
| A08 | تأجيل المستندات المتأخرة من الشهور المغلقة. |
| A09 | تبني السجلات القديمة وتصحيح الأخطاء بعد الإغلاق. |
| A10–A12 | تصنيفات المصروف ومن يديرها، الاعتراف والتسوية، تصحيح المصروف المدفوع والمرتجع. |
| A13 | حساب أجور المدرسين: سعر الساعة/ثابت، المادة والمدة والتجارب والغياب والتعويض والعملات وتاريخ السعر. |
| A14–A15 | فترة الأجر وأهليته ومنع التداخل وتسويته وتصحيحه بعد الدفع. |
| A16–A17 | تعريف التقارير المالية وتفاصيلها وحجم العمل المسموح وخطة المطابقة. |
| A18 | اعتماد مستقل من محاسب وقانوني قبل تشغيل المال. |
| A19 | إيصال حقيقي بتوقيت فترة مغلقة: المقترح إثباته وتسجيل قيده في أول فترة مفتوحة مؤهلة مع دليل؛ قرار محاسبي غير معتمد. |
| A20 | اعتماد أسباب التصحيح والتأجيل الثابتة (0054). |
| A21 | سياسة تأجيل قيد المرتجع التاريخي من فترة مغلقة (0059)؛ اتفاق تقني فقط، غير مؤكد من المالك ويحتاج مراجعة محاسب. |

### 5.3 الخصوصية والأمان
| ID | المطلوب حسمه |
|---|---|
| P01 | مسميات المصروفات والمستفيد والإثبات غير الشخصي، والنص القديم (0055). |
| P02 | نقل مرجع الأسرة في المال بعد الدمج، دون تغيير الحقائق. |
| P03 | احتفاظ ومحو هوية المدرس والأجور والسجل والنسخ الاحتياطية. |
| P04 | من يقرأ ملاحظات الحصص والتعارضات والاشتراكات. |
| P05–P06 | إتاحة أجور المدرس لنفسه، وأدوار المال ومنع الرموز الآلية من كتابة المال. |
| P07 | ظهور أرقام أولياء الأمور للمدرسين وخصوصية جروبات التجارب. |
| P08–P09 | محو الأسر، الاحتفاظ المالي، النصوص الحرة في السجلات والأحداث والمهام والأخطاء. |
| P10–P11 | آراء الأهالي وصور/صوت الأطفال، الإثبات والسحب، الإشعار والموافقة والأساس القانوني والنقل والاحتفاظ. |
| P12 | سلامة الدخول والـ 2FA والقفل بعد قياس الأداء ومخاطر قفل حساب المالك. |
| P13 | من يعدل الإعدادات الحساسة وكيف يُعتمد التغيير. |
| P14 | الاسترجاع والنسخ الاحتياطي وجهة أي export. |
| P15 | الاستيراد التاريخي الحقيقي ومن يطلع عليه. |

**P1–P3 (إضافة مراجعة الخصوصية، ليست نفس IDs المحاسبية P01–P03):** P1 ملاحظات تحريك المرحلة، P2 خطة المدرس في تقرير التجربة، P3 إيميل الوالد وملاحظات الأسرة/الطفل والاعتراض وإجابات التأهيل. يجب تحديد الدور والنطاق لكل حقل وإخفاؤه من HTTP/API وليس الواجهة فقط؛ المقترح مالك/إدارة، المدرس المكلف لخطة تجربته حسب الموافقة، ومنع التسويق، والمبيعات/التنسيق حسب حاجة صريحة. [المصدر](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/149617cbdd165a5f998be436e5379b256efa16b2/docs/OWNER-DECISIONS.md).

### 5.4 الإعلانات والتكامل
| ID | المطلوب حسمه |
|---|---|
| OWN-M01–02 | الإدخال اليومي للحسابين والمبلغ الفعلي المحمل، من يدخل ويعدل المصروف. |
| OWN-M03 | تصنيف الإعلان وحساب الالتزام وموعد الاعتراف. |
| OWN-M04–05 | هويات حسابات الإعلان، بداية المزامنة وتوقيت التقرير ونقل البيانات ومراقبة الأيام الناقصة والتعديلات. |
| OWN-M06 | الإسناد لأول إعلان أو الأخير. |
| OWN-M07 | الرقم الرسمي، WhatsApp/Coexistence/respond.io أو البديل، Meta CAPI مباشر أو عبر الخدمة. |
| OWN-M08 | بوابة الدفع: مراجعة بشرية مؤقتًا (A)، عدم تفعيل B الآلي، المزود والرسوم والعملات والتسوية والاسترداد. |
| OWN-M09 | أي تكلفة أو بطاقة؛ ممنوعة إلى أن يصدر قرار صريح. |

### 5.5 التشغيل
| ID | المطلوب حسمه |
|---|---|
| O01–O02 | الفريق والدوام والأدوار، من يحجز ويوزع التجارب ومن يتابع قبل/بعد الاشتراك. |
| O03 | المرحلة الباقية عند دمج كارتين. |
| O04 | مدة وأهلية التجربة وتكرارها أو إعادة حجز no-show ومن يوافق. |
| O05–O06 | مهلة رابط الجروب وبديل المسؤول وتعيين المهام. |
| O07 | مدة حفظ المكان عند التوقف ويوم التنبيه. |
| O08 | تنبيه ومنع سعة المدرس والاستثناء بسبب مسجل. |
| O09–O10 | أفق توليد الحصص والاحتفاظ بمفاتيح إعادة المحاولة. |
| O11–O12 | قياس التوقف بالطلاب أو الساعات، التحويل لأول دفعة فقط، صلاحية رؤية الفريق. |
| O13 | رمضان والإجازات والتعويض والفوترة وبديل المدرس. |
| O14 | مكافأة الترشيح وعرض رمضان. |
| O15 | محتوى تقرير التقدم وتوقيته وشكله. |
| O16 | حدود المتابعة والترشيح والتقييم وتغيير المواعيد. |
| O17 | مسميات التشغيل والتأهيل وأسباب التوقف ومطابقة القديم إذا وُجد. |
| O18 | تحذير العينة الصغيرة في التقرير التجاري. |

### 5.6 الإشعارات والذكاء الاصطناعي
| ID | المطلوب حسمه |
|---|---|
| N01–N02 | ساعات الهدوء بتوقيت الأسرة وتذكيرات التجربة. |
| N03–N04 | محاولات التوصيل وفاصل إعادة المحاولة. |
| N05–N06 | تأخير التذكير بعد عطل، لغة بديلة، إعادة الحجز بنفس الوقت والقناة والتصعيد. |
| N07–N08 | المزود والقوالب، الموافقة وopt-out ونافذة الاتصال والتفعيل وتكلفة الحساب الفعلية. |
| N09–N10 | مصفوفة حقول AI، خصوصية العاملين، الحد الأدنى والإفصاح التراكمي. |
| N11–N12 | المزود والموديل والحد المجاني وشروط المعالجة القانونية والاحتفاظ بالسؤال والناتج والسجل ومن يقرأها. |

### 5.7 أسئلة إضافية من handoffs الوحدات (لا نختلق IDs أو موافقات)
- **تقدم الطلاب:** الحقول، طبعة المصحف والتحقق من الآيات، اللغة والتقييم والمستوى، التقارير القديمة للموقوفين، مهلة اللحاق، تعيين وتصعيد مهمة المدرس، شكل PDF/رسالة، أسباب التصحيح والاحتفاظ.
- **الترشيح:** حد التقييم والمدة، تحقق التقرير الحالي وقراءة مالية موثوقة، معنى الأهلية والتأخير ونتائج الطلب القديمة، موافقة مستقلة ودليلها وقناة الاتصال، دمج الأسرة وإعادة الموافقة، التصعيد، الحوافز الفعلية وسياسة صرفها (خارج التنفيذ).
- **آراء الأهالي:** نص الموافقة ووسيلة الإثبات وصلاحيته، قبول المكالمة من عدمه، اقتباس واحد لكل نطاق، أدوار التسويق والمبيعات، إخفاء المعرفات، إعادة الموافقة بعد الدمج، سحب النشر الخارجي، صور/صوت/فيديو الأطفال (غير مبني).
- **تقارير المدرسين والأفواج:** roster نشط فقط أم لا، الشهر المرجعي والبديل وتعريف الحضور والتقييم والإكمال وأساس أول اشتراك، الحد الأدنى والنطاق والمقارنات ومن يشارك التقرير، رؤية المنسق والمبيعات.
- **شرائح الجمهور:** موافقة تسويق مستقلة، إثبات وانتهاء/تغيير وسيلة الاتصال، نطاقات الصلاحية، تعريف العميل الدافع المؤكد (مؤجل)، منع كل +1 والأرقام المختلطة كتوسعة داخلية غير مؤكدة، معايير الفلاتر والحد الأدنى والحجب والتصدير الحقيقي.
- **تحليل الإعلان:** تعريف الشهر والعملات وأساس التكلفة charged/spend، الإسناد والتوفيق بين المنصة والأكاديمية ومصدر العائلات المؤهلة والدافعة، حد الإفصاح والفروق الصغيرة، خطر الاستنتاج عبر الزمن والتقارير؛ لا تحويل للعملات.
- **مسودات المتابعة:** القوالب واللغات، الحد اليومي والاحتفاظ وصلاحيات المراجعة، هل المالك/الإدارة يراجع مسودته بنفسه؟ لا فصل مهام حاليًا؛ معرفات الموظفين تظل في سجل append-only بلا آلية محو.
- **الملخص الأسبوعي:** تعريف المؤشرات كأفواج أو أحداث حقيقية، التقويم والحد الأدنى والحجب واللغات والحد اليومي ومدة العرض، الأدوار والمراجعة الذاتية، مدة حفظ سجل الإفصاح والموظفين وقواعد الخصوصية عبر التقارير.
- **الأولوية:** الأوزان والعتبات ومصادر الإشارات وتفسير التناقض وأهلية ورفض التواصل، مدة الصلاحية والاحتفاظ والحد اليومي والمراجعين والفصل بين المهام، أثر تعديل/استعادة إعدادات السياسة على اعتماد نسخة سابقة. لا تغيير فعلي لأولوية العميل ولا كتابة في families في pilot.

بنود وردت في الريبو بصيغة قرارات سابقة، ولم يُتحقق من اعتماد المالك لأي منها:
- الباقات الاثنتا عشرة: **مذكور في الريبو، غير متحقق منه**.
- مفاتيح التوقف (stop keys): **مذكور في الريبو، غير متحقق منه**.
- أدوار إدارة المدرسين والإتاحة: **مذكور في الريبو، غير متحقق منه**.
- وصول المبيعات للتجارب لكل الأسر لحين توسيع الفريق: **مذكور في الريبو، غير متحقق منه**.
- صلاحية خصم المالك المستقلة (ولا رقم السقف): **مذكور في الريبو، غير متحقق منه**.
- تسجيل مباشر بشري للمالك/الإدارة فقط: **مذكور في الريبو، غير متحقق منه**.
- منع الدفع مقابل خدمة حتى قرار: قيد المشروع الحالي؛ لا يُعد توثيقه إثباتًا مستقلًا لموافقة تاريخية.
- AUD-011 pagination وAUD-010 نطاق الاستثناء التقني: **قرار تقني مقترح، غير مؤكد من المالك**. لا تُرفع أي حماية تقنية نتيجة عدم التحقق من الموافقات.
 Q17/Q19/Q20/Q26/Q29 أعمال تقنية/أمان وليست اختيارات لتخفيف الحماية. لا اعتماد قانوني أو مالي جديد هنا.

### Evidence for reports-14 (separate branch)
Reports-14 was created from reports-13@6a86bfb (not from the later reports-13 head); FB-009/010 and review notes were ported from 60aa997 in 40b994b without a merge or rebase. The backlog regression test file is identical across these branches. The independent reviewer reported 1454 passed and both mutations killed on reports-13@60aa997; this is not a mutation run on reports-14. Engineer reported reports-14@40b994b: assistant-trial-recovery 9 passed, chunk 1 = 365 passed, and one TS2345 error in test/assistant-trial-recovery.test.ts:45. Literal status correction only at 5a44970; GitHub Actions run 45958261077, job 140369700473, npm run typecheck step completed successfully (exit success, zero errors). No fresh full-suite result asserted for the corrected head.

## 6. المطلوب قبل أي تشغيل حقيقي
1. **التكامل:** Claude Code يراجع الـ diff والتسلسل، ويدمج الفروع المختارة بدون تكرار migrations أو الاختبارات المشتركة، ويكمل العقد والصلاحيات والـ routes والـ dispatcher والمهام والواجهات. خاصة مسار تعيين مهمة المدرس، التذكيرات وQ15، إصدار الفواتير والمحاسبة، و`family.prioritySuggested` (Families وحدها تكتب الاقتراح؛ الأولوية الفعلية بإجراء بشري منفصل). أي service محلية ليست route جاهزة. توحيد OWNER-DECISIONS والإضافات عبر الفروع.
2. **المال:** لا تفعيل للترحيل أو المرتجع أو تحصيل آلي قبل الموافقة والمطابقة. A06 باقٍ: تخصيصات الدفع العادية ليست append-only بالكامل؛ delete/reinsert/replace أو تعديل حقائق أخرى قد يبقى ممكنًا. 0052/0056 لا تشمل كل الفواتير التاريخية بلا إيصال إصدار. 0053 دليل التأجيل لا يحمي كل التخصيصات، والسياسة A19 تحتاج محاسبًا. اعتماد A20/P01 على أسباب ومسميات جديدة لا يمحو النص القديم، و0056 التحقق النهائي غير مثبت في المرجع المقروء. متابعة AUD-011b (صفحات سجل الـ audit نفسه واستمرار مهمة محو كبيرة)، وحدود التقارير، تصحيح المصروف/الأجر المدفوع، رصيد العكس والمرتجع، اعتماد الدليل وحسابات التسوية ومطابقة البنك. تحديث R2 على a2b734e: 0057–0061 موجودة، وتشمل حراسة التأجيل وتاريخ الإصدار وتأجيل المرتجع ومطابقة دليل التخصيص وحراسة نسب الدمج. هذا تحديث لحصر التنفيذ من handoff، وليس إثباتًا لتشغيل الاختبارات؛ ما زالت حدود A06/P02 قائمة، و0060 كشف للتغير لا حماية كاملة من التعديل. عدم اعتبار تقرير خالٍ من الأخطاء إثباتًا مستقلًا للمحاسبة.
3. **الخصوصية:** إصلاح حقول HTTP المذكورة في P1–P3 وP04، التحقق من دمج ومحو الأسر وحذف البيانات غير اللازمة في جميع المخازن والسجلات والنسخ، سياسات المدرس والطفل والموظف. لا ضمان أن threshold وحده يجعل البيانات مجهولة؛ تحتاج التقارير والـ AI إلى سجل إفصاح تراكمي موثوق، منع طرح ومقارنة الإفصاحات عبر الأوقات والأدوار، إسقاط حقول قبل المحرك، ومراجعة قانونية مستقلة. لا أسماء أو نصوص أطفال خام في AI.
4. **التشغيل الخارجي:** لا إرسال حقيقي من التجارب. اعتماد رقم وقناة وموافقة وغرض وقوالب ومزود، التحقق من توقيع الرسائل والتكرار والنوافذ ورفض التواصل وإعادة الفحص، وإثبات قبول مزود دائم واسترداد آمن. +1 التسويقي محجوب داخليًا كتوسع غير معتمد؛ لا تحايل. لا ربط Meta أو مزود دفع أو AI قبل التأكد من سياسة الحساب والتكلفة والسرية والقانون. لا R2 أو مدفوعات خدمات.
5. **المحاكاة:** F موثقة في فرعها؛ SIM-F-054/055 حقول ملاحظات مكشوفة، SIM-F-059 حد سعة 100%، F4/SIM-F-041 خطر إصدار في نفس اللحظة (مراجعة فقط)، SIM-F-035/036 توصيل المهام الدائم، SIM-F-022/023 فجوات المرتجع والفاتورة على فرع F. SIM-FIN-009 ظهر في المحاكاة المالية القديمة، وله إصلاح A19 على مسار المحاسبة لا يثبت نجاح النسخة المدمجة. فحص هذه الفجوات على الكود النهائي وعدم اعتبار نتائج expected failures نجاحًا وظيفيًا.
6. **التحقق قبل الإنتاج:** أعد typecheck، كل اختبارات worker وsrc، الواجهة وsimulation وCI على SHA موحد، تحقق من عدم وجود فشل متوقع مفتوح لمسار التشغيل. اختبار استرجاع D1 في staging منفصل، قياس الحدود والضغط والميزانية، تجارب صلاحيات فعلية من API/UI، ومطابقة الفواتير والأرصدة والساعات من مصادر موثوقة. خطة انتقال بيانات وأمان واعتماد صريح ومراجعة بشرية من محاسب ومحامٍ قبل استخدام بيانات أو أموال حقيقية. أي ميزة غير مربوطة تظل معطلة.

## 7. المصادر وحدود الملخص
- [CLAUDE.md](../CLAUDE.md) §14–15 و[TASKS.md](../TASKS.md)، [DECISIONS.md](DECISIONS.md) (تاريخ القرارات) و[INTEGRATION-HANDOFF.md](INTEGRATION-HANDOFF.md) (تتبع التنفيذ)، [PAYMENT-GATEWAY-EXTENSION.md](PAYMENT-GATEWAY-EXTENSION.md)، [config registry](../src/config/registry.ts).
- [OWNER-DECISIONS.md](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/141d063668990b13c6aa8ba8a479b847f436314d/docs/OWNER-DECISIONS.md)، [ACCOUNTING-RUNBOOK.md](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/141d063668990b13c6aa8ba8a479b847f436314d/docs/ACCOUNTING-RUNBOOK.md)، [Accounting handoff](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/141d063668990b13c6aa8ba8a479b847f436314d/docs/INTEGRATION-HANDOFF.md) والمهاجرات 0044–0056 على نفس المرجع (لقطة الإعداد). تحديث المراجعة: [سجل القرارات غير المؤكدة](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/a2b734e3b92527275e231a98716f49d0a237029b/docs/OWNER-DECISIONS.md) و[Accounting handoff حتى 0061](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/a2b734e3b92527275e231a98716f49d0a237029b/docs/INTEGRATION-HANDOFF.md).
- [F simulation summary](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/2c3f1cc1ee9db11e30dfca9c106d7564848a452e/docs/SIMULATION-SUMMARY.md)، [Finance simulation](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/3624cf44de0b4d12c31bca6cc33d5824a15d24d8/docs/FINANCE-SIMULATION-REPORT.md).
- [Progress](PROGRESS-REPORTS-HANDOFF.md)، [Referral](REFERRAL-ASKS-HANDOFF.md)، [Testimonial](TESTIMONIAL-CONSENTS-HANDOFF.md)، [Teacher & cohort](TEACHER-COHORT-REPORTS-HANDOFF.md)، [Audience](AUDIENCE-SEGMENTATION-HANDOFF.md)، [Ad analytics](AD-ANALYTICS-HANDOFF.md)، [Drafts](ASSISTANT-DRAFTS-HANDOFF.md)، [Weekly](WEEKLY-SUMMARY-HANDOFF.md)، [Priority](PRIORITY-SUGGESTIONS-HANDOFF.md).
- هذه لقطة مستندات وفروع وليست تدقيقًا لكل سطر كود أو فحصًا لبيئة حية أو حصرًا لأي إعداد مستقبلي غير موثق. القيم الفعلية وأحدث نتائج التحقق على الفروع المستقلة يجب أن يؤكدها أصحابها؛ لم ينفذ ChatGPT الاختبارات. صيغة التقارير `worker N incl. src unit tests` مع SHA، ولا نثبت عدد اختبارات داخل هذا الملخص.

**الخلاصة:** يوجد أساس قوي للتجربة المعزولة، لكن لا توجد موافقة على الاستخدام الحقيقي بعد. الأولوية للقرارات المالية والقانونية والخصوصية وتوحيد التكامل، ثم اختبار النسخة المجمعة واعتماد المالك.
