// HTTP adapters for the finance screens (docs/CLAUDE-CODE-API-REQUESTS.md). No business logic: gate → strict input → service.
import type { RouteHandler } from '../../contracts/module';
import { readJson, invalid } from './validation';
import { REASON_TEXT } from '../../shared/reason-text';
import { financeCtx, financeReadCtx, staffPayrollCtx, ownTeacher, pathId, noQuery, body, bindId } from './finance-auth';
import { readPriceConfirmation,confirmPrice } from './price-confirmation';
import { listPrices, createPrice, withdrawPrice } from './prices';
import * as inv from './finance-invoice';
import * as exp from './finance-expense';
import * as pay from './finance-payroll';
import * as sp from './staff-payroll';
import { voidPayroll as voidTeacherPayroll, readPayrollByPeriod } from './payroll-ledger';
import { confirmStaffPayroll, voidStaffPayroll, recordStaffPayrollPayment, readStaffPayrollLedger } from './staff-payroll-ledger';
import { listStaffMembers, createStaffMember, reviseStaffMember, listDepartments } from './departments';
import { listFinancialSources, setFinancialSourceActive } from './ledger-catalog';
import { listAdSpendEntries, readAdSpendEntry } from './ad-spend';
import { adDeferReasons } from './accounting-reasons';
import { readAdSpendDay, backfillAdSpend, postDeferredAdSpend } from './ad-spend-ledger';
import { code as ledgerCode } from './ledger-common';
import { isInvoiceNumberRace } from './correction-common';
import { ApiError } from '../../contracts/api';

// ── Invoice (gate I) ──
export const invoiceDiscountPolicy: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.invoicePolicy(ctx)); };
export const createInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.createDraftIdempotent(ctx, await readJson(c.req.raw))); };
export const listInvoiceDraftsRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.listOpenDrafts(ctx)); };
export const readInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.readDraftView(ctx, pathId(c))); };
export const reviseInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); const id = pathId(c); return c.json(await inv.reviseDraft(ctx, id, await readJson(c.req.raw))); };
export const deleteInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.deleteDraft(ctx, pathId(c))); };
export const cancelInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); const id = pathId(c); return c.json(await inv.cancelDraft(ctx, id, await readJson(c.req.raw))); };
export const voidInvoiceRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'V'); noQuery(c); const id = pathId(c), payload = await readJson(c.req.raw);
  return c.json(await inv.voidInvoice(ctx, id, payload));
};
export const returnToDraftRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'V'); noQuery(c); const id = pathId(c), payload = await readJson(c.req.raw);
  return c.json(await inv.returnToDraft(ctx, id, payload));
};
// 0140: تعارض الفهرس الفريد على رقم الفاتورة نادر جدًا (كتابة D1 متسلسلة)، لكن لو حصل بيعيد الإصدار كليًا برقم محسوب من جديد.
// 0140: تعارض الفهرس الفريد على رقم الفاتورة نادر جدًا (كتابة D1 متسلسلة)، لكن لو حصل بيعيد الإصدار كليًا برقم محسوب من جديد.
export const confirmInvoiceDraftRoute: RouteHandler = async (c) => {
  noQuery(c); const id = pathId(c), payload = await readJson(c.req.raw);
  for (let attempt = 0; ; attempt++) {
    const ctx = await financeCtx(c, 'I');
    try { return c.json(await inv.confirmDraft(ctx, id, payload)); }
    catch (e) { if (!isInvoiceNumberRace(e)) throw e; if (attempt < 2) { ctx.tx.resetAfterFailedCommit?.(); continue; } throw new ApiError('conflict', 'invoice issuance conflicts with existing records', 'record_changed'); }
  }
};

// ── General expense (gate E; addendum: route key billing.recordPayment) ──
// كتالوج التصنيفات قراءة: بوابة ER (المحاسب بيقرا) — من غيرها المحاسب ينشئ مصروف ومايشوفش التصنيفات.
export const expenseCategoriesRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'ER'); noQuery(c); return c.json(await exp.expenseCategories(ctx)); };
export const createExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'EW'); noQuery(c); return c.json(await exp.createExpenseRoute(ctx, await readJson(c.req.raw))); };
// بلاغ QA ٧ ديسمبر ٢٠٢٦: قراءة قائمة المصروفات للمحاسب زي باقي مسارات القراءة (ER) — بوابات الكتابة (E) زي ما هي.
// مراجعة ٧ ديسمبر ٢٠٢٦: القايمة كانت بترفض أي فلتر برسالة إنجليزي. بقت تقبل limit و currency،
// والفلترة الكاملة (بحث/حالة/تصنيف/تواريخ/إجمالي لكل عملة) مكانها /billing/expense-documents زي ما هي.
export const listExpenseDraftsRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'ER'), q = c.req.queries();
  // قرار المنسق ٧ ديسمبر ٢٠٢٦: البارامتر الغلط بيترفض برسالة عربية بتسمّيه **وبتوجّه للراوت الصح**
  // اللي فيه الفلترة الكاملة — المحاسب مش المفروض يدوّر بنفسه.
  const bad = Object.keys(q).find((k) => !['limit', 'currency'].includes(k) || q[k]?.length !== 1);
  if (bad) return invalid(REASON_TEXT.expense_drafts_query_unsupported, 'expense_drafts_query_unsupported', bad);
  return c.json(await exp.listExpenseDrafts(ctx, { limit: q.limit?.[0], currency: q.currency?.[0] }));
};
export const listExpenseDocumentsRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'ER'); const q = noQuery(c, ['q','status','currency','category','from','to','limit','offset','payee','description']); return c.json(await exp.listExpenseDocuments(ctx, Object.fromEntries(Object.entries(q).map(([k,v]) => [k,v?.[0]])))); };
export const readExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'ER'); noQuery(c); return c.json(await exp.readExpenseRoute(ctx, pathId(c))); };
export const reviseExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'ED'); noQuery(c); const id = pathId(c); return c.json(await exp.reviseExpenseRoute(ctx, id, await readJson(c.req.raw))); };
export const confirmExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.confirmExpenseRoute(ctx, id, await readJson(c.req.raw))); };
// بلاغ QA ٧ ديسمبر ٢٠٢٦: دفع المصروف — نفس بوابة المصروفات (E) ونفس نمط دفعات المرتبات.
export const payExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.payExpenseRoute(ctx, id, await readJson(c.req.raw))); };
export const voidExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.voidExpenseRoute(ctx, id, await readJson(c.req.raw))); };
export const cancelExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'ED'); noQuery(c); const id = pathId(c); return c.json(await exp.cancelExpenseRoute(ctx, id, await readJson(c.req.raw))); };
// ── Manual ad spend (gate A: owner only; ledgerAuth is NOT widened to marketing/admin) ──
export const adSpendAccountsRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'AR'); noQuery(c); return c.json(await exp.adSpendAccounts(ctx)); };
export const createManualAdSpendAccountRoute: RouteHandler = async c => {
  const ctx = await financeCtx(c, 'A');
  noQuery(c);
  return c.json(await exp.createManualAdSpendAccount(ctx, await readJson(c.req.raw)), 201);
};
export const manualAdSpendRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'A'); noQuery(c); return c.json(await exp.manualAdSpend(ctx, await readJson(c.req.raw))); };
// ── Phase G: مستندات الصرف الإعلاني — قراءة GR (المالك والأدمن والمحاسب والتسويق)، وترحيل/تأجيل GW (المالك بس) ──
export const adSpendEntriesRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'GR');
  const q = noQuery(c, ['account_id', 'from', 'to', 'kind', 'source', 'campaign_key', 'posted', 'limit', 'cursor']);
  return c.json(await listAdSpendEntries(ctx, { account_id: q.account_id?.[0] ?? null, from: q.from?.[0] ?? null, to: q.to?.[0] ?? null, kind: q.kind?.[0] ?? null, source: q.source?.[0] ?? null, campaign_key: q.campaign_key?.[0] ?? null, posted: q.posted?.[0] ?? null, limit: q.limit?.[0] ?? null, cursor: q.cursor?.[0] ?? null }));
};
export const adSpendEntryRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'GR'); noQuery(c); return c.json(await readAdSpendEntry(ctx, pathId(c))); };
export const adSpendDayRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'GR');
  const q = noQuery(c, ['account_id', 'day', 'campaign_key']);
  return c.json(await readAdSpendDay(ctx, { account_id: q.account_id?.[0] ?? null, day: q.day?.[0] ?? null, campaign_key: q.campaign_key?.[0] ?? null }));
};
/** أسباب التأجيل: القايمة اللي الشاشة بتعرضها هي بالحرف نفس اللي السيرفر بيقبلها (مفيش قايمة تانية في المكوّن). */
export const adSpendDeferReasonsRoute: RouteHandler = async (c) => { await financeCtx(c, 'GR'); noQuery(c); return c.json({ reasons: adDeferReasons() }); };
export const postAdSpendEntryRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'GW'); noQuery(c); return c.json(await backfillAdSpend(ctx, pathId(c))); };
export const deferAdSpendEntryRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'GW'); noQuery(c); const id = pathId(c);
  const v = body(await readJson(c.req.raw));
  if (Object.keys(v).some((k) => k !== 'reason_code')) return invalid('invalid ad spend deferral fields');
  return c.json(await postDeferredAdSpend(ctx, { entry_id: id, reason_code: v.reason_code }));
};

// ── Payroll (PR read / PW write / PO teacher-own). Static routes are registered before /:id. ──
export const listPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PR'); return c.json(await pay.listPayroll(ctx, noQuery(c, ['limit', 'cursor']))); };
export const listOwnPayrollRoute: RouteHandler = async (c) => { const own = await ownTeacher(c); return c.json(await pay.listOwnPayroll(own.db, own.teacherId, noQuery(c, ['limit', 'cursor']))); };
export const payrollCategoriesRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); return c.json(await pay.payrollCategories(ctx)); };
export const readPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PR'); noQuery(c); return c.json(await pay.readPayrollDetail(ctx, pathId(c))); };
/** م٤٦: استحقاق المدرس لنفسه — بوابه `ownTeacher` (دور المدرس + payroll.read بنطاق own)، مش بوابة PR. */
export const readOwnPayrollRoute: RouteHandler = async (c) => { const own = await ownTeacher(c); noQuery(c); return c.json(await pay.readOwnPayrollDetail(own.db, own.teacherId, pathId(c))); };
export const createPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); return c.json(await pay.createPayrollRoute(ctx, await readJson(c.req.raw))); };
export const revisePayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); const id = pathId(c); return c.json(await pay.revisePayrollRoute(ctx, id, await readJson(c.req.raw))); };
export const confirmPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); const id = pathId(c); return c.json(await pay.confirmPayrollRoute(ctx, id, await readJson(c.req.raw))); };
export const cancelPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); const id = pathId(c); return c.json(await pay.cancelPayrollRoute(ctx, id, await readJson(c.req.raw))); };
export const payPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); const id = pathId(c); return c.json(await pay.payPayrollRoute(ctx, id, await readJson(c.req.raw))); };
// م229/مراجعة جيميناي (رِلي المنسق 3:28:57 م): إسقاط الأعمدة على مستوى المسار — الواجهة تشوف الحقول دي بس،
// وcreated_by/journal_id/نسخ الربط الداخلية مبتخرجش. قرار مثبت (بند 4): الأدمن بيشوف مرتبات كل الأقسام بما فيها الملاك والإدارة، قراءة بس — متعمد مش ثغرة.
// قرار مثبت (بند 5): staff_member_id بيفضل ظاهر — إخفاء هوية (pseudonymization) مش إخفاء كامل، وربط استحقاقات الشخص المخفي ببعضها مقبول.
const staffPayrollOut = (r: Record<string, unknown>) => ({
  payroll_id: r.payroll_id, version: r.version, status: r.status, staff_member_id: r.staff_member_id, pay_type: r.pay_type,
  member_label: r.member_label ?? null, department_code: r.department_code, department_label: r.department_label ?? null, category_code: r.category_code,
  currency: r.currency, amount: r.amount, period_start: r.period_start, period_end: r.period_end,
  reason_code: r.reason_code, created_at: r.created_at,
});
// ── Phase F: عكس اعتماد مرتب مدرس (Gate PV: مالك بس) + تقرير الفترة (Gate PR: قراءة للمالك والأدمن والمحاسب) ──
// عكس الاعتماد قيد عكسي في الدفتر مش تصحيح مسودة، فالمالك بس اللي بيعمله — والأدمن بيشوفه معطّل بسبب مكتوب في الشاشة.
export const voidPayrollRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'PV'); noQuery(c); const id = pathId(c);
  const v = bindId(body(await readJson(c.req.raw)), 'payroll_id', id, false);
  if (Object.keys(v).some((k) => !['payroll_id', 'expected_version', 'reason_code'].includes(k))) return invalid('فيه حقول ناقصة أو زيادة في طلب المرتب. شيل الحقول الزيادة وابعت المطلوب بس.','field_invalid_format');
  const r = await voidTeacherPayroll(ctx, v);
  return c.json({ payroll_id: r.payroll_id, version: r.version, journal_id: r.journal_id });
};
// تقرير الفترة: تاريخ الترحيل المحاسبي (مش تاريخ الخدمة)، بعملة صريحة، ومجموع لكل تصنيف.
export const payrollPeriodRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'PR');
  const q = noQuery(c, ['period_start', 'period_end', 'currency', 'category_code']);
  return c.json(await readPayrollByPeriod(ctx, { period_start: q.period_start?.[0], period_end: q.period_end?.[0], currency: q.currency?.[0], category_code: q.category_code?.[0] ?? null }));
};
// ── Staff payroll (م229: مسار المسودات بس — الاعتماد/العكس/الصرف للمالك والمحاسب في م230؛ scope payroll.* بند 4 من رِلي المنسق 3:21:01 م) ──
export const listStaffPayrollRoute: RouteHandler = async (c) => { const ctx = await staffPayrollCtx(c, false); const r = await sp.listStaffPayroll(ctx, noQuery(c, ['limit', 'cursor', 'month', 'department'])); return c.json({ payrolls: r.payrolls.map((p) => staffPayrollOut(p as unknown as Record<string, unknown>)), next_cursor: r.next_cursor }); };
// م230: التفاصيل بقت تعرض المصروف والمتبقي والدفعات — نفس إسقاط الأعمدة، ومفيش created_by/journal_id بره.
export const readStaffPayrollRoute: RouteHandler = async (c) => {
  const ctx = await staffPayrollCtx(c, false); noQuery(c);
  const d = await readStaffPayrollLedger(ctx, pathId(c));
  return c.json({
    ...staffPayrollOut(d.payroll as unknown as Record<string, unknown>),
    paid_amount: d.paid_amount, outstanding: d.outstanding,
    payments: d.payments.map((p) => ({ payment_id: p.id, currency: p.currency, amount: p.amount, payment_date: p.payment_date, created_at: p.created_at })),
  });
};
export const createStaffPayrollRoute: RouteHandler = async (c) => { const ctx = await staffPayrollCtx(c, true); noQuery(c); return c.json(await sp.createStaffPayroll(ctx, await readJson(c.req.raw)), 201); };
export const reviseStaffPayrollRoute: RouteHandler = async (c) => { const ctx = await staffPayrollCtx(c, true); noQuery(c); return c.json(await sp.reviseStaffPayroll(ctx, { ...(await readJson(c.req.raw)) as Record<string, unknown>, payroll_id: pathId(c) })); };
export const cancelStaffPayrollRoute: RouteHandler = async (c) => { const ctx = await staffPayrollCtx(c, true); noQuery(c); return c.json(await sp.cancelStaffPayroll(ctx, { ...(await readJson(c.req.raw)) as Record<string, unknown>, payroll_id: pathId(c) })); };
// م230/F3: اعتماد وعكس مرتب عامل — مالك بس (Gate PS)، والترايجرات في 0131 هي الحارس الأخير.
export const confirmStaffPayrollRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'PS'); noQuery(c); const id = pathId(c);
  const v = bindId(body(await readJson(c.req.raw)), 'payroll_id', id, false);
  if (Object.keys(v).some((k) => !['payroll_id', 'expected_version'].includes(k))) return invalid('invalid staff payroll request fields');
  return c.json(await confirmStaffPayroll(ctx, v));
};
export const voidStaffPayrollRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'PS'); noQuery(c); const id = pathId(c);
  const v = bindId(body(await readJson(c.req.raw)), 'payroll_id', id, false);
  if (Object.keys(v).some((k) => !['payroll_id', 'expected_version', 'reason_code'].includes(k))) return invalid('invalid staff payroll request fields');
  return c.json(await voidStaffPayroll(ctx, v));
};
// م230/F6: تسجيل صرف على استحقاق عامل معتمد — مالك وأدمن، زي payroll_payments للمدرسين.
export const payStaffPayrollRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'PP'); noQuery(c); const id = pathId(c);
  const v = bindId(body(await readJson(c.req.raw)), 'payroll_id', id, false);
  if (Object.keys(v).some((k) => !['payroll_id', 'currency', 'amount', 'payment_date', 'idempotency_key'].includes(k))) return invalid('invalid staff payroll payment fields');
  const r = await recordStaffPayrollPayment(ctx, v);
  return c.json({ staff_payroll_payment_id: r.staff_payroll_payment_id });
};
// قائمة الأعضاء خدمة أقسام أصلية (ledgerAuth/billing) — ctx مثل باقي مسارات القراءة؛ صلاحية المسار payroll.read.
export const listStaffMembersRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PR'); const q = noQuery(c, ['department']); return c.json({ members: await listStaffMembers(ctx, q.department?.[0]) }); };
// شاشة العاملين: قايمة الأقسام لفورم الإنشاء (كود + اسم عربي).
export const listDepartmentsRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PR'); noQuery(c); return c.json({ departments: await listDepartments(ctx) }); };
// شاشة العاملين (5 ديسمبر): إنشاء بطاقة عامل وتعديلها — صلاحية payroll.manage، والمحرك بيتحقق من الأدوار والحارس.
// QA 5 ديسمبر (P1): «إنشاء عامل» للمالك كان بيرجع 403 not_permitted. السبب: الخدمة بتفوّض على `ledgerAuth`
// اللي بيطلب سياق billing.recordPayment، بينما `staffPayrollCtx` بيبني سياق payroll.manage — فالطلب كان بيتمسك
// في `requireScope` قبل أي فحص دور. البوابة هي هي (PW: owner/admin + payroll.read/manage + billing.recordPayment)،
// بس السياق اللي الخدمة بتتوقعه هو سياق financeCtx. نفس البوابة، سياق صح.
export const createStaffMemberRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); return c.json(await createStaffMember(ctx, await readJson(c.req.raw)), 201); };
export const reviseStaffMemberRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); return c.json(await reviseStaffMember(ctx, { ...(await readJson(c.req.raw)) as Record<string, unknown>, id: pathId(c) })); };
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const readPriceConfirmationRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await readPriceConfirmation(ctx,c.req.param('id')));};
export const confirmPriceRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await confirmPrice(ctx,c.req.param('id'),await readJson(c.req.raw)));};
// Packages and prices screen: owner/admin (gate I); confirmation stays owner-only.
export const listPricesRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await listPrices(ctx));};
export const createPriceRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await createPrice(ctx,await readJson(c.req.raw)),201);};
export const withdrawPriceRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await withdrawPrice(ctx,c.req.param('id')!,await readJson(c.req.raw)));};

// ── Ledger source switches: القراءة (LR) لأي دور عنده الصلاحيات، والتبديل (L) للمالك. Turning a source on lets confirm/post write journals for it. ──
export const ledgerSourcesRoute: RouteHandler = async (c) => { const ctx = await financeReadCtx(c, 'LR'); noQuery(c); return c.json(await listFinancialSources(ctx)); };
export const setLedgerSourceRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'L'); noQuery(c);
  const source_type = ledgerCode(c.req.param('code')), b = body(await readJson(c.req.raw));
  const badKey = Object.keys(b).find((k) => k !== 'active' && k !== 'expected_updated_at');
  if (badKey) return invalid(`invalid ledger fields: unknown field ${badKey}`);
  if (typeof b.expected_updated_at !== 'string') return invalid('invalid ledger fields: missing field expected_updated_at');
  return c.json(await setFinancialSourceActive(ctx, { source_type, active: b.active, expected_updated_at: b.expected_updated_at }));
};
