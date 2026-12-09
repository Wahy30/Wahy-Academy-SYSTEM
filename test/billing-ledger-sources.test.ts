// A05 ledger source switches over HTTP: owner only, optimistic version check, audited. Fictional data only.
import { beforeAll,expect,it } from 'vitest';
import { env,resetFamilies } from './support/accounting-review-2';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const list='/api/billing/ledger/sources';
const row=(code:string)=>env.DB.prepare('SELECT active,updated_at FROM financial_source_types WHERE code=?1').bind(code).first<{active:number;updated_at:string}>();
const audits=async()=>(await env.DB.prepare("SELECT action,before_json,after_json FROM audit_log WHERE entity='financial_source_types' ORDER BY at").all()).results;
beforeAll(resetFamilies,120000);

it('lists every source to the owner and admin, with no writes',async()=>{
  const res=await call(frt,'GET',list,{role:'owner'});expect(res.status).toBe(200);
  const body=await res.json() as {sources:{code:string;active:boolean;updated_at:string}[]};
  expect(body.sources.map(s=>s.code)).toEqual(['account_transfer','ad_spend','credit_application','credit_note','expense','expense_payment','fx_conversion','gateway_fee','invoice','journal_reversal','opening_balance','owner_contribution','owner_drawing','payment','payment_reversal','payroll_accrual','payroll_payment','refund','staff_payroll_accrual','staff_payroll_payment']);
  expect(body.sources.every(s=>s.active===false&&typeof s.updated_at==='string')).toBe(true);
  expect((await call(frt,'GET',list)).status).toBe(401);
  // قرار 5 ديسمبر 2026 (دور المحاسب): القراءة لأي دور عنده الصلاحيات — الأدمن بيقرا، والكتابة تحت للمالك بس.
  expect((await call(frt,'GET',list,{role:'admin'})).status).toBe(200);
  for(const role of ['sales','marketing','teacher','coordinator'] as const)expect((await call(frt,'GET',list,{role})).status,role).toBe(403);
  expect((await call(frt,'GET',list,{token:'billing.recordPayment,billing.read'})).status).toBe(403);
  expect(await audits()).toEqual([]);
});

it('owner turns a source on and off with the current version stamp; each change is audited',async()=>{
  const before=(await row('invoice'))!;expect(before.active).toBe(0);
  for(const role of ['admin','sales'] as const){
    const r=await call(frt,'POST','/api/billing/ledger/sources/invoice',{role,body:{active:true,expected_updated_at:before.updated_at}});expect(r.status,role).toBe(403);
  }
  expect((await row('invoice'))!.active).toBe(0);
  const on=await call(frt,'POST','/api/billing/ledger/sources/invoice',{role:'owner',body:{active:true,expected_updated_at:before.updated_at}});
  expect(on.status).toBe(200);const after=(await row('invoice'))!;expect(after.active).toBe(1);
  // Same stamp again is stale now: refused, nothing changes.
  const stale=await call(frt,'POST','/api/billing/ledger/sources/invoice',{role:'owner',body:{active:false,expected_updated_at:before.updated_at}});
  expect(stale.status).toBe(409);expect((await row('invoice'))!.active).toBe(1);
  const off=await call(frt,'POST','/api/billing/ledger/sources/invoice',{role:'owner',body:{active:false,expected_updated_at:after.updated_at}});
  expect(off.status).toBe(200);expect((await row('invoice'))!.active).toBe(0);
  const a=await audits();expect(a).toHaveLength(2);
  expect(a.map(x=>[x.action,JSON.parse(String(x.before_json)),JSON.parse(String(x.after_json))])).toEqual([['update',{active:0},{active:1}],['update',{active:1},{active:0}]]);
});

it('rejects unknown sources, non-boolean flags and extra fields without writing',async()=>{
  const s=(await row('payment'))!;const n=(await audits()).length;
  const cases:[string,unknown,number][]=[
    ['/api/billing/ledger/sources/nope',{active:true,expected_updated_at:s.updated_at},409],
    ['/api/billing/ledger/sources/Bad-Code',{active:true,expected_updated_at:s.updated_at},400],
    ['/api/billing/ledger/sources/payment',{active:1,expected_updated_at:s.updated_at},400],
    ['/api/billing/ledger/sources/payment',{active:true,expected_updated_at:s.updated_at,source_type:'invoice'},400],
    ['/api/billing/ledger/sources/payment',{active:true},400],
  ];
  for(const [path,body,status] of cases)expect((await call(frt,'POST',path,{role:'owner',body})).status,JSON.stringify(body)+path).toBe(status);
  expect((await row('payment'))!.active).toBe(0);expect(await audits()).toHaveLength(n);
});
