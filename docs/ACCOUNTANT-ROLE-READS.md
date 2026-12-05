# قرارات دور المحاسب — جدول مواضع قراءة الدور

الخلفية: المحاسب بيتخزن في `users.role_key`، والعمود القديم `users.role` بيسجّل `coordinator` لأن قيد الجدول ما بيسمحش بـ`accountant`
(`src/contracts/types.ts:25`, `src/modules/core/users.ts:85`). أي قراءة للدور من العمود القديم لوحدها بتشوف المحاسب منسّق،
وده فشل مفتوح في الصلاحيات. القاعدة: القراءة الفعّالة بقت `COALESCE(role_key, role)` في كل مكان، والكتابة على العمود القديم زي ما هي
(قيد الجدول + التوافق).

## المواضع اللي كانت بتقرا `users.role` بدل الدور الفعّال — وبدّلتها إيه

| # | المكان | القراءة القديمة | بعد التغيير | التأثير |
|---|--------|------------------|--------------|---------|
| 1 | `src/worker/tx.ts` (إعادة تشغيل حدث فاشل) | `role IN ('owner','admin')` | `COALESCE(role_key, role) IN ('owner','admin')` | حساب اتحوّل من إدارة لمحاسب ما يفضلش يقدر يعيد تشغيل الأحداث |
| 2 | `src/modules/tasks/queries.ts` (رؤية المهام للمنسّق) | `actor.role=?` | `COALESCE(actor.role_key, actor.role)=?` | مطابقة دور المستخدم الفعلي مش القديم |
| 3 | `src/modules/tasks/queries.ts` (بدلاء المنسّق) | `a.role IN ('owner','admin','sales','coordinator')` | `COALESCE(a.role_key, a.role) IN (...)` | المحاسب ما يظهرش كبديل لمهام المنسّق |
| 4 | `src/modules/core/queries.ts` (`activeUserIdsByRole`) | `role IN (SELECT value FROM json_each(?1))` | `COALESCE(role_key, role) IN (...)` | التوزيع التلقائي بيلاقي المحاسب بدوره الحقيقي |
| 5 | `src/modules/core/users.ts` (`activeOwners`) | `role = 'owner'` | `COALESCE(role_key, role) = 'owner'` | عدّ المالكين ما يتهزش لو العمود القديم اتغير |
| 6 | `src/modules/core/users.ts` (حماية آخر مالك) | `role = 'owner'` في شرط `id <> ?1` | `COALESCE(role_key, role) = 'owner'` | نفس الحماية بالدور الفعّال |
| 7 | `src/modules/core/users.ts` (بحث الحساب بالإيميل لاستعادة كلمة السر) | `SELECT id, role` | `SELECT id, COALESCE(role_key, role) AS role` | الحساب بياخد دوره الحقيقي في المسار ده |
| 8 | `src/modules/assistant/service.ts` (سؤال المساعد) | `u.role` | `COALESCE(u.role_key, u.role) AS role` | المساعد ما يشوفش المحاسب منسّق |
| 9 | `src/modules/families/import-service.ts` (المسؤول عن الاستيراد) | `role<>'teacher'` | `COALESCE(role_key, role)<>'teacher'` | نفس المنطق بالدور الفعّال |
| 10 | `src/modules/families/old-chat-service.ts` (الموظف النشط) | `role<>'teacher'` | `COALESCE(role_key, role)<>'teacher'` | نفس المنطق بالدور الفعّال |
| 11 | `src/modules/imports/common.ts` (بوابة الاستيراد) | `role IN ('owner','admin')` | `COALESCE(role_key, role) IN ('owner','admin')` | حساب اتحوّل من إدارة ما يفضلش يستورد |
| 12 | `src/modules/imports/old-chat-policy.ts` (`assertOwner`) | `role='owner'` | `COALESCE(role_key, role)='owner'` | نفس الشرط بالدور الفعّال |
| 13 | `src/modules/billing/ledger-common.ts` (`SOLE_OWNER`) | `role='owner'` (مرتين) | `COALESCE(role_key, role)='owner'` | استثناء المالك الوحيد بيتقرأ بالدور الفعّال |
| 14 | `src/modules/billing/refunds.ts` (بوابة المرتجعات) | `role IN ('owner','admin')` | `COALESCE(role_key, role) IN ('owner','admin')` | نفس المنطق بالدور الفعّال |
| 15 | `src/modules/billing/corrections-api.ts` (قائمة المعتمدين) | `SELECT id,name,role ... role IN ('owner','admin')` | `COALESCE(role_key, role)` في الاختيار والشرط | المحاسب ما يظهرش كمعتمد للمرتجعات |
| 16 | `src/modules/teachers/queries.ts` (`TEACHER_LOGIN_ALLOWED_SQL`) | `u.role <> 'teacher'` | `COALESCE(u.role_key, u.role) <> 'teacher'` | دخول المدرس محسوب بالدور الفعّال |

**مش محتاجة تغيير (بترجع الدور الفعّال أصلًا):** `getUserRef` و`ACTIVE_USER_WITH_ROLE_SQL` في `src/modules/core/queries.ts`،
و`ACTOR` في `src/modules/billing/ledger-common.ts`، وسطور `src/modules/core/auth.ts` (بيقرا `COALESCE` ويبني الدور الفعّال)،
و`users.ts` (عمود `role` القديم بيتكتب فيه `baseRole(role)` للتوافق).
**قراءات واجهة (مش سيرفر):** `src/modules/*/ui/*` بتقرا الدور من `/me` اللي جاي أصلًا بالدور الفعّال.

العدد الحقيقي اللي لقيت: 16 موضع (مكانين منهم في `tasks/queries.ts` و`users.ts` أكتر من سطر).

## القرار 2 — المرتبات إجمالي فقط (منفّذ)

- صلاحية جديدة `payroll.names.read` («أسماء الموظفين في المرتبات»)، ممنوحة للمالك والإدارة بس؛ المحاسب والمدرس ممنوعين.
- السيرفر (`src/modules/billing/finance-payroll.ts`): عمود `teacher_name` بيتقرأ من `teachers` **بس** لما الحساب عنده الصلاحية
  (`resolveGrants` على الدور الفعّال). القائمة والتفاصيل بيرجعوا من غيره من غير الحقل خالص، والإجماليات بتوصل زي ما هي.
- الشاشة (`Payroll.tsx`): من غير الصلاحية مفيش طلب لقائمة المدرسين، ومفيش أسماء — عنوان الصف بيبقى فترة الاستحقاق،
  وزرار «+ إضافة استحقاق» بيختفي (تسجيل استحقاق محتاج اختيار مدرس باسمه).
- التستات: `test/payroll-names-permission.test.ts` (3) + حالة في `src/web/__tests__/payroll.test.tsx`.
