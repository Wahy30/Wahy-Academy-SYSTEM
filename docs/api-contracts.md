# API contracts — verified payloads (staging)

آخر تحديث: ٧ ديسمبر ٢٠٢٦. كل سطر هنا مقروء من الكود على الفرع `instinct/error-messages-2026-12-07`، مش تخمين. المصدر مذكور جنب كل عقد.

قاعدة عامة: `idempotency_key` لازم **UUID v4** (النص العادي بيرجع 400 «UUID v4 required»). الأرقام المالية أعداد صحيحة بالوحدة الصغرى (قرش/سنت) — 300000 = ٣٠٠٠٫٠٠ جنيه. التواريخ ISO `YYYY-MM-DD`. كل مسار كتابة بياخد `idempotency_key` — إعادة نفس المفتاح بترجع نفس النتيجة مش بتكرر العملية.

## ١) صرف المرتب — `POST /api/billing/payroll/:id/payments`
المصدر: `src/modules/billing/finance-payroll.ts:82` + `payroll-ledger.ts:63`.

```json
{
  "payroll_id": "<نفس رقم المسار>",
  "currency": "EGP",
  "amount": 500000,
  "payment_date": "2026-12-07",
  "idempotency_key": "9f1c1c1e-6b1a-4c2f-9d3e-8a7b6c5d4e3f"
}
```
- `payroll_id` **لازم يكون موجود في الجسم** حتى لو هو نفسه في المسار (الراوت بيحقنه بـ`bindId(..., true)` فغيابه = 400 `payroll_id required`)، وقيمته لازم تطابق المسار بالحرف وإلا 400 `path and body id differ`. (اتأكد بالتجربة على الستيدج ٧ ديسمبر.)
- مسموح: `payroll_id, currency, amount, payment_date, idempotency_key` بس. أي مفتاح زايد ← 400.
- شرط النجاح: المرتب حالته `confirmed`، والعملة = عملة المرتب، والمبلغ ≤ المتبقي، و`payment_date` ≥ `posting_date` بتاع المرتب، والفترة مش مقفولة. غير كده 409 `confirmed payroll unavailable for payment` / `payroll payment exceeds outstanding` / `payroll payment period locked`.
- الرد: `{payroll_payment_id, journal_id}`.

## ٢) تطبيق رصيد دائن على فاتورة — `POST /api/billing/credit-applications`
المصدر: `src/modules/billing/credit-applications.ts:23-24` (الراوت في `module.ts:51`).

```json
{
  "origin_id": "<credit_balance_lots.id>",
  "invoice_id": "<invoices.id>",
  "amount": 200000,
  "currency": "EGP",
  "idempotency_key": "3b7d2f10-9c4a-4e5b-8f6d-1a2b3c4d5e6f"
}
```
- مسموح: `origin_id, invoice_id, amount, currency, idempotency_key` بس (الخمسة إجباريين).
- `origin_id` = رقم اللوط من `GET /api/billing/families/:familyId/credit?currency=EGP` (حقل `lots[].id`)، مش رقم إشعار الدائن.
- شرط النجاح: الفاتورة `open` أو `partial` (المدفوعة بالكامل 409 `paid invoice cannot accept credit application`)، والمبلغ ≤ رصيد اللوط ناقص المحجوز و≤ (إجمالي الفاتورة − المسدد). غير كده 409 `insufficient_balance`.
- الرد: `{credit_application_id, journal_id}`.

## ٣) ترحيل المصروف — خطوتين
### ٣أ) إنشاء المسودة — `POST /api/billing/expenses`
المصدر: `src/modules/billing/expenses.ts:24-26,46-47` (الراوت `module.ts:118`).

```json
{
  "expense": {
    "category_code": "<code من GET /api/billing/expense-categories>",
    "currency": "EGP",
    "amount": 150000,
    "expense_date": "2026-12-07",
    "payee_label": "software_provider",
    "description": "software_subscription",
    "receipt_ref": null
  },
  "idempotency_key": "c4e8a1b2-7d3f-4a95-b6c7-d8e9f0a1b2c3"
}
```
- الجسم كله ليه مفتاحين بس: `expense` و`idempotency_key`. جوه `expense` الحقول السبعة اللي فوق بالظبط (مفيش `posting_date` هنا — ده بيحدده الترحيل).
- `payee_label` و`description` من كتالوج ثابت (تحت). أي قيمة بره الكتالوج ← 400 `explicit approved expense labels required`. الوصف الحر مرفوض بالتصميم.
- `category_code` لازم فئة مصروف فعّالة من `GET /api/billing/expense-categories` (ردّها `{code, label, number}`)؛ كود مش موجود ← 409 `expense category unavailable`.
- الرد: `{expense_id, version}` (أول نسخة = 1).

### ٣ب) الترحيل — `POST /api/billing/expenses/:id/confirm`
المصدر: `src/modules/billing/finance-expense.ts:84-89`.

```json
{ "expected_version": 1, "deferral_reason": null }
```
- مسموح: `expense_id, expected_version, deferral_reason` بس، و`expense_id` لازم يطابق المسار.
- `deferral_reason` **لازم تكون موجودة وقيمتها null** — من غيرها 400. وأي قيمة غير null ← 400 `deferral not permitted on this route`. (اتأكد بالتجربة على الستيدج ٧ ديسمبر.)
- `expected_version` لازم يساوي نسخة المسودة الحالية؛ مسودة اتعدلت ← 409 `expense draft changed` (`record_changed`).
- الرد: `{expense_id, version, journal_id}`.

## كتالوج المصروفات (ثابت — `src/modules/billing/expense-labels.ts:4-5`)
`payee_label`: `software_provider` · `advertising_platform` · `marketing_provider` · `training_provider` · `telecom_provider` · `financial_provider` · `government_entity` · `operational_supplier` · `charity_organization`

`description`: `software_subscription` · `hosting_service` · `advertising_cost` · `content_production` · `design_service` · `training_cost` · `communication_cost` · `transaction_fees` · `tax_payment` · `equipment_purchase` · `operational_service` · `charitable_expense`

## `GET /api/billing/overdue`
المصدر: `src/modules/billing/corrections-api.ts:17-18` + `finance-auth.ts:115-119`.
- البارامتر الوحيد المسموح `currency`، بقيمة واحدة بالظبط: `USD` أو `EGP` (حروف كبيرة). الشكل الصح: `/api/billing/overdue?currency=EGP`.
- 400 `invalid query parameters` بييجي من واحد من تلاتة: مفتاح تاني مع الـcurrency، أو `currency` مكرر مرتين، أو مفيش `currency` خالص.
- 400 `explicit supported currency required` معناها `currency` موجودة بس قيمتها مش `USD`/`EGP` بالحرف (مثلًا `egp` صغيرة أو مسافة).
- الرد: `{currency, grace_days, cutoff, summary:{count, balance, truncated}, invoices:[{id, family_id, reference, due_date, total, currency, status, allocated, balance, marked}]}` — أقصى ٢٠٠ صف معروض، والعدد والرصيد في `summary` على المجموعة كلها.

## صلاحية اعتماد الإشعار الدائن (قرار أحمد ٧ ديسمبر ٢٠٢٦)
`POST /api/billing/credit-notes/:id/confirm` كان معلن عليه `billing.recordPayment` — صلاحية المحاسب شايلها — بينما الدالة (`ledgerAuth` في `credit-notes-api.ts`) بتشترط دور owner/admin. الإعلان بقى `billing.creditNoteApprove`: صلاحية جديدة ممنوحة للمالك والإدارة بس (عبر `FULL` في `ROLE_GRANTS`)، والمحاسب مش شايلها، والسلوك نفسه ما اتغيّرش لأن الفحص الثابت كان موجود أصلًا. إلغاء الإشعار (`/cancel`) وإنشاؤه (`POST /billing/credit-notes`) لسه على `billing.recordPayment` — دول مسارين مختلفين، ولو اتطلب توحيدهم ده قرار لوحده.

> **درس (٧ ديسمبر ٢٠٢٦):** العقد اللي بيتقرا من الكود مش العقد اللي بيتجرّب. أي عقد جديد لازم يتأكد بنداء حقيقي واحد على الستيدج قبل ما يتكتب هنا — الحقول الاختيارية اللي السيرفر بيحقنها، والحقول اللي لازم تكون موجودة بقيمة null، مش باينة من قراءة الكود.

## ٤) دفع المصروف — `POST /api/billing/expenses/:id/payments` (جديد ٧ ديسمبر ٢٠٢٦)
المصدر: `finance-expense.ts` `payExpenseRoute` + `expense-ledger.ts` `recordExpensePayment`. كان ناقص: الدالة موجودة والمسار مش موجود، فمصروف معتمد يفضل مفتوح للأبد.

```json
{
  "expense_id": "<نفس رقم المسار>",
  "currency": "EGP",
  "amount": 150000,
  "payment_date": "2026-12-07",
  "idempotency_key": "5d1f7c2a-3b4e-4a69-9c8d-2e1f0a9b8c7d"
}
```
- `expense_id` إجباري في الجسم ولازم يطابق المسار (زي دفعات المرتبات بالظبط).
- مسموح: `expense_id, currency, amount, payment_date, idempotency_key` بس.
- شرط النجاح: المصروف `confirmed`، والعملة = عملة المصروف، والمبلغ ≤ المتبقي غير المدفوع، و`payment_date` ≥ `posting_date`، والفترة مش مقفولة.
- القيد: مدين «مصروفات مستحقة» / دائن «النقدية».
- الرد: `{expense_payment_id, journal_id}`.
- ملاحظة ترتيب: الراوت بيتأكد إن المصروف موجود (404) قبل ما يفحص شكل مفتاح الـidempotency أو المبلغ.
