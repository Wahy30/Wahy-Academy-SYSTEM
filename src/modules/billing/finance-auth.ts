// Finance screens integration authorization (docs/CLAUDE-CODE-API-REQUESTS.md AC-G01/AC-G02). Pilot only, owner unconfirmed.
// The route key alone is never enough: every administrative handler re-checks the full grant set of the real principal,
// builds a billing.recordPayment/all service context only after that check, and then runs ledgerAuth (live users row).
import { ApiError, type ApiErrorReason, type Authorization } from '../../contracts/api';
import type { RouteHandler, Tx } from '../../contracts/module';
import type { Permission } from '../../contracts/permissions';
import { effectiveScope } from '../../contracts/effective-grants';
import { REASON_TEXT } from '../../shared/reason-text';
import { EXPENSE_ACCESS } from '../../contracts/expense-access';
import { PAYROLL_ACCESS } from '../../contracts/payroll-access';
import { AD_SPEND_ACCESS } from '../../contracts/ad-spend-access';
import type { Role } from '../../contracts/types';
import { TEACHER_IDS_OF_USER_SQL } from '../teachers/queries';
import { ledgerAuth, expenseWriteAuth } from './ledger-common';
import { invalid, isId, PATH_ID_TEXT } from './validation';
import type { Ctx } from './service';

type C = Parameters<RouteHandler>[0];
export interface Gate { route: Permission[]; grants: Permission[]; roles: Role[]; ownerOnly: boolean; anyRole?: boolean; expense?: boolean; deniedReason?: ApiErrorReason }
/** I invoice · E expense (addendum: route key billing.recordPayment, not payroll.manage) · A manual ad spend (owner only) · PR/PW payroll admin. */
export const GATES = {
  I: { route: ['billing.recordPayment'], grants: ['billing.read', 'billing.recordPayment'], roles: ['owner', 'admin'], ownerOnly: false },
  /** IR: قراءة حالة الشهر والعدّادات — صلاحية قراءة بس (المحاسب يقرأ، والإقفال والفتح على Gate L للمالك). roles فاضية = أي دور عنده الـgrants. */
  IR: { route: ['billing.read', 'billing.recordPayment'], grants: ['billing.read'], roles: [], ownerOnly: false, anyRole: true },
  /** IL: قراءة قيود فاتورة واحدة (تاب «القيود») — صلاحية billing.readLedger، أي دور عنده الصلاحية (المحاسب).
   *  قرار 7 ديسمبر 2026: المسار كان على Gate I (مالك/إدارة) والشاشة بتفتح التاب للمحاسب — الشاشة والمسؤول واحد. */
  IL: { route: ['billing.readLedger'], grants: ['billing.readLedger'], roles: [], ownerOnly: false, anyRole: true },
  /** C: invoice void / credit note corrections (spec §11) — same effective access as I. */
  // C: اعتماد الإشعار الدائن بقى إعلانه billing.creditNoteApprove (قرار أحمد ٧ ديسمبر ٢٠٢٦) — البوابة بتقبل الاتنين، والدور لسه مالك/إدارة.
  C: { route: ['billing.recordPayment', 'billing.creditNoteApprove'], grants: ['billing.read', 'billing.recordPayment', 'billing.creditNoteApprove'], roles: ['owner', 'admin'], ownerOnly: false },
  /** CN: تأكيد الإشعار الدائن — قرار 9 ديسمبر 2026: المحاسب يأكد الإشعار، والمنشئ مايأكدش بنفسه
   *  (guardDistinctConfirmer في credit-notes.ts). بوابة C مشتركة مع إلغاء الفاتورة الصادرة فمتوسّعتش. */
  CN: { route: ['billing.creditNoteApprove'], grants: ['billing.recordPayment'], roles: ['owner', 'admin', 'accountant'], ownerOnly: false, anyRole: true },
  /** E: اعتماد/دفع/إلغاء/إبطال مصروف — مالك وأدمن بس (قرار 9 ديسمبر 2026). الحركة على مصروف مرحّل مش شغل المحاسب،
   *  وledgerAuth جوه الخدمة بيرفضه أصلًا. تعديل **المسودة** مش هنا — بقى بوابة ED (قرار 9 ديسمبر 2026، خلية ٧). */
  E: { route: ['billing.recordPayment'], grants: [...EXPENSE_ACCESS.write.grants], roles: ['owner', 'admin'], ownerOnly: false },
  /** ED: تعديل **مسودة** مصروف — نفس سياسة كتابة المصروف (`EXPENSE_ACCESS.write`)، فالمحاسب بيعدّل مسودته زي أودو.
   *  المصروف المرحّل بيتقفل: `reviseExpense` بيرجّع 409 لأي حالة غير المسودة، والباقي بياخد 403 من نفس البوابة. */
  ED: { route: ['billing.recordPayment'], grants: [...EXPENSE_ACCESS.write.grants], roles: [...EXPENSE_ACCESS.write.roles], ownerOnly: false, expense: true, deniedReason: 'expense_writer_not_permitted' },
  /** EW: **إنشاء** مصروف بسياسة `EXPENSE_ACCESS.write` (قرار ٧ ديسمبر ٢٠٢٦: المحاسب بيسجّل المصروف).
   *  باقي العمليات (تعديل/تأكيد/دفع/إلغاء/إبطال) لسه على Gate E + `ledgerAuth` جوه الخدمة. */
  EW: { route: ['billing.recordPayment'], grants: [...EXPENSE_ACCESS.write.grants], roles: [...EXPENSE_ACCESS.write.roles], ownerOnly: false, expense: true, deniedReason: 'expense_writer_not_permitted' },
  ER: { route: ['billing.recordPayment'], grants: [...EXPENSE_ACCESS.read.grants], roles: [...EXPENSE_ACCESS.read.roles], ownerOnly: false, anyRole: true },
  /** QA-I31 (ruling relayed by the parent): admin may READ the manual ad-spend accounts; every write stays gate A (owner only). */
  AR: { route: ['adSpend.read'], grants: ['adSpend.read', 'billing.recordPayment'], roles: ['owner', 'admin'], ownerOnly: false },
  A: { route: ['adSpend.read', 'adSpend.manage'], grants: ['adSpend.read', 'adSpend.manage', 'billing.recordPayment'], roles: ['owner'], ownerOnly: true },
  /** PR: قراءة المرتبات ومرتبات العاملين — السياسة كلها في contracts/payroll-access (المحاسب يقرأ بس، قرار المالك 6 ديسمبر). */
  PR: { route: ['payroll.read'], grants: [...PAYROLL_ACCESS.read.grants], roles: [...PAYROLL_ACCESS.read.roles], ownerOnly: false, anyRole: true },
  /** V: void / return-to-draft of an issued invoice (Ahmed option A, 1:06 ص) — explicit permission, owner + admin. */
  V: { route: ['billing.voidInvoice'], grants: ['billing.read', 'billing.recordPayment', 'billing.voidInvoice'], roles: ['owner', 'admin'], ownerOnly: false },
  /** RD: الرجوع لمسودة (قرار ٩ ديسمبر ٢٠٢٦) — إعلانه `billing.returnToDraft` مش `billing.voidInvoice`،
   *  لأن دي صلاحية مستقلة: الإلغاء المباشر للصادرة مقفول أصلًا، والرجوع لمسودة هو الطريق الوحيد.
   *  البوابة بتطالب كمان بقراءة الفواتير وتسجيل المدفوعات لأن اللي بيرجّع لازم يشوف المستند ويفهم دفعاته. */
  RD: { route: ['billing.returnToDraft'], grants: ['billing.read', 'billing.recordPayment', 'billing.returnToDraft'], roles: ['owner', 'admin'], ownerOnly: false },
  /** AC: قراءة دليل الحسابات — قرار 5 ديسمبر 2026 (تصويت 4-0): المالك والمحاسب. الكتابة والإعدادات Gate L للمالك. */
  AC: { route: ['billing.read', 'billing.recordPayment'], grants: ['billing.read', 'billing.recordPayment'], roles: ['owner', 'accountant'], ownerOnly: false, anyRole: true },
  /** AF: قراءة أسعار الصرف — المالك والمحاسب (قرار 5 ديسمبر: الإدارة من باقي الأدوار، مخفية وممنوعة 403)؛ تعديل السعر وإعادة الترقيم Gate L للمالك. */
  AF: { route: ['billing.recordPayment'], grants: ['billing.read', 'billing.recordPayment'], roles: ['owner', 'accountant'], ownerOnly: false, anyRole: true },
  /** L: ledger source switches (A05) — owner only, human session, audited by the service. */
  L: { route: ['billing.recordPayment'], grants: ['billing.read', 'billing.recordPayment'], roles: ['owner'], ownerOnly: true },
  /** LR: قراءة مفاتيح المصادر المالية (code/active/updated_at بس) — قرار 5 ديسمبر 2026 (دور المحاسب):
   *  القراءة مسموحة لأي دور عنده الصلاحيات، والتبديل (Gate L) يفضل للمالك. الشاشة بتقرأ الحالة قبل ما ترسم المفاتيح،
   *  والقراءة دي مش كتابة ومبترجّعش أي مبالغ. */
  LR: { route: ['billing.read', 'billing.recordPayment'], grants: ['billing.read', 'billing.recordPayment'], roles: [], ownerOnly: false, anyRole: true },
  PW: { route: ['payroll.manage'], grants: [...PAYROLL_ACCESS.manage.grants], roles: [...PAYROLL_ACCESS.manage.roles], ownerOnly: false },
  /** PV: عكس اعتماد مرتب مدرس — مالك بس، لأنه قيد عكسي في دفتر الحسابات. الأدمن بيعمل باقي المرتبات. */
  PV: { route: ['payroll.manage'], grants: [...PAYROLL_ACCESS.settle.grants], roles: [...PAYROLL_ACCESS.settle.roles], ownerOnly: true },
  /** PS: اعتماد/عكس مرتب عامل — مالك بس، زي ترايجر billing_staff_payroll_settle_owner (0131). */
  PS: { route: ['payroll.manage'], grants: [...PAYROLL_ACCESS.settle.grants], roles: [...PAYROLL_ACCESS.settle.roles], ownerOnly: true },
  /** PP: تسجيل صرف مرتب عامل على سجل معتمد — مالك وأدمن، زي payroll_payments وbilling_staff_payroll_payments_actor. */
  PP: { route: ['payroll.manage'], grants: [...PAYROLL_ACCESS.pay.grants], roles: [...PAYROLL_ACCESS.pay.roles], ownerOnly: false },
  /** GR: قراءة مستندات الصرف الإعلاني — الأدوار كلها في contracts/ad-spend-access (المالك والأدمن والمحاسب والتسويق،
   *  والمبيعات مستثناة). anyRole لأن المحاسب والتسويق مش owner/admin، والبوابة نفسها هي اللي بتحدد الأدوار. */
  GR: { route: ['adSpend.read'], grants: [...AD_SPEND_ACCESS.read.grants], roles: [...AD_SPEND_ACCESS.read.roles], ownerOnly: false, anyRole: true },
  /** GW: ترحيل/تأجيل/تسجيل صرف إعلاني — مالك بس (الترحيل قيد في الدفتر)، والترايجرات في 0039/0040 هي الحارس الأخير. */
  GW: { route: ['adSpend.manage'], grants: [...AD_SPEND_ACCESS.write.grants], roles: [...AD_SPEND_ACCESS.write.roles], ownerOnly: true },
  /** X: تصدير دفتر الحركات — مفتاح صلاحية لوحده `export.full` (قرار أحمد)، بنفس بوابة قراءة الدفتر. */
  X: { route: ['export.full'], grants: ['billing.read', 'billing.recordPayment'], roles: ['owner', 'admin'], ownerOnly: false },
} as const satisfies Record<string, Gate>;
export type GateName = keyof typeof GATES;
// سبب مكتوب (not_permitted) عشان رسالة الـ403 تكون عربية من reason-text مش تفصيل إنجليزي — عقد خطأ الـAPI الموحّد.
// سبب الرفض بييجي من البوابة: بوابة المصروف بتقول مين المسموح له، مش «مش مسموح» وخلاص.
const denied = (reason: ApiErrorReason = 'not_permitted'): never => { throw new ApiError('forbidden', 'ledger administration required', reason); };
export const notFound = (message: string, reason?: ApiErrorReason): never => { throw new ApiError('not_found', message, reason); };

function routeAuth(c: C): Authorization {
  const auth = c.var.auth;
  if (!auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again');
  return auth;
}
/** Pure gate check (unit-testable layer by layer): route key, scope all, human role, every grant on the real role. No DB access. */
export function assertGate(gate: Gate, auth: Authorization, lookup?: (role: Role, p: Permission) => string | null) {
  const p = auth.principal;
  const no = () => denied(gate.deniedReason);
  if (p.kind !== 'user') return no();
  if (!gate.route.includes(auth.permission)) return no();
  if (auth.scope !== 'all') return no();
  if (gate.roles.length > 0 && !gate.roles.includes(p.role)) return no();
  for (const g of gate.grants) if ((lookup ? lookup(p.role, g) : effectiveScope(p, g)) !== 'all') return no();
  return p;
}
/** Administrative finance context: gate verified on the real principal, then live ledgerAuth (ownerOnly per gate) before any financial read. */
export async function gateCtx(c: C, gate: Gate, lookup?: (role: Role, p: Permission) => string | null): Promise<Ctx> {
  const p = assertGate(gate, routeAuth(c), lookup);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const ctx: Ctx = { db: c.env.DB, tx: c.var.tx, now: new Date(), appEnv:c.env.APP_ENV, auth: { principal: p, permission: 'billing.recordPayment', scope: 'all' } };
  // البوابة اللي سياستها EXPENSE_ACCESS.write بتستخدم بوابة المصروف، مش بوابة إدارة الدفتر.
  if (gate.expense) await expenseWriteAuth(ctx); else await ledgerAuth(ctx, gate.ownerOnly, false, gate.anyRole === true);
  return ctx;
}
export const financeCtx = (c: C, name: GateName) => gateCtx(c, GATES[name]);
/** قراءة مالية: نفس بوابة الصلاحية من غير شرط الدور ومن غير ledgerAuth الإداري — الخدمة نفسها بتفحص المستخدم الحقيقي (ledgerAuth anyRole). */
export async function financeReadCtx(c: C, name: GateName, lookup?: (role: Role, p: Permission) => string | null): Promise<Ctx> {
  const p = assertGate(GATES[name], routeAuth(c), lookup);
  return { db: c.env.DB, tx: c.var.tx, now: new Date(), appEnv: c.env.APP_ENV, auth: { principal: p, permission: 'billing.recordPayment', scope: 'all' } };
}
// م229 (رِلي المنسق 3:21:01 م، بند 4): سياق مرتبات العاملين بصلاحية payroll.* — gate زي المدرسين بس الـ ctx نفسه payroll مش billing.
export async function staffPayrollCtx(c: C, write: boolean): Promise<Ctx> {
  const p = assertGate(write ? GATES.PW : GATES.PR, routeAuth(c));
  return { db: c.env.DB, tx: c.var.tx, now: new Date(), appEnv: c.env.APP_ENV, auth: { principal: p, permission: write ? 'payroll.manage' : 'payroll.read', scope: 'all' } };
}

/** GET handlers run on a read-only Tx; services that stage read assertions (discountPolicy) get a discard shim, never committed. */
export function readShim(ctx: Ctx): Ctx {
  const actor = ctx.tx.actor, no = (): never => { throw new ApiError('internal', REASON_TEXT.unexpected, 'unexpected'); };
  const tx: Tx = { actor, pending: 0, assert() { return tx; }, run: no, append: no, expect: no, emit: no, enqueueJob: no, commit: no } as unknown as Tx;
  return { ...ctx, tx };
}
const OWN_USER = "SELECT 1 FROM users WHERE id=?1 AND role='teacher' AND active=1 AND deleted_at IS NULL";
const OPEN_SUSPENSION = 'SELECT 1 FROM teacher_suspensions WHERE user_id=?1 AND lifted_at IS NULL AND deleted_at IS NULL LIMIT 1';
/** PO: teacher-own payroll. Never ledgerAuth and never a fabricated admin principal; teacher_id comes from the session only. */
export async function ownTeacher(c: C, lookup?: (role: Role, p: Permission) => string | null): Promise<{ db: D1Database; teacherId: string }> {
  const auth = routeAuth(c), p = auth.principal;
  if (p.kind !== 'user' || p.role !== 'teacher' || auth.permission !== 'payroll.read' || auth.scope !== 'own' || (lookup ? lookup(p.role, 'payroll.read') : effectiveScope(p, 'payroll.read')) !== 'own') return denied();
  const db = c.env.DB;
  if (!await db.prepare(OWN_USER).bind(p.userId).first() || await db.prepare(OPEN_SUSPENSION).bind(p.userId).first()) return denied();
  const rows = (await db.prepare(TEACHER_IDS_OF_USER_SQL + ' LIMIT 2').bind(p.userId).all<{ id: string }>()).results;
  if (rows.length !== 1) return notFound('linked teacher profile unavailable');
  return { db, teacherId: rows[0]!.id };
}
export function pathId(c: C): string { const id = c.req.param('id'); if (!isId(id)) return invalid(PATH_ID_TEXT, 'field_invalid_format', 'id'); return id; }
export function noQuery(c: C, allowed: readonly string[] = []) {
  const q = c.req.queries();
  // قرار الرسائل ٧ ديسمبر ٢٠٢٦: مفيش نص إنجليزي ولا رفض مجهول — الرسالة بتسمّي البارامتر الغلط والبديل المتاح.
  const bad = Object.keys(q).find((k) => !allowed.includes(k) || q[k]?.length !== 1);
  // النص من المصدر الواحد (REASON_TEXT) واسم البارامتر بيتحمل في الحقل `field` عشان الشاشة تقدر تسمّيه.
  if (bad) return invalid(REASON_TEXT.query_param_unsupported, 'query_param_unsupported', bad);
  return q;
}
export function body(v: unknown): Record<string, unknown> { if (!v || typeof v !== 'object' || Array.isArray(v)) return invalid('invalid request body'); return v as Record<string, unknown>; }
/** AC-G03: inject the trusted path id; a body id, if the contract carries one, must match exactly. */
export function bindId(v: Record<string, unknown>, field: string, id: string, required: boolean) {
  if (Object.prototype.hasOwnProperty.call(v, field)) { if (v[field] !== id) return invalid('path and body id differ'); }
  else if (required) return invalid(field + ' required');
  return { ...v, [field]: id };
}
