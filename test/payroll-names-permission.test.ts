// قرار الأغلبية 6 ديسمبر 2026: المرتبات إجمالي فقط — أسماء الموظفين ورا payroll.names.read.
// الإخفاء على السيرفر: الاسم بيتقرأ من قاعدة البيانات بس لو الحساب عنده الصلاحية.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { ROLE_GRANTS } from '../src/contracts/permissions';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { ulid } from '../src/shared/ulid';
import { createPayroll } from '../src/modules/billing/payroll';
import { listPayroll, readPayrollDetail } from '../src/modules/billing/finance-payroll';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { resetFamilies } from './support/families-harness';

const at = '2026-01-15T12:00:00.000Z', now = new Date(at), day = '2026-01-14';
const owner: Principal = { kind: 'user', userId: 'u_owner', role: 'owner' };
const admin: Principal = { kind: 'user', userId: 'u_admin', role: 'admin' };
const accountant: Principal = { kind: 'user', userId: 'u_acc', role: 'accountant' };
function ctx(p: Principal = admin, permission: 'billing.recordPayment' | 'payroll.read' = 'billing.recordPayment'): Ctx { return { db: env.DB, now, auth: authorize(p, permission)!, tx: new TxImpl({ db: env.DB, module: def, actor: p.kind === 'user' ? `user:${p.userId}` : `service:${p.tokenId}`, now: () => now }) }; }
const run = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).run();
const tables = ['payroll_payments', 'payroll_history', 'payroll_documents'];
async function cleanup() {
  const db = env.DB, names = [...tables.map(t => 'billing_' + t + '_no_delete')];
  const defs = await Promise.all(names.map(n => db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{ sql: string }>()));
  await db.batch([...names.map(n => db.prepare('DROP TRIGGER ' + n)), ...tables.map(t => db.prepare('DELETE FROM ' + t)),
    db.prepare("DELETE FROM journal_lines WHERE entry_id IN (SELECT id FROM journal_entries WHERE source_type='payroll_accrual')"),
    db.prepare("DELETE FROM journal_entries WHERE source_type='payroll_accrual'"),
    db.prepare("UPDATE financial_source_types SET active=0,updated_at='2026-01-01T00:00:00.000Z' WHERE code='payroll_accrual'"),
    db.prepare("DELETE FROM teachers WHERE name GLOB 'Fictional names-permission *'"),
    ...defs.filter(d => !!d?.sql).map(d => db.prepare(d!.sql))]);
}
let teacherId = '';
async function seed() {
  await resetFamilies();
  await cleanup();
  teacherId = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,active,created_at,updated_at) VALUES(?1,'Fictional names-permission teacher','male',600,1,?2,?2)", teacherId, at);
  const s = await env.DB.prepare("SELECT updated_at FROM financial_source_types WHERE code='payroll_accrual'").first<{ updated_at: string }>();
  await setFinancialSourceActive(ctx(owner), { source_type: 'payroll_accrual', active: true, expected_updated_at: s!.updated_at });
  await createPayroll(ctx(admin), { payroll: { category_code: 'teacher_pay', currency: 'USD', amount: 1000, period_start: '2026-01-01', period_end: day, teacher_id: teacherId }, idempotency_key: crypto.randomUUID() });
}
beforeEach(seed);
afterEach(cleanup);

describe('payroll names permission', () => {
  it('is granted to the owner and the admin only, never the accountant', () => {
    expect(ROLE_GRANTS.owner['payroll.names.read']).toBe('all');
    expect(ROLE_GRANTS.admin['payroll.names.read']).toBe('all');
    expect(ROLE_GRANTS.accountant['payroll.names.read']).toBeUndefined();
    expect(ROLE_GRANTS.teacher['payroll.names.read']).toBeUndefined();
  });
  it('sends teacher names to the owner and hides them from the accountant in the list', async () => {
    const asOwner = await listPayroll(ctx(owner, 'payroll.read'), {});
    const asAccountant = await listPayroll(ctx(accountant, 'payroll.read'), {});
    expect(asOwner.rows).toHaveLength(1);
    expect(asOwner.rows[0]!.teacher_name).toBe('Fictional names-permission teacher');
    expect(asAccountant.rows).toHaveLength(1);
    expect(asAccountant.rows[0]!.teacher_name).toBeUndefined();
    expect(Object.keys(asAccountant.rows[0]!)).not.toContain('teacher_name');
    // الإجماليات نفسها بتوصل للاتنين — اللي بيتخفي الاسم بس.
    expect(asAccountant.rows[0]!.amount).toBe(asOwner.rows[0]!.amount);
  });
  it('hides the name in the detail view too', async () => {
    const list = await listPayroll(ctx(owner, 'payroll.read'), {});
    const id = list.rows[0]!.payroll_id;
    const asOwner = await readPayrollDetail(ctx(owner, 'payroll.read'), id);
    const asAccountant = await readPayrollDetail(ctx(accountant, 'payroll.read'), id);
    expect(asOwner.row.teacher_name).toBe('Fictional names-permission teacher');
    expect(asAccountant.row.teacher_name).toBeUndefined();
  });
});
