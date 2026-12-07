// 02n: قائمة مسودات المصروفات (GET /billing/expenses) — قراءة (owner/admin/accountant) وكتابة owner/admin بس، مسودات فقط، إسقاط محدود. Fictional fixtures only.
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
  await setSource('expense', false); await setSource('journal_reversal', false);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); });
afterEach(cleanup);
const today = () => cairoToday(new Date());
const facts = (over: Record<string, unknown> = {}) => ({ category_code: 'software', currency: 'USD', amount: 1000, expense_date: today(), payee_label: 'software_provider', description: 'software_subscription', receipt_ref: null, ...over });
const create = (expense: unknown, role = 'admin' as const, key = uuid()) => http('POST', '/billing/expenses', { role, body: { expense, idempotency_key: key } });
const draft = async (over: Record<string, unknown> = {}) => (await ok<{ expense_id: string }>(create(facts(over)))).expense_id;
const e = (id: string, a = '') => '/billing/expenses/' + id + (a ? '/' + a : '');

const list = (role = 'admin' as const) => http('GET', '/billing/expenses', { role });
describe('02n drafts list', () => {
  it.each(ROLES)('%s: owner/admin بس', async (role) => {
    await draft();
    if (role === 'owner' || role === 'admin') await ok(list(role as 'admin'));
    else await expectError(snapshot, () => list(role as 'admin'), 403, 'forbidden');
  });
  // قرار ٧ ديسمبر ٢٠٢٦ (EXPENSE_ACCESS.write + تريجر 0188): المحاسب بيسجّل مصروف. القايمة فضلت بوابة قراءة (ER)،
  // والإنشاء بقى مسموح — التست كان بيثبّت المنع القديم (403) واتحوّل للعقد الجديد.
  it('المحاسب بيقرا القائمة ويسجّل مصروف — القايمة ER والإنشاء بسياسة EXPENSE_ACCESS.write', async () => {
    const acct = storedRoleOf('accountant');
    await run("DELETE FROM users WHERE id='u_accountant_drafts'");
    await run("INSERT INTO users(id,name,username,email,password_hash,role,role_key,active,created_at,updated_at) VALUES('u_accountant_drafts','Fake Accountant','fake_acct_drafts','fake_acct_drafts@example.test','x',?1,?2,1,?3,?3)",acct.stored,acct.key,new Date().toISOString());
    const id = await draft();
    expect(await ok(http('GET', '/billing/expenses', { role: 'accountant' }))).toMatchObject({ rows: [{ expense_id: id }] });
    expect((await ok<{ expense_id: string }>(http('POST', '/billing/expenses', { role: 'accountant', body: { expense: facts({ amount: 1700 }), idempotency_key: uuid() } }))).expense_id).toBeTruthy();
  });
  it('بترجّع المسودات بس (المؤكد والملغي لأ) بإسقاط آمن من غير journal ولا تاريخ', async () => {
    const a = await draft({ amount: 1100 }), b = await draft({ amount: 1200 }), c = await draft({ amount: 1300 }), k = await draft({ amount: 1400 });
    await setSource('expense', true);
    await ok(http('POST', e(k, 'confirm'), { role: 'owner', body: { expense_id: k, expected_version: 1, deferral_reason: null } })); // مؤكد ← مش مسودة
    await ok(http('POST', e(b, 'cancel'), { role: 'admin', body: { expense_id: b, expected_version: 1, reason_code: 'duplicate' } }));
    const r = await ok<{ rows: Record<string, unknown>[] }>(list());
    const ids = r.rows.map((x) => x.expense_id);
    expect(ids).toContain(a); expect(ids).toContain(c); expect(ids).not.toContain(b); expect(ids).not.toContain(k);
    for (const row of r.rows) {
      expect(Object.keys(row).sort()).toEqual(['amount', 'category_code', 'currency', 'description', 'expense_date', 'expense_id', 'payee_label', 'version']);
    }
  });
  // قرار المنسق ٧ ديسمبر ٢٠٢٦: المسودات بتقبل limit و currency بس، وأي بارامتر تاني بيرفض برسالة
  // بتسمّي البارامتر وبتوجّه للراوت اللي فيه الفلترة الكاملة (/billing/expense-documents).
  it('الاستعلام (query string) مرفوض والعدد محدود', async () => {
    await expectError(snapshot, () => http('GET', '/billing/expenses?status=confirmed', { role: 'admin' }), 400, 'validation', 'البارامتر الغلط اتسمّى في الرسالة');
  });
  it('يقبل limit و currency ويفلتر بيهم', async () => {
    const usd = await draft({ currency: 'USD' }), egp = await draft({ currency: 'EGP' });
    const page = await ok<{ truncated: boolean; rows: { expense_id: string; currency: string }[] }>(http('GET', '/billing/expenses?currency=USD&limit=5', { role: 'admin' }));
    expect(page.rows.length).toBeLessThanOrEqual(5);
    expect(page.rows.every((r) => r.currency === 'USD')).toBe(true);
    expect(page.rows.some((r) => r.expense_id === usd)).toBe(true);
    expect(page.rows.some((r) => r.expense_id === egp)).toBe(false);
    await expectError(snapshot, () => http('GET', '/billing/expenses?limit=0', { role: 'admin' }), 400, 'validation', 'حد الصفحة غلط');
    await expectError(snapshot, () => http('GET', '/billing/expenses?currency=EUR', { role: 'admin' }), 400, 'validation', 'العملة غلط');
  });
});

describe('complete expense documents',()=>{
  const documents='/billing/expense-documents';
  it('preserves every status and gives an exact filtered total beyond the page and beyond 100',async()=>{
    const first=await draft({amount:9000}),confirmed=await draft({amount:2000}),cancelled=await draft({amount:3000}),voided=await draft({amount:4000});
    await setSource('expense',true);
    await ok(http('POST',e(confirmed,'confirm'),{role:'owner',body:{expense_id:confirmed,expected_version:1,deferral_reason:null}}));
    await ok(http('POST',e(cancelled,'cancel'),{role:'admin',body:{expense_id:cancelled,expected_version:1,reason_code:'duplicate'}}));
    await ok(http('POST',e(voided,'confirm'),{role:'owner',body:{expense_id:voided,expected_version:1,deferral_reason:null}}));
    await setSource('journal_reversal',true);
    await ok(http('POST',e(voided,'void'),{role:'admin',body:{expense_id:voided,expected_version:2,reason_code:'correction'}}));
    for(let i=0;i<101;i++) await draft({currency:'EGP',amount:1000+i});
    type Page={total:number;offset:number;limit:number;rows:{expense_id:string;status:string;currency:string}[]};
    const page=(q='')=>ok<Page>(http('GET',documents+q,{role:'owner'}));
    const a=await page('?currency=EGP&limit=80');expect(a.total).toBe(101);expect(a.rows).toHaveLength(80);
    const b=await page('?currency=EGP&limit=80&offset=80');expect(b.total).toBe(101);expect(b.rows).toHaveLength(21);
    expect(new Set([...a.rows,...b.rows].map(r=>r.expense_id)).size).toBe(101);
    expect(await page('?currency=EGP&offset=999')).toMatchObject({total:101,rows:[]});
    const states=await page('?currency=USD');expect(states.total).toBe(4);expect(Object.fromEntries(states.rows.map(r=>[r.expense_id,r.status]))).toEqual({[first]:'draft',[confirmed]:'confirmed',[cancelled]:'cancelled',[voided]:'voided'});
    expect(await page('?status=confirmed')).toMatchObject({total:1,rows:[{expense_id:confirmed,status:'confirmed'}]});
    expect(await page('?q='+encodeURIComponent(first))).toMatchObject({total:1,rows:[{expense_id:first}]});
    expect(await page('?from='+today()+'&to='+today()+'&category=software')).toMatchObject({total:105});
    expect(Object.keys(states.rows[0]!).sort()).toEqual(['amount','category_code','category_label','currency','description','expense_date','expense_id','payee_label','posting_date','status','version']);
  },120000);
  it('allows accountant read only and rejects unauthorized roles, tokens and invalid query parameters',async()=>{
    const acct=storedRoleOf('accountant'); // users.role CHECK allows six roles only (migration 0005); the accountant is stored as coordinator with role_key='accountant' (migration 0156)
    await run("DELETE FROM users WHERE id='u_accountant'");
    await run("INSERT INTO users(id,name,username,email,password_hash,role,role_key,active,created_at,updated_at) VALUES('u_accountant','Fake Accountant','fake_acct','fake_acct@example.test','x',?1,?2,1,?3,?3)",acct.stored,acct.key,new Date().toISOString());
    const id=await draft();
    expect(await ok(http('GET',documents,{role:'accountant'}))).toMatchObject({total:1,rows:[{expense_id:id}]});
    for(const role of ['sales','marketing','coordinator','teacher'] as const) await expectError(snapshot,()=>http('GET',documents,{role}),403,'forbidden');
    await expectError(snapshot,()=>http('GET',documents,{token:'billing.recordPayment'}),403,'forbidden');
    for(const q of ['?status=bad','?limit=81','?offset=-1','?currency=EUR','?from=2026-02-30','?to=2026-01-01&from=2026-02-01','?limit=1&limit=2','?extra=1']) await expectError(snapshot,()=>http('GET',documents+q,{role:'admin'}),400,'validation');
  });
  it('filters by the fixed payee and description enums, counts the filtered set and rejects out-of-list values',async()=>{
    const a=await draft({payee_label:'software_provider',description:'software_subscription'});
    const b=await draft({payee_label:'advertising_platform',description:'advertising_cost'});
    const c=await draft({payee_label:'software_provider',description:'hosting_service'});
    type Page={total:number;rows:{expense_id:string;payee_label:string;description:string}[]};
    const page=(q='')=>ok<Page>(http('GET',documents+q,{role:'admin'}));
    expect((await page('')).total).toBe(3);
    expect((await page('?payee=')).total).toBe(3); // empty value means no filter
    const byPayee=await page('?payee=software_provider');
    expect(byPayee.total).toBe(2);
    expect(byPayee.rows.map(r=>r.expense_id).sort()).toEqual([a,c].sort());
    const byDescription=await page('?description=advertising_cost');
    expect(byDescription.total).toBe(1);
    expect(byDescription.rows[0]!.expense_id).toBe(b);
    const byBoth=await page('?payee=software_provider&description=hosting_service');
    expect(byBoth.total).toBe(1);
    expect(byBoth.rows[0]!.expense_id).toBe(c);
    expect((await page('?payee=software_provider&limit=1')).total).toBe(2); // total is the filtered count, not the page length
    for(const q of ['?payee=some_vendor','?payee=SOFTWARE_PROVIDER','?description=free_text','?description='+encodeURIComponent('وصف حر')]) await expectError(snapshot,()=>http('GET',documents+q,{role:'admin'}),400,'validation');
  });
  it('totals: same filters, per currency, draft+confirmed only, and paging never shrinks them',async()=>{
    // قرار 7 ديسمبر 2026: قايمة مصروفات من غير إجمالي مش أداة محاسب. الإجمالي لكل عملة على نفس الفلتر.
    await draft({amount:1000}); await draft({amount:2500});
    const confirmed=await draft({amount:4000}),cancelled=await draft({amount:900});
    const egp=await draft({currency:'EGP',amount:15000});
    await setSource('expense',true);
    await ok(http('POST',e(confirmed,'confirm'),{role:'owner',body:{expense_id:confirmed,expected_version:1,deferral_reason:null}}));
    await ok(http('POST',e(cancelled,'cancel'),{role:'admin',body:{expense_id:cancelled,expected_version:1,reason_code:'duplicate'}}));
    type Tot={currency:string;amount:number;count:number};
    type Page={total:number;offset:number;limit:number;rows:{expense_id:string;status:string;currency:string}[];totals:Tot[]};
    const page=(q='')=>ok<Page>(http('GET',documents+q,{role:'admin'}));
    const all=await page();
    expect(all.totals).toEqual([{currency:'EGP',amount:15000,count:1},{currency:'USD',amount:7500,count:3}]); // الملغي مش مصروف
    expect(all.rows.map(r=>r.expense_id)).toContain(cancelled); // بس لسه ظاهر في الصفوف
    const paged=await page('?limit=1');
    expect(paged.rows).toHaveLength(1);expect(paged.totals).toEqual(all.totals); // الترحيل مش بيقص الإجمالي
    expect((await page('?currency=USD')).totals).toEqual([{currency:'USD',amount:7500,count:3}]);
    expect((await page('?status=confirmed')).totals).toEqual([{currency:'USD',amount:4000,count:1}]);
    expect((await page('?status=cancelled')).totals).toEqual([]); // فلتر على الملغي = صفر إجمالي
    expect((await page('?q='+encodeURIComponent(egp))).totals).toEqual([{currency:'EGP',amount:15000,count:1}]);
    expect((await page('?from=2026-01-01&to=2026-01-01')).totals).toEqual([]); // بره الفترة
  },120000);
});
