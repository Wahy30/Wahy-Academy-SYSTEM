# Wahy Academy — pilot status

**Delegation attribution — unverified:** the retained wording `delegated by Ahmed, the user` is an unverified attribution, not evidence of a historical delegation, legal ownership, authorization or owner approval. Review evidence is separate and scoped to the actual run/review and SHA, or explicitly unknown SHA.

Proposal-label delta from `pilot/docs-label-unify-2` (`b2bc4725f652ba3cda7a92e5e0c746298fa1e431`), reconciled on the current documentation line: the label does not imply a review; record review evidence only where it exists, with the reviewed part/scope and exact SHA (or explicitly unknown SHA). Historical verdicts, pending/unverified attribution, owner decisions and newer evidence are preserved; no Git merge or runtime change.

**27 November 2026 — docs-refresh-5 (head snapshot).** Technical snapshot only. Verification and independent review verdicts are reported by the engineer; ChatGPT did not execute a new verification run. أحمد (المستخدم، ليس مالكا قانونيا) supplied the status update. Every row is a proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner.

Money logic reviewed by ChatGPT only, not an independent human review. Nothing was merged, nothing deployed, and there is no owner approval. Independent review verdicts apply to the exact listed commits and reviewed scope, not to a combined system, legal or financial acceptance, or later revisions.

## docs-refresh-11 — رؤية مؤشرات القرار وتصحيح الإسناد

**اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم؛ التفويض غير محقق)، غير مؤكد من المالك.** أحمد (المستخدم، وليس مالكا قانونيا). «جاهز» يعني توفر المصدر والحساب الأساسي عند اكتمال المدخلات، لا اكتمال API اللوحة أو نجاح release gate أو بيانات الإنتاج.

| المرحلة | المؤشر | الحالة / السبب |
|---|---|---|
| 1 الآن | تكلفة المحادثة | جاهز من ad_spend_daily: الصرف ÷ المحادثات لكل حملة وفترة وعملة، عند اكتمال المدخلات ومقام موجب؛ تجميع اللوحة غير منفذ مثبتًا. |
| 1 الآن | تكلفة العميل المحتمل | جاهز من ad_spend_daily: الصرف ÷ Meta leads بنفس العملة والنطاق؛ لا خلط مع العميل المؤهل أو المدفوع. |
| 1 الآن | تغطية الإسناد | غير متاح: تجميع الأسر المؤهلة canonical ومقام الاكتساب واكتمال الإسناد غير مثبتة. |
| 1 الآن | churn بالساعات | جاهز من hoursReport و/reports/hours بتعريف المصدر، مع فصل erasure ومقام صالح. |
| 1 الآن | churn بالطالب | جاهز من hoursReport و/reports/hours؛ طفل لا أسرة، ومقام صالح. |
| 1 الآن | قمع التجارب | غير متاح كقمع مجمّع للوحة: يلزم تجميع محاولات trials ونتائجها دون تكرار إعادة الحجز. |
| 1 الآن | عدم الحضور | غير متاح: تجميع no_show ÷ (attended + no_show) للمحاولات المحسومة غير مثبت. |
| 1 الآن | التحصيل النقدي ونسبته | غير متاح: تجميع ومصالحة النقد والتخصيصات والمرتجعات غير مكتمل؛ التسويات غير النقدية ليست تحصيلًا. |
| 1 الآن | المتأخرات | غير متاح: يلزم رصيد as-of مجمّع ومصالح للفواتير والاستحقاق والتصحيحات. |
| 2 بعد تثبيت التعريف | CAC | غير متاح: البسط الإعلاني جاهز (إنفاق لكل حملة/شهر/عملة عند اكتمال التغطية)، المقام يحتاج تعريف «العميل» بقرار المالك؛ CAC الكامل يحتاج تكلفة المبيعات أيضًا وفق CLAUDE.md §12. |
| 2 بعد تثبيت التعريف | LTV | غير متاح: يحتاج تاريخًا ناضجًا وتعريف العميل والعمر والتكاليف والمصالحة؛ إشعار دائن يخفض الدين فقط بلا lot ليس نقدًا مسترجعًا. |
| 2 بعد تثبيت التعريف | Payback | غير متاح: يحتاج CAC ومساهمة تراكمية صالحة لنفس الفوج والعملة. |
| 2 بعد تثبيت التعريف | ROI | غير متاح: يحتاج تعريف العائد الصافي والتكاليف والفوج والفترة ومصالحتها. |

مؤشرات المال في اللوحة للـowner/admin فقط؛ لا تغيير لمنح API القائمة وDD-O7 ما زال مفتوحًا بشأن الإعلان التشغيلي والإسناد. الناقص «غير متاح» لا 0؛ الصفر المثبت فقط جائز. لا جمع بين العملات. سعر الصرف معلوماتي فقط للـowner/admin (افتراضي، غير مؤكد من المالك)، ليس مدخلًا للحساب. المرحلة 2 في الرؤية المقترحة تجمع المؤشرات المتقدمة التي كانت في المرحلتين 2 و3، مع بقاء شروط النضج والمصالحة؛ لا تغيير لترتيب TASKS.md أو عقد DTO. التفاصيل: [رؤية المؤشرات](DASHBOARD-PHASE1-CAC-LTV-PAYBACK.md). لا اختبار جديد أو مراجعة بشرية مستقلة أو اعتماد إنتاج.

**تصحيحات S2:** Part 43 = docs-final-3 `9c7552479dde6142d3bdc37dbfa19a7a3d175d97`؛ Part 47 = فحص تعارض final-3 وليس scripts-before-configs؛ تلك الملاحظة تخص Parts 46 و48. عبارة Part 36: 9 ملفات و13 hunk تاريخية؛ الأعداد المنقولة لاحقًا 2 hunk (ملف واحد، final-2 + sim-1) و15 hunk (10 ملفات، label-unify-2 بعد إعادة تشغيل وثائق أسئلة المالك)؛ ليست تنفيذًا جديدًا هنا وSHA تنفيذ scratch غير معروف. جميع الأرقام 59–95 وما يتفرع منها علامات نقل من “reviewer agent run, scratch, relayed via the 010 account”، وليست أرقام أجزاء عيّنها المراجع ولا مراجعة بشرية مستقلة؛ لا اختراع نتائج للأجزاء غير الواردة.

**حدود شجرة الحسابات:** مجموعة ملفات الحسابات الكاملة (فواتير، مصروفات، رواتب، إشعارات دائنة) في `src/modules/billing/` موجودة على `pilot/accounting-fixes` @ `7fd3e74a586b14f28f4b359959e02ccb6a9e553b` و`pilot/accounting-review-11` @ `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`، وليست موجودة كمجموعة كاملة على `pilot/test-release-scripts-2` @ `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1` (يوجد billing أساسي وواجهة credit-note هناك، لا ننفي وجود المجلد نفسه). مقارنة شجرات ملفات مثبتة لا تحقق تكامل أو تشغيل.

**Report series:** S1 is the older series; all reports after Part 25a belong to S2. Relay suffixes are transport labels, not reviewer-assigned part numbers. Input SHA is not the exact scratch execution SHA; use “unknown” when unavailable.

**Report references / S2 index:** Part numbers (including “Parts 40a-c”) identify reports relayed in chat, not repository files; 40a-c, 49a/b, 50a/b, 7a-c, 10, 11, 23, 54a/54b and 55a/55b are relay labels, not numbers assigned by reviewer 011. Do not map S1 numbers to S2. S2 Part 33 screen-dashboard-4 `a8464ef3705e14cc77c2ed2b3c8160d2b7837ef3`; S2 Part 36 docs conflict map (inputs final-2 `60c632955310d0f514c9ef2972fa52fdb2a361ab`, sim-1 `c2368ac6593665fadde88ef8d32951b524f375e0`, label-unify-2 `b2bc4725f652ba3cda7a92e5e0c746298fa1e431`; exact scratch SHA unknown); S2 Part 37 contract-4 `40a64769e5326646dec2bba832862a9ddca6be73` (release web 1/1 red, worker 5/5 red); S2 Part 38 mutants-1 `431e102d647bb94f3a151b6a01c8db289dfcd656` (6/7, M7 survived); S2 Part 41 release-path-1 `f1187f6d6b34bdcd82e5a7ba2c021c0a0f86e155` + mutants-1 `090f030ffe0fa477070e05da0c0187ebec913206` (9 killed + 1 equivalent); S2 Part 42 full default suites, contract-4 `40a64769e5326646dec2bba832862a9ddca6be73` + mutants-1 `090f030ffe0fa477070e05da0c0187ebec913206` (scratch SHA unknown); S2 Part 43 docs-final-3 `9c7552479dde6142d3bdc37dbfa19a7a3d175d97`; S2 Part 44 marketing observations (input `40a64769e5326646dec2bba832862a9ddca6be73` + `090f030ffe0fa477070e05da0c0187ebec913206`; scratch SHA unknown); S2 Part 45 docs-refresh-9 `82fbe094ea4ffb64e2da65f74e353cd4fd0bb77e`; S2 Part 46 mutants-2 `1c604ecfd4da2df53ec478b76958a9b34bdb2e9c`; S2 Part 47 final-3 conflict check `9c7552479dde6142d3bdc37dbfa19a7a3d175d97` (scratch SHA unknown); S2 Part 48 test-release-scripts-2 `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; S2 Part 49 docs-final-4 `f356f28f48ba840d7025900918104cb935284e14`; S2 Part 50 docs-final-5 `97f762169390c25604cfa4159b24353fa33789bb`; S2 Part 51 sales/funnel/lessons probes, test-release-scripts-2 scratch worktree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; S2 Part 54 (one report, relay labels 54a/54b) read-scope observations, 112 calls, input `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; S2 Part 55 (one report, relay labels 55a/55b) write-scope audit, 256 calls, 8 principals x 32 routes, test-release-scripts-2 scratch worktree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; S2 Part 56 docs-final-6 `cb462c57e58642a18627c3a361410cea2cddb274` (scoped documentation findings); S2 Part 58 corrections relayed for docs-final-7 `a565cd338f0001905b9e87206c76e1b74c260ddd` (Part 51/55 worktree pins, Part 44 fixture, report counts and missing status observations). Reviewer observations: reviewer agent run, scratch, relayed via account 010; not a report authored by أحمد (المستخدم، ليس مالكا قانونيا).

## Historical engineer-reported verified pins

| Branch (`pilot/`) | Full commit SHA | Status | Independent review verdict | Decision status |
|---|---|---|---|---|
| accounting-review-3 | `014c4b90fe9ac559b7bda2c20e115e24e66749e4` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| reports-18 | `a23572be2a5a594f11a6f77a972b004565394316` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| reports-19 | `04d9caec46dd312f38d58ad4b326587a55016f2a` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| screen-billing-1 | `c268fdb22879b7cf5a6bbe368d321e68f8045b9e` | verified by the engineer; independent review verdict as noted | no blocker; code read only, no browser check by the reviewer | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| screen-reports-1 | `6d1907addfc6c402a5572b2587fd2ad074f9ca2f` | verified by the engineer; independent review verdict as noted | no blocker; code read only, no browser check by the reviewer | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| accounting-review-4 | `0728e5cfdda23913264e91a241df4faeb5912ca4` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| reports-20 | `2df77dd045aa9cdc8fdb1ed7f75cad89b9eeace9` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| accounting-review-5 | `a80c2be1a5c1761e2ffc50568cfade3ebec1d33a` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| reports-21 | `7b61af06659cf4912ec6d807803a2b1d354cc335` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| reports-22 | `8f3827706439792cdca3473cf47bbff1740c7064` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| accounting-review-6 | `02fcea8a61c3a203c208b5c4d610ba9fd3b5a78d` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| screen-tasks-1 | `8cd0de55bad964b68c3ed0c67b2ec37356121144` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| accounting-review-7 | `ef19c8f471744750b7a4788165bfe5cbd61719d3` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| accounting-review-8 | `92aba5937d21bcfe55fc5a4d940eb442c54b3055` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| screen-funnel-1 | `fa41e9672aafd6f137c17894b23bbc77a8f5aa7d` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| docs-refresh-2 | `b61c2e50b937be9f4e4ca48dd5aefa19c3ca52d0` | verified by the engineer; independent review verdict as noted | no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| polish-1 | `a1be8ebe61e7d94683f8d85c6ea35ae9449224f9` | verified by the engineer; independent review verdict as noted | no blocker; rendering inferred from code, engineer-reported renders only | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| screen-students-2 | `ab99b3104120c74fa5b0781ca7b2d6725b21f227` | verified by the engineer; independent review verdict as noted | no blocker; test gaps closed in polish-2b baa76ef9aa8bcc1dc94ca71155c80adb7d9a8922 | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| accounting-review-9 | `99c7d2aa3d802231bbe205c86bece07e73230267` | verified by the engineer; independent review verdict as noted | no blocker; owner-attribution wording fixed in accounting-review-10, stress file not reproduced by the reviewer | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| accounting-review-10 | `71d69b5c882b208608f27ffa299f5a8f38b46dd9` | verified by the engineer; independent review verdict as noted | no blocker; follow-up done in accounting-review-11 cb78df75066c6f5c4e86beb7d6cebb5a0c878b49 | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| accounting-review-11 | `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` | verified by the engineer; independent review verdict as noted | docs only, no blocker | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| polish-2b | `baa76ef9aa8bcc1dc94ca71155c80adb7d9a8922` | verified by the engineer; independent review verdict as noted | no blocker; 4 minor test gaps closed in polish-2c | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| polish-2c | `249b3823c37cd094b311169c99edb004d01174e5` | verified by the engineer; independent review verdict as noted | no blocker; docs and tests only; based on baa76ef9aa8bcc1dc94ca71155c80adb7d9a8922 | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |
| polish-2d | `6fc2e210a49883aa9431d96d7a1e307e6c340f14` | verified by the engineer; independent review verdict as noted | no blocker; docs only; one INTEGRATION-HANDOFF sentence reworded; based on polish-2c 249b3823c37cd094b311169c99edb004d01174e5 | proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner |

## Round 2 — accounting screens and B3f

أحمد (المستخدم، ليس مالكا قانونيا) supplied the engineer-verified heads below. The verification label is the reported status of the exact pinned commit, not a new run by ChatGPT or a verified integrated result. All entries: proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner. Money logic reviewed by ChatGPT only, not an independent human review.

**Head snapshot — 27 November 2026 (docs-refresh-5).** The ten requested heads were checked against GitHub branch refs on that date. This is a dated snapshot, not a live list: راجع `git ls-remote` / `git ls-remote --heads origin` before integration. Head existence does not establish test results, independent review, merge readiness or owner approval. Earlier pinned verification labels remain historical and do not carry forward to newer heads. All new entries: proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner.

| Branch (`pilot/`) | Pinned full SHA | Base (`pilot/`) / direct parent if different | Type | Verification | Scope / pending |
|---|---|---|---|---|---|
| screen-invoice-1 | `e1e81657f94541b03cd5d432aff2458da459636c` | polish-2d `6fc2e210a49883aa9431d96d7a1e307e6c340f14` (head parent `05cb7127db840de7bdf8d47d595d7a874b9246e5`) | UI / tests / docs | verified by the engineer, 011 review pending | Sales invoice draft lifecycle; server routes and atomic issuance guards pending. |
| screen-expense-2 | `90dd0d132ccc82a78891f226a0928db2e4da7657` | screen-expense-1 `7aab406dbca33db87ce0412c8e601770e5e0337e` | UI / tests / docs | verified by the engineer, 011 review pending | General expense ledger gate corrected; manual ad spend remains owner-role only. Server routes pending at the historical verification point; see separate finance-routes head below. |
| screen-payroll-1 | `47d242a62049eea1e06cf7f8324bfcc23f03f618` | polish-2d `6fc2e210a49883aa9431d96d7a1e307e6c340f14` (head parent `f9102c4bac6e9371a0a849181741013f1ecd2d46`) | UI / tests / docs | verified by the engineer, 011 review pending | Engineer-verified head; independent review identified non-strict period validation. Follow-up screen-payroll-2 requires separate verification. Server routes and dedicated own service pending. |
| screen-credit-note-1 | `476bb82ed1325f90c7461af080f06941676c0a04` | direct parent `9934bb6cf0a36eaef2dc4258f8c9ba7d0f6ed4d0` | UI | GitHub ref checked; engineer test/011 review status not newly verified | Credit correction error handling and mobile states; earlier 9934bb6c is historical. |
| docs-api-requests-2 | `48719200f28b8a22e767dfe928b3b89e9c2290a8` | docs-api-requests-1 `24e97e89df65b34c9f804105e63bed9dbb9b6a2c` | docs | verified by the engineer, 011 review pending | Proposed API integration requirements, not implemented routes. |
| reports-23 | `ff38b092c55c28ce0468131790530d1bf60719c2` | reports-22 `8f3827706439792cdca3473cf47bbff1740c7064` | test | verified by the engineer, 011 review pending | Report sample/month and teacher cursor boundary probes. |
| claude-b3f-1 | `8abde7d49ce87b81c18772fedf68b07499f8b75e` | accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` | backend / tests | verified by the engineer, 011 review pending | Claude Code lease-token job fencing; migration 0062_jobs_lease_token.sql. Separate unmerged branch. |
| b3f-tests-1 | `190852002ddd610a023d0cd79a2260d9a7801263` | claude-b3f-1 `8abde7d49ce87b81c18772fedf68b07499f8b75e` (head parent `6b41d95715b640f9ea8260ccc898de54dec71aa1`) | test | verified by the engineer, 011 review pending | Additional lease-fencing probes including takeover and failure boundaries; no runtime edits in this branch. |
| screen-invoice-2 | `fc719627c5994a840dc24e8e08a46129243f9c15` | direct parent `e1e81657f94541b03cd5d432aff2458da459636c` | UI / tests | GitHub ref checked; engineer test/011 review status not newly verified | Invoice create idempotency and same-attempt recovery. |
| screen-invoice-3 | `6a7746fd00fac48a003e8f5dbdcb286847d846a5` | direct parent `fc719627c5994a840dc24e8e08a46129243f9c15` | UI / tests | GitHub ref checked; engineer test/011 review status not newly verified | Distinguish replay and overlap conflicts; safe exact-message mapping. |
| screen-payroll-2 | `6ae5c86b6c7bd7b3690d3dc8eb81d3aae0ee24cb` | direct parent `47d242a62049eea1e06cf7f8324bfcc23f03f618` | UI / tests / docs | GitHub ref checked; engineer test/011 review status not newly verified | Strict client payroll period; scoped SQL pagination requirement. |
| mig-pins-1 | `af934eb352efa7ebb19c8c0ab8efa413825ab8e8` | direct parent `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` | test | GitHub ref checked; engineer test/011 review status not newly verified | Constraint coverage pins for 0045–0056. |
| mig-pins-2 | `56bd53bec469111be8b34a400e56b2332a992039` | direct parent `af934eb352efa7ebb19c8c0ab8efa413825ab8e8` | test | GitHub ref checked; engineer test/011 review status not newly verified | Additional reason, receipt ID length and payment uniqueness pins. |
| reports-24 | `393e5bf966ab6b6325777d2bbccb16107c3da273` | direct parent `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` | test | GitHub ref checked; engineer test/011 review status not newly verified | Family and subscription detail projection probes. |
| reports-25 | `b84e1517e9d1e930a94c9fdec4c60478b8b888a9` | direct parent `393e5bf966ab6b6325777d2bbccb16107c3da273` | test | GitHub ref checked; engineer test/011 review status not newly verified | Package price projection for non-billing roles. |
| claude-finance-routes-1 | `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e` | direct parent `1bec7d0e7109d4da4809cc56c95012c0a43e602c` | backend / tests | GitHub ref checked; engineer test/011 review status not newly verified | Final supplied finance-routes head; separate branch, no integrated or production verification implied. |

The four accounting screens must still be integrated and verified end to end with the backend. The separate `pilot/claude-finance-routes-1` head is pinned above at `6ffdd1165c7a6a023ddc27fd61f7bbeabdf9326e` (final supplied head, ref verified, not a test or review verdict). The [API requests at 48719200](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/48719200f28b8a22e767dfe928b3b89e9c2290a8/docs/CLAUDE-CODE-API-REQUESTS.md) remain historical proposals. No merge, deployment, source activation or production approval is asserted.

Payroll follow-up (pinned in the table; verification status unchanged): `pilot/screen-payroll-2` at `6ae5c86b6c7bd7b3690d3dc8eb81d3aae0ee24cb`, based on `47d242a62049eea1e06cf7f8324bfcc23f03f618`, adds strict period_end > period_start for create/revise/confirm in the client and UI and documents SQL teacher filtering before pagination. Engineer verification and 011 review pending; backend strict validation was pending at the historical review point; verify against the separately pinned finance-routes head before integration. Historical same-day reads and inclusive overlap between distinct entries remain unchanged.

Historical credit-note pin: `9934bb6cf0a36eaef2dc4258f8c9ba7d0f6ed4d0` was reported engineer-verified, 011 review pending, with atomic preview-token validation and server routes pending at that point. That label does not verify the replacement head.

**B3f status update (separate branches, not an integrated closure):** Earlier B3f expected-failure and P0 notes in this handoff describe the historical unfenced runner. The new backend head introduces migration `0062_jobs_lease_token.sql`, a fresh acquired lease token, commit-time lease assertion and fenced success/failure updates; stale workers must not commit effects or overwrite the winner. The separate test head exercises the lease-fencing boundary. Both heads are verified by the engineer, 011 review pending. Do not claim B3f resolved on the historical accounting head or in an integrated deployment; review the shared jobs runtime, migration ordering, takeover/rollback and integration before closure. No new test counts or independent-review verdicts are inferred.

## reviewer agent run — simulation, merged tip scratch

**اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم)، غير مؤكد من المالك — التفويض غير محقق**

**Evidence attribution:** reviewer agent run, scratch merged tip, relayed via the 010 account. Reported checkout: HEAD (full SHA unavailable) plus staged, uncommitted round-7 web diffs; the sim package does not touch those diffs. This is not a pushed commit or clean-tree verification. The short HEAD did not resolve via the GitHub connector; its full SHA and the staged diff contents are unavailable here. No new execution by ChatGPT, and no results attributed to the documentation commit. تحفظات البلاغ حرفيا:

ملف stress كتشغيل واحد لم ينتهِ (حد زمن الأداة ~115 ث) فنجاح التشغيل الواحد غير مؤكد، وكل اختبار على حدة 13/13 نجح؛ حزمة sim ملفا ملفا: academy 1/1, concurrency 12/12, financial-invariants 8/8, performance 3/3, time 1/1, workflow 1/1, privacy 6 نجاح + 3 expected-fail (فجوات معروفة، تُعامل كمفتوحة)، المجموع 32 نجاح + 3 expected-fail و0 فشل غير متوقع؛ لم يُشغَّل npm run test:sim كأمر واحد، ولم تُشغَّل حزمة web على تلك الشجرة.

| Scope (reviewer agent run) | Result | Remaining gate |
|---|---|---|
| stress — individual tests | 13/13 passed individually | Single-file run did not finish; whole-file result unconfirmed. |
| sim — academy | 1/1 | File-by-file execution only. |
| sim — concurrency | 12/12 | File-by-file execution only. |
| sim — financial-invariants | 8/8 | File-by-file execution only. |
| sim — performance | 3/3 | File-by-file execution only. |
| sim — time | 1/1 | File-by-file execution only. |
| sim — workflow | 1/1 | File-by-file execution only. |
| sim — privacy | 6 passed + 3 expected-fail | Three known gaps remain open; not counted as ordinary passes or resolved issues. |
| sim — file-by-file total | 32 passed + 3 expected-fail; 0 unexpected failures | `npm run test:sim` as one command not run. |
| web suite | NOT RUN on that tree | Integrated web verification remains pending. |

The stress count is separate from the sim total. These are reported scratch-tree observations, not a reproducible pinned integrated verification, blanket 011 review verdict, independent human/accounting approval, or production readiness. Outstanding: reproduce the complete stress file and single-command sim suite on an identified integration revision, address the three open privacy gaps, and run the web suite on that same revision. Historical pinned statuses above remain unchanged. This status update changes documentation only; it does not commit or push the scratch tree, merge branches, deploy, or authorize production.

## Dashboard explicit release gates — 40a64769e5326646dec2bba832862a9ddca6be73

The release-test configs were directly read at `pilot/test-dashboard-contract-4` @ `40a64769e5326646dec2bba832862a9ddca6be73`. Parts 40a–c clarify the execution scope: reviewer agent run, changed web contract test file only, 16/16 passed (reported); the full default worker and web suites were not run in that review. Release suites are expected red today because the proposed dashboard server contract is not implemented. These are reported/expected statuses, not test runs here. Do not count release tests as default-suite successes or weaken/skip them. Explicit commands:

- Web: `npx vitest run --config vitest.web.release.config.ts`
- Worker: `npx vitest run --config vitest.release.config.ts`

Historical Reports follow-up (not implemented on this docs line): add `test:release:web` and `test:release:worker` scripts. S2 Parts 46 and 48 update their status on mutants-2 and test-release-scripts-2 separately below. They are absent from package.json at this branch's inherited code baseline; do not claim their availability or change package.json here. Until Reports supplies and verifies those scripts, the two explicit npx commands above are the reference.

The configs select `src/web/__tests__/dashboard-contract.release.tsx` and `test/dashboard-phase1-release-contract.release.ts` respectively; release verification is a separate mandatory gate before approval. The sim scratch run above did not run the web suite. The separate changed web contract file result (16/16) is not a full default-suite result and is not attributed to the sim tree. No exact execution SHA or raw log for the Parts 40a–c file run was supplied. No CI dispatch, no production readiness.

## Dashboard-line scratch evidence — S2 Parts 41/42/44/46/48

**Evidence boundary:** S2 Parts 42 and 44 are reported reviewer agent runs, scratch, relayed via account 010 on a local merge of `pilot/test-dashboard-contract-4` @ `40a64769e5326646dec2bba832862a9ddca6be73` + `pilot/test-dashboard-mutants-1` @ `090f030ffe0fa477070e05da0c0187ebec913206`. These pins identify the input branches; the merged scratch tree was not a pushed commit. Exact merged-tree SHA/raw logs not supplied; no new execution by this editor. This is dashboard-line evidence only, not the finance integration tree.

### S2 Part 42 — dashboard-line default suites (reported literally)

| Suite | Files | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| web | 64 | 1761 | 0 | 10 |
| worker | 101 | 1575 | 0 | 0 |

All 10 skipped web tests are in `credit-conflict-source.test.tsx` (integration only). No `tsc` run. These counts apply only to the scratch dashboard-line tree, not a pushed commit. Do not compare or combine them with the separate finance line (web 63 files/1831 passed; worker 175 files/2196 passed). No claim of full integrated coverage or release readiness. Parts 40a–c previously covered only the changed web contract file (16/16); this is a different run, not a retroactive expansion of that earlier evidence.

**S2 Part 44 — current behavior, reported from the dashboard scratch run (not approved policy):**

| Area | Observed / reported result |
|---|---|
| Worker grants | `adSpend.read`: owner, admin, marketing, sales. `adSpend.manage`: owner, marketing. |
| Existing GET /api/meta/spend | Same response shape for owner/admin/marketing/sales, including `spend_charged` and `egp_per_usd` for marketing; coordinator/teacher 403. No assumption that all amounts are non-null. |
| Existing attribution | No registered standalone attribution route. Attribution is exposed through `ads_attribution` rows (including raw `ctwa_clid`) on GET /families/:id for owner/admin/marketing/sales/coordinator; teacher 403. In S2 Part 44 the fixture family had no assignee for the tested sales principal, so it did not establish assigned-family own-scope behavior; S2 Part 51 subsequently reported own-scope working for family detail and list, including the own attribution row, on test-release-scripts-2 scratch worktree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`. Do not infer broader access from this observation. |
| Proposed dashboard routes | /attribution, /ad-spend and /collections (under the proposed dashboard prefix) return 404 for all roles in the reported scratch run. This is consistent with the red release gate, not a successful authorization or projection check. |
| Current dashboard UI | dashboard-3/4 render `meta_cost_*` and `attribution_coverage` for owner/admin only; narrower than the worker's existing marketing grant. Docs propose owner/admin/marketing for ad-spend and attribution. |

**DD-O7 — open product decision, unconfirmed by owner:** which policy should prevail when aligning the existing worker permissions/response shapes, the narrower current UI and the proposed dashboard API audience? No choice, widening, restriction, grant change, DTO change or implementation is made here. Existing raw attribution access is not equivalent to an aggregate dashboard entitlement. The proposed owner/admin-only FX chip is a separate decision; this report does not change it.

Direct source check of dashboard-3 `080b39b3c9e636b23028dca2bec616d7caf5d800` and dashboard-4 `a8464ef3705e14cc77c2ed2b3c8160d2b7837ef3`: `demo.ts::canMetric` restricts advertising metrics to owner/admin with adSpend.read/all; attribution requires owner/admin plus billing.read/all and families.read/all. The UI check is static source verification here, distinct from reported runtime evidence. See [Part 44 — probe list §6.4](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#64-part-44--dashboard-line-scratch-findings).

### S2 Parts 41, 46 and 48 — scope and release follow-up

- S2 Part 41: release-path-1 `f1187f6d6b34bdcd82e5a7ba2c021c0a0f86e155` + mutants-1 `090f030ffe0fa477070e05da0c0187ebec913206`: 9 killed + 1 equivalent (reported reviewer agent run, scratch, relayed via account 010); not a new execution here. S2 Part 38 on mutants-1 `431e102d647bb94f3a151b6a01c8db289dfcd656` was 6/7 with M7 surviving; distinct run.
- Part 46: `pilot/test-dashboard-mutants-2` @ `1c604ecfd4da2df53ec478b76958a9b34bdb2e9c`, boundary test file `src/web/__tests__/decision-dashboard-boundary-probes.test.tsx` reported 10/10 passed and M7 killed. This is a scoped reported mutation result, not a full suite, release-gate or tsc result.
- Historical missing-config observation (S2 Parts 46 and 48; Part 47 is the final-3 conflict check at `9c7552479dde6142d3bdc37dbfa19a7a3d175d97`, not scripts-before-configs): release scripts on mutants-2 alone reported failing because a required config file was missing. Direct repository inspection at that pin confirms `test:release:web` = `vitest run --config vitest.web.release.config.ts` and `test:release:worker` = `vitest run --config vitest.release.config.ts`; neither referenced config exists in the mutants-2 tree. Both configs exist at contract-4. No command rerun here. Script availability on mutants-2 is not evidence of a successful release test, nor of these scripts being present on the docs branch. On an integration tree carrying both scripts and configs, use `npm run test:release:web` and `npm run test:release:worker`; explicit equivalents remain `npx vitest run --config vitest.web.release.config.ts` and `npx vitest run --config vitest.release.config.ts`. Do not weaken the release gate or label missing-config failure as an executed contract assertion.

### S2 Part 48 — release scripts on the dashboard line

Input pin: `pilot/test-release-scripts-2` @ `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`. Direct source inspection confirms this merge commit has parents mutants-2 `1c604ecfd4da2df53ec478b76958a9b34bdb2e9c` and contract-4 `40a64769e5326646dec2bba832862a9ddca6be73`, both release scripts in package.json and both referenced Vitest configs. This supersedes the historical missing-config condition for this pin only.

Reported reviewer agent run, scratch, relayed via account 010; not a pushed execution tree, no tsc, no rerun here. Explicit release commands now have the required configs:

| Release gate | Reported outcome | Reason |
|---|---|---|
| `npm run test:release:web` | 1/1 red (failed) | Unimplemented dashboard route/DTO contract, not startup/config failure |
| `npm run test:release:worker` | 5/5 red (failed) | Unimplemented dashboard route/DTO contract, not startup/config failure |

| Default suite with release scripts | Files | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| web | 64 | 1763 | 0 | 10 |
| worker | 101 | 1575 | 0 | not separately supplied in Part 48 |

The S2 Part 42 run (1761 web passes) and the S2 Part 48 run (1763 web passes) are distinct; preserve both. Part 48 did not independently specify the identities of its 10 skipped tests or a worker skipped count; do not infer them from Part 42. No exact scratch execution SHA or raw log supplied. Counts apply to the dashboard line only; no comparison with finance, no typecheck or production sign-off. The explicit npx equivalents above remain available on a tree with the configs. The release gates remain red; no workaround, skip or weakening.

### S2 Parts 51, 54 and 55 — privacy decisions remain open

Reviewer agent run, scratch, relayed via account 010: S2 Part 51 confirms family detail/list own-scope for sales and reports funnel and lesson role observations (test-release-scripts-2 scratch worktree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`). S2 Part 54 is one reviewer report (54a/54b are relay labels only), with 112 fictional calls at test-release-scripts-2 input `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`, with teacher/coordinator/sales/marketing scope, notes, phone projection and contact existence disclosure observations. S2 Part 55 is one reviewer report (55a/55b are relay labels only), test-release-scripts-2 scratch worktree `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`, temporary fictional database, status-only write audit: 256 calls, 8 principals x 32 routes. HTTP 400/409 are not successful writes and do not by themselves prove a scope check passed; the cross-teacher trial report returned 400 because validation precedes scope, and `sales_other` POST /families returned 400. Read/write asymmetries, trial scope, ad-spend write roles, operational notes and destructive family actions remain open product decisions. Full scoped facts and unresolved choices: [probe list §§6.5–6.7](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#65-s2-part-51--family-funnel-and-lesson-observations). No decision, no new run, no sign-off.

**S2 Part 56 — documentation review:** reviewer agent run findings relayed via account 010 for docs-final-6 `cb462c57e58642a18627c3a361410cea2cddb274`; limited to attribution wording, S2 Part 41/43 references and series numbering. This update also retains S2 Parts 51/54/55; no new review verdict for docs-final-7.

**S2 relay set 59a/b, 60a/b, 61a, 62a/b, 63a/b, 64a/b, 65a/b, 66, 67, 68a/b, 69a/b, 70a/b, 71a/b — provisional reviewer evidence:** reviewer agent run, scratch, relayed via account 010; test-release-scripts-2 `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; fictional fixtures, status/key-only reporting. These are relay labels, not reviewer-assigned Part numbers. Write controls (8 principals), confirmed referral-integrity gap and unimplemented candidate, role projections including corrected sales own board scope, authentication 1665 calls + 70/70 Origin denials, retry/duplicate exceptions, and real import-job observations including 71a event correction and untested boundaries: [probe list §6.8](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#68-s2--additional-reviewer-observations-relay-labels-5971). DD-O7 and associated decisions open, unconfirmed by owner; money logic reviewed by ChatGPT only, not an independent human review. No rerun, implementation or release approval here.

**S2 relay set 72a/b, 73a/b, 75, 76, 79, 80, 81, 82, 83, 83b/84 — provisional follow-up:** reviewer agent run, scratch, relayed via account 010; test-release-scripts-2 `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`; fictional fixtures, no raw logs. [Probe list §6.9](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#69-s2--follow-up-reviewer-observations-relay-labels-7284) records MFA reset/audit and medium account-throttling issue (candidate scratch only, four focused suites reported at relay 76; full default worker suite subsequently reported in relays 85/86, see §6.10), lock/pending enrollment follow-up, import amount/currency and price date boundaries, 20 label catalogs, start-month hours behavior and phone/email projections. Corrects Part 54 scratch pin and relay 68b catalog count; earlier provenance/coverage questions updated without rewriting historical results. All DD-O7 decisions open, unconfirmed by owner. Money logic reviewed by ChatGPT only, not an independent human review. No rerun or implementation.

**S2 relay set 85/86/87/88/88b — provisional follow-up:** reviewer agent run, scratch, relayed via account 010; base test-release-scripts-2 `4a6f2f0dd5f7e9102b4ec2d287b4a1a44923c8c1`. Isolated MFA candidate reverted after testing: default worker 101 files/1575 tests passed across five batches (1556 was partial, omitted 19 src/shared tests), web not run. Cairo month boundaries and taught-hours attribution clean in reported cases, same-month stop metric open; actual pipeline cache drift and detail/board inconsistency observed, normal event recovery reported, repair policy open. [Probe list §6.10](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#610-s2--follow-up-reviewer-observations-relay-labels-8588b). DD-O7 unconfirmed by owner; no rerun, fix, merge or release approval. Money logic reviewed by ChatGPT only, not an independent human review.

## S2 Part 43 — docs-final-3 ancestry (`9c7552479dde6142d3bdc37dbfa19a7a3d175d97`)

The simulation content at `c2368ac6593665fadde88ef8d32951b524f375e0` was already present in final-2 with Part 34 corrections. A two-parent merge object `8b7010975217659e27fe0f9ae51548b2b1ed962f` records that ancestry without changing its tree; owner-question file replays `a103c4f4c0d1ba456670bf63832886ca12b61ccd` and `6111121b5f7f3bfd4514fe4dcf9e47bd92c1d6cb` follow. Label-unify-2 `b2bc4725f652ba3cda7a92e5e0c746298fa1e431` is integrated last as a merge parent; detailed content resolution ledger in [MERGE-ORDER-PROPOSAL.md](MERGE-ORDER-PROPOSAL.md). No runtime integration or test/production sign-off.

## Integration notes

- The students-2 test gaps (own scope, null never 0) were closed in polish-2b. The 4 test gaps (focus-trap survivors) belong to the polish-2b navigation chain (closed in polish-2c), not to students-2.
- The accounting-review-10 verdict remains no blocker for its reviewed scope; the follow-up was done in accounting-review-11, whose independent review found no blocker (docs only).
- No independent render check exists for any screen; only engineer-reported renders.
- Known screen-tasks-1 integration item: GET /families/lost returns next_step to every families.read user within the existing authorized row scope. Field gating is UI-side only; review server-side projection for real integration. proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner.

## Historical documentation

The requested accounting-review-11 base does not contain these status/proposal files. This snapshot supersedes the head-status table in [the historical PILOT-STATUS](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/b61c2e50b937be9f4e4ca48dd5aefa19c3ca52d0/docs/PILOT-STATUS.md). Historical decision registers, migration analysis, evidence and open integration gates remain available through those pinned documents; they are not refreshed or revalidated by this snapshot.

See [MERGE-ORDER-PROPOSAL.md](MERGE-ORDER-PROPOSAL.md) for the scope and limitations of the integration proposal.
