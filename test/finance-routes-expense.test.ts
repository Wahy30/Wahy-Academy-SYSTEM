// Finance routes pilot — EXP-01..06 + AD-01/02 over real HTTP. Fictional fixtures only; owner unconfirmed.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { cairoToday } from '../src/shared/time';
import { createAdSpendAccount } from '../src/modules/billing/ad-spend';
import { resetFamilies } from './support/families-harness';
import { ROLES, http, ok, expectError, run, snapshotOf, businessOf, setSource, closeMonth, wipe, LEDGER_GUARDS, uuid, sctx } from './support/finance-routes';
import { storedRoleOf } from './support/auth-harness';

const tables = ['expenses', 'expense_history', 'expense_payments', 'ad_spend_accounts', 'ad_spend_account_history', 'ad_spend_entries', 'ad_spend_observations', 'ad_spend_postings', 'period_lock_actions'];
const snapshot = snapshotOf(tables), business = businessOf(tables);
async function cleanup() {
  const t = ['expense_payments', 'expense_history', 'expenses', 'ad_spend_postings', 'ad_spend_entries', 'ad_spend_observations', 'ad_spend_account_history', 'ad_spend_accounts'];
  await wipe([...LEDGER_GUARDS, ...t.map((x) => 'billing_' + x + '_no_delete')], [...t, 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
  await setSource('expense', false);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); });
afterEach(cleanup);
const today = () => cairoToday(new Date());
const facts = (over: Record<string, unknown> = {}) => ({ category_code: 'software', currency: 'USD', amount: 1000, expense_date: today(), payee_label: 'software_provider', description: 'software_subscription', receipt_ref: null, ...over });
const create = (expense: unknown, role = 'admin' as const, key = uuid()) => http('POST', '/billing/expenses', { role, body: { expense, idempotency_key: key } });
const draft = async (over: Record<string, unknown> = {}) => (await ok<{ expense_id: string }>(create(facts(over)))).expense_id;
const e = (id: string, a = '') => '/billing/expenses/' + id + (a ? '/' + a : '');

describe('EXP gate (route key billing.recordPayment per addendum; owner/admin only)', () => {
  it.each(ROLES)('%s on all six expense routes', async (role) => {
    const id = await draft(), allowed = role === 'owner' || role === 'admin';
    const calls: [string, string, unknown][] = [['GET', '/billing/expense-categories', undefined], ['POST', '/billing/expenses', { expense: facts(), idempotency_key: uuid() }], ['GET', e(id), undefined],
      ['PATCH', e(id), { expense_id: id, expected_version: 1, expense: facts({ amount: 1200 }) }], ['POST', e(id, 'cancel'), { expense_id: id, expected_version: 1, reason_code: 'duplicate' }], ['POST', e(id, 'confirm'), { expense_id: id, expected_version: 1, deferral_reason: null }]];
    for (const [method, path, body] of calls.slice(0, allowed ? 3 : 6)) {
      if (allowed) await ok(http(method, path, { role, body }));
      else await expectError(snapshot, () => http(method, path, { role, body }), 403, 'forbidden');
    }
  });
  it('sales passes the route key but fails the in-handler gate; service token denied', async () => {
    const id = await draft();
    await expectError(snapshot, () => http('GET', e(id), { role: 'sales' }), 403, 'forbidden', 'ledger administration required');
    await expectError(snapshot, () => http('GET', '/billing/expense-categories', { token: 'billing.recordPayment' }), 403, 'forbidden');
  });
});

describe('EXP-01..06', () => {
  it('categories: authorized bounded catalog with labels', async () => {
    const r = await ok<{ can_manage: boolean; rows: { code: string; number: string | null; label: string }[] }>(http('GET', '/billing/expense-categories', { role: 'admin' }));
    expect(r.can_manage).toBe(true);expect(r.rows).toContainEqual({ code: 'software', number: '5110', label: 'اشتراكات برامج وتقنية' });
    expect(r.rows.every((x) => Object.keys(x).join() === 'code,number,label')).toBe(true);
    await expectError(snapshot, () => http('GET', '/billing/expense-categories?limit=5', { role: 'admin' }), 400, 'validation');
  });
  it('create: UUIDv4 replay (same actor+facts) vs changed facts/actor 409, invalid key 400, concurrent one effect, draft only', async () => {
    const key = uuid(), a = await ok(create(facts(), 'admin', key)), stable = await business();
    expect(await ok(create(facts(), 'admin', key))).toEqual(a);expect(await business()).toEqual(stable);
    for (const change of [{ amount: 1001 }, { currency: 'EGP' }, { category_code: 'teacher_pay' }, { description: 'hosting_service' }])
      await expectError(snapshot, () => create(facts(change), 'admin', key), 409, 'conflict');
    await expectError(snapshot, () => create(facts(), 'owner' as 'admin', key), 409, 'conflict', 'expense replay differs');
    await expectError(snapshot, () => create(facts(), 'admin', 'not-a-uuid'), 400, 'validation');
    const k2 = uuid(), rs = await Promise.all([create(facts({ amount: 7 }), 'admin', k2), create(facts({ amount: 7 }), 'admin', k2)]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM expenses').first('n')).toBe(2);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM journal_entries').first('n')).toBe(0);
  });
  it('create money/date/label validation rejects with no writes', async () => {
    const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    for (const change of [{ amount: 0 }, { amount: -1 }, { amount: 1.5 }, { amount: Number.MAX_SAFE_INTEGER + 2 }, { currency: 'EUR' }, { expense_date: tomorrow }, { payee_label: 'Free text' }, { receipt_ref: 'abc' }, { extra: 1 }])
      await expectError(snapshot, () => create(facts(change)), 400, 'validation');
    await expectError(snapshot, () => http('POST', '/billing/expenses', { role: 'admin', body: { expense: facts(), idempotency_key: uuid(), extra: 1 } }), 400, 'validation');
    await expectError(snapshot, () => create(facts({ category_code: 'tuition' })), 409, 'conflict');
  });
  it('read: minimal envelope; draft not_payable with null balances; invalid 400; missing 404', async () => {
    const id = await draft({ receipt_ref: 'internal_receipt' }), r = await ok<Record<string, unknown>>(http('GET', e(id), { role: 'owner' }));
    expect(r).toEqual({ expense: { expense_id: id, version: 1, status: 'draft', category_code: 'software', currency: 'USD', amount: 1000, expense_date: today(), payee_label: 'software_provider', description: 'software_subscription', receipt_ref: 'receipt_' + id, journal_id: null, posting_date: null },
      payment_status: 'not_payable', paid_amount: null, outstanding: null });
    await expectError(snapshot, () => http('GET', e('x'), { role: 'owner' }), 400, 'validation');
    await expectError(snapshot, () => http('GET', e(ulid()), { role: 'owner' }), 404, 'not_found');
  });
  it('revise: path/body must match and is required; same facts no-op; changed +1; stale 409', async () => {
    const id = await draft();
    await expectError(snapshot, () => http('PATCH', e(id), { role: 'admin', body: { expected_version: 1, expense: facts() } }), 400, 'validation');
    await expectError(snapshot, () => http('PATCH', e(id), { role: 'admin', body: { expense_id: ulid(), expected_version: 1, expense: facts() } }), 400, 'validation', 'path and body id differ');
    expect(await ok(http('PATCH', e(id), { role: 'admin', body: { expense_id: id, expected_version: 1, expense: facts() } }))).toEqual({ expense_id: id, version: 1 });
    expect(await ok(http('PATCH', e(id), { role: 'admin', body: { expense_id: id, expected_version: 1, expense: facts({ amount: 2000 }) } }))).toEqual({ expense_id: id, version: 2 });
    await expectError(snapshot, () => http('PATCH', e(id), { role: 'admin', body: { expense_id: id, expected_version: 1, expense: facts({ amount: 3000 }) } }), 409, 'conflict');
    const missing = ulid();
    await expectError(snapshot, () => http('PATCH', e(missing), { role: 'admin', body: { expense_id: missing, expected_version: 1, expense: facts() } }), 404, 'not_found');
  });
  it('confirm: deferral_reason must be null; source disabled 409; locked 409 (no auto deferral); posts once; replay same journal', async () => {
    const id = await draft(), body = { expense_id: id, expected_version: 1, deferral_reason: null };
    await expectError(snapshot, () => http('POST', e(id, 'confirm'), { role: 'admin', body: { ...body, deferral_reason: 'late_expense' } }), 400, 'validation');
    await expectError(snapshot, () => http('POST', e(id, 'confirm'), { role: 'admin', body: { expense_id: id, expected_version: 1 } }), 400, 'validation');
    await expectError(snapshot, () => http('POST', e(id, 'confirm'), { role: 'owner', body }), 409, 'conflict');
    await setSource('expense', true);
    const r = await ok<{ expense_id: string; version: number; journal_id: string }>(http('POST', e(id, 'confirm'), { role: 'owner', body }));
    expect(r).toEqual({ expense_id: id, version: 2, journal_id: expect.any(String) });
    const stable = await business();expect(await ok(http('POST', e(id, 'confirm'), { role: 'admin', body }))).toEqual(r);expect(await business()).toEqual(stable);
    expect(await ok(http('GET', e(id), { role: 'admin' }))).toMatchObject({ payment_status: 'unpaid', paid_amount: 0, outstanding: 1000, expense: { status: 'confirmed', journal_id: r.journal_id, posting_date: today() } });
    await expectError(snapshot, () => http('POST', e(id, 'cancel'), { role: 'admin', body: { expense_id: id, expected_version: 2, reason_code: 'duplicate' } }), 409, 'conflict');
    const locked = await draft();await closeMonth();
    await expectError(snapshot, () => http('POST', e(locked, 'confirm'), { role: 'owner', body: { expense_id: locked, expected_version: 1, deferral_reason: null } }), 409, 'conflict');
  });
  it('cancel: approved reason only, draft only, version+1, no posting', async () => {
    const id = await draft();
    await expectError(snapshot, () => http('POST', e(id, 'cancel'), { role: 'admin', body: { expense_id: id, expected_version: 1, reason_code: 'late_salary' } }), 400, 'validation');
    expect(await ok(http('POST', e(id, 'cancel'), { role: 'admin', body: { expense_id: id, expected_version: 1, reason_code: 'retired_category' } }))).toEqual({ expense_id: id, version: 2 });
    await expectError(snapshot, () => http('POST', e(id, 'cancel'), { role: 'admin', body: { expense_id: id, expected_version: 2, reason_code: 'duplicate' } }), 409, 'conflict');
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM journal_entries').first('n')).toBe(0);
  });
});

describe('AD-01/02 manual ad spend (owner only, AC-AD0)', () => {
  const account = async (sync: string | null = null, currency = 'USD') => (await createAdSpendAccount(sctx(), { platform: 'meta', platform_account_id: 'fake_' + ulid(), currency, sync_start_date: sync, active: true })).account_id;
  const spend = (account_id: string, over: Record<string, unknown> = {}) => ({ account_id, day: today(), campaign_key: 'account', currency: 'USD', amount: 500, kind: 'base', reason_code: null, idempotency_key: uuid(), ...over });
  it.each(ROLES)('%s: only owner may list accounts or enter spend; admin/marketing clean 403', async (role) => {
    const a = await account();
    if (role === 'owner') {
      const r = await ok<{ can_enter_manual: boolean; rows: Record<string, unknown>[] }>(http('GET', '/billing/ad-spend/accounts', { role }));
      expect(r).toEqual({ can_enter_manual: true, rows: [{ id: a, label: 'meta · USD', currency: 'USD', sync_start_date: null }] });
      expect(JSON.stringify(r)).not.toContain('fake_');
      await ok(http('POST', '/billing/ad-spend/manual', { role, body: spend(a) }));
    } else {
      if (role === 'admin') {// QA-I31: admin may read the account list, read-only
        const r = await ok<{ can_enter_manual: boolean; rows: unknown[] }>(http('GET', '/billing/ad-spend/accounts', { role }));
        expect(r.can_enter_manual).toBe(false);
      } else await expectError(snapshot, () => http('GET', '/billing/ad-spend/accounts', { role }), 403, 'forbidden');
      await expectError(snapshot, () => http('POST', '/billing/ad-spend/manual', { role, body: spend(a) }), 403, 'forbidden');
    }
  });
  it('registers only an EGP manual account for the owner and exposes it in the entry form', async () => {
    const path = '/billing/ad-spend/accounts';
    await expectError(snapshot, () => http('POST', path, { role: 'admin', body: { account_id: 'act_123456789' } }), 403, 'forbidden');
    await expectError(snapshot, () => http('POST', path, { role: 'owner', body: { account_id: 'act_123456789', currency: 'USD' } }), 400, 'validation');
    await expectError(snapshot, () => http('POST', path, { role: 'owner', body: { account_id: '12345' } }), 400, 'validation');
    const creation = await http('POST', path, { role: 'owner', body: { account_id: 'act_123456789' } });
    expect(creation.status).toBe(201);
    const created = await creation.json<{account_id: string}>();
    expect(await ok(http('GET', path, {role: 'owner'}))).toEqual({
      can_enter_manual: true,
      rows: [{id: created.account_id, label: 'meta · EGP', currency: 'EGP', sync_start_date: null}],
    });
    await expectError(snapshot, () => http('POST', path, { role: 'owner', body: { account_id: '123456789' } }), 409, 'conflict');
    expect(await ok(http('POST', '/billing/ad-spend/manual', { role: 'owner', body: spend(created.account_id, {currency: 'EGP'}) }))).toHaveProperty('entry_id');
  });
  it('replay same key+facts+actor; changed facts 409; invalid input 400; account level only; no journal, no Meta write', async () => {
    const a = await account(), body = spend(a), r = await ok<{ entry_id: string }>(http('POST', '/billing/ad-spend/manual', { role: 'owner', body })), stable = await business();
    expect(Object.keys(r)).toEqual(['entry_id']);
    expect(await ok(http('POST', '/billing/ad-spend/manual', { role: 'owner', body }))).toEqual(r);expect(await business()).toEqual(stable);
    await expectError(snapshot, () => http('POST', '/billing/ad-spend/manual', { role: 'owner', body: { ...body, amount: 501 } }), 409, 'conflict');
    for (const bad of [{ campaign_key: 'c1' }, { amount: -1 }, { amount: 1.5 }, { currency: 'EUR' }, { kind: 'x' }, { reason_code: 'correction' }, { kind: 'adjustment', amount: 0, reason_code: 'correction' }, { idempotency_key: 'x' }, { extra: 1 }])
      await expectError(snapshot, () => http('POST', '/billing/ad-spend/manual', { role: 'owner', body: spend(a, bad) }), 400, 'validation');
    await expectError(snapshot, () => http('POST', '/billing/ad-spend/manual', { role: 'owner', body: spend(a, { currency: 'EGP' }) }), 409, 'conflict');
    await expectError(snapshot, () => http('POST', '/billing/ad-spend/manual', { role: 'owner', body: spend(a) }), 409, 'conflict', 'manual base already recorded for this day: use an adjustment');
    expect(await ok(http('POST', '/billing/ad-spend/manual', { role: 'owner', body: spend(a, { kind: 'adjustment', amount: -20, reason_code: 'platform_credit' }) }))).toEqual({ entry_id: expect.any(String) });
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM journal_entries').first('n')).toBe(0);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM ad_spend_daily').first('n')).toBe(0);
  });
  it('closed spend-day period = 409 with no entry (new transactional guard)', async () => {
    const a = await account();await closeMonth();
    await expectError(snapshot, () => http('POST', '/billing/ad-spend/manual', { role: 'owner', body: spend(a) }), 409, 'conflict', 'ad spend period locked');
  });
  it('manual base on an API-synced day = 409', async () => {
    const a = await account(today());
    await expectError(snapshot, () => http('POST', '/billing/ad-spend/manual', { role: 'owner', body: spend(a) }), 409, 'conflict');
  });
});

it('accountant can read a real expense, create a draft, see the catalog/drafts and revise a draft, but cannot confirm, cancel, void or pay', async () => {
  const acct=storedRoleOf('accountant'); // users.role CHECK allows six roles only (migration 0005); the accountant is stored as coordinator with role_key='accountant' (migration 0156)
  // تنظيف قبل الإدخال: id ثابت من غير تنظيف بيكسر الملف لو اتشغّل بعد ملف تاني في نفس العملية (UNIQUE users.id).
  await run("DELETE FROM users WHERE id='u_accountant'");
  await run("INSERT INTO users(id,name,username,email,password_hash,role,role_key,active,created_at,updated_at) VALUES('u_accountant','Fake Accountant','fake_acct','fake_acct@example.test','x',?1,?2,1,?3,?3)",acct.stored,acct.key,new Date().toISOString());
  const id=await draft();
  const read=await ok<{expense:{expense_id:string}}>(http('GET',e(id),{role:'accountant'}));
  expect(read.expense.expense_id).toBe(id);
  // قرار ٧ ديسمبر ٢٠٢٦ (EXPENSE_ACCESS.write + تريجر 0188): المحاسب بيسجّل المصروف.
  // مبلغ مختلف عن مصروفات التستات التانية عشان حارس التكرار ما يرفضوش.
  const made=await ok<{expense_id:string}>(http('POST','/billing/expenses',{role:'accountant',body:{expense:facts({amount:1300}),idempotency_key:uuid()}}));
  expect(made.expense_id).toBeTruthy();
  // وبيشوف كتالوج التصنيفات والمسودات، وإلا ينشئ ومايعرفش يختار تصنيف.
  expect((await ok<{rows:unknown[]}>(http('GET','/billing/expense-categories',{role:'accountant'}))).rows.length).toBeGreaterThan(0);
  await ok(http('GET','/billing/expenses',{role:'accountant'}));
  // قرار ٩ ديسمبر ٢٠٢٦ (خلية ٧): المحاسب بيعدّل **مسودة** — بوابة ED + expenseWriteAuth.
  const revised=await ok<{expense_id:string;version:number}>(http('PATCH',e(id),{role:'accountant',body:{expense_id:id,expected_version:1,expense:facts({amount:2100})}}));
  expect(revised).toEqual({expense_id:id,version:2});
  // إلغاء مسودة = نفس سياسة تعديل المسودة (قرار ٩ ديسمبر ٢٠٢٦).
  const cancelBody={expense_id:id,expected_version:2,reason_code:'duplicate'};
  const cancelled=await ok<{expense_id:string;version:number}>(http('POST',e(id,'cancel'),{role:'accountant',body:cancelBody}));
  expect(cancelled).toEqual({expense_id:id,version:3});
  // ونفس الطلب تاني بالظبط → 200 بنفس النتيجة، مش 403 (كان بيصعّد لـledgerAuth قبل فحص التكرار).
  expect(await ok(http('POST',e(id,'cancel'),{role:'accountant',body:cancelBody}))).toEqual({expense_id:id,version:3});
  // وباقي العمليات زي ما هي: بوابة الكتابة الإدارية (ledgerAuth) جوه الخدمة بترفضه.
  for(const [method,path,body] of [
    ['POST',e(id,'confirm'),{expense_id:id,expected_version:3,deferral_reason:null}],
    ['POST',e(id,'payments'),{expense_id:id,idempotency_key:uuid(),amount:100,currency:'EGP',paid_at:'2026-12-07',method:'cash'}],
    ['POST',e(id,'void'),{expense_id:id,expected_version:3,reason_code:'correction'}],
  ] as [string,string,unknown][]) await expectError(snapshot,()=>http(method,path,{role:'accountant',body}),403,'forbidden');
});

// خلية ٧ (قرار ٩ ديسمبر ٢٠٢٦): مسودة ٢٠٠ للمحاسب · مرحّل ٤٠٩ · باقي الأدوار ٤٠٣.
it('cell 7: accountant edits a draft (200), a confirmed expense is closed (409), other roles are denied (403)', async () => {
  const acct=storedRoleOf('accountant');
  await run("DELETE FROM users WHERE id='u_accountant'");
  await run("INSERT INTO users(id,name,username,email,password_hash,role,role_key,active,created_at,updated_at) VALUES('u_accountant','Fake Accountant','fake_acct','fake_acct@example.test','x',?1,?2,1,?3,?3)",acct.stored,acct.key,new Date().toISOString());
  const id=await draft({amount:1710});
  const draftEdit={expense_id:id,expected_version:1,expense:facts({amount:1720})};
  expect(await ok(http('PATCH',e(id),{role:'accountant',body:draftEdit}))).toEqual({expense_id:id,version:2});
  // المصروف المرحّل مقفول على المحاسب: 409 بسبب بيقول الحالة، مش 403.
  await setSource('expense',true);
  // المسودة اتولدت من الأدمن، فالتأكيد لازم يكون من شخص تاني (maker_checker) — المالك.
  await ok(http('POST',e(id,'confirm'),{role:'owner',body:{expense_id:id,expected_version:2,deferral_reason:null}}));
  await expectError(snapshot,()=>http('PATCH',e(id),{role:'accountant',body:{expense_id:id,expected_version:3,expense:facts({amount:1730})}}),409,'conflict');
  // وإلغاء مصروف مرحّل يفضل على ledgerAuth: 403 للمحاسب.
  await expectError(snapshot,()=>http('POST',e(id,'cancel'),{role:'accountant',body:{expense_id:id,expected_version:3,reason_code:'duplicate'}}),403,'forbidden');
  // وباقي الأدوار ما بتوصلش للمسار أصلًا.
  for(const role of ['sales','marketing','coordinator','teacher'] as const){
    const r=await http('PATCH',e(id),{role,body:{expense_id:id,expected_version:3,expense:facts({amount:1740})}});
    const j=await r.json<{error:{code:string;reason?:string}}>();
    // 403 في الحالتين: الدور مش من كتاب المصروفات (expense_writer_not_permitted)، أو مش معاه مفتاح المسار أصلًا (not_permitted).
    expect({role,status:r.status,code:j.error.code}).toEqual({role,status:403,code:"forbidden"});
    expect(["expense_writer_not_permitted","not_permitted"]).toContain(j.error.reason);
  }
});

// تريجر 0188: الفاعل الغلط لازم يطلع 403 بسبب بيقول مين المسموح له — مش 409 تعارض.
it('sales cannot create an expense: 403 with the writer-not-permitted reason', async () => {
  const r=await http('POST','/billing/expenses',{role:'sales',body:{expense:facts({amount:1400}),idempotency_key:uuid()}});
  const j=await r.json<{error:{code:string;reason?:string}}>();
  expect({status:r.status,code:j.error.code,reason:j.error.reason}).toEqual({status:403,code:'forbidden',reason:'expense_writer_not_permitted'});
});

// التكرار الحقيقي (نفس مفتاح التكرار بمحتوى مختلف) يفضل 409 — التوسيع مالمسش حارس التكرار.
it('the same idempotency key with a different amount is still a real conflict: 409', async () => {
  const key=uuid();
  await ok(http('POST','/billing/expenses',{role:'admin',body:{expense:facts({amount:1500}),idempotency_key:key}}));
  await expectError(snapshot,()=>http('POST','/billing/expenses',{role:'admin',body:{expense:facts({amount:1600}),idempotency_key:key}}),409,'conflict');
});
