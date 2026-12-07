// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Money logic reviewed by ChatGPT and Gemini only, not an independent human review.
import { beforeAll,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import type { Currency } from '../src/contracts/types';
import { authorize } from '../src/worker/rbac';
import { monthlyRevenue,revenueSeries } from '../src/modules/reports/service';
import { record } from '../src/modules/billing/service';
import { createRefundApproval,recordRefund } from '../src/modules/billing/refunds';
import { createCard } from './support/families-harness';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { active,invoice as managedInvoice,env,expect,resetFamilies,admin,owner,ctx,run,stmt,ulid,receipt,refundGate,snapshot } from './support/accounting-review-2';
// قرار الأب ٧ ديسمبر ٢٠٢٦: اللي مسجّل السداد مبيبقاش منفّذ المرتجع كمان (maker/checker).
// المنفّذ لازم يكون صاحب الطلب، وصاحب الطلب لازم يبقى غير المسجّل وغير المعتمد — فبنستخدم مالك تاني (u_owner2).
const owner2:Principal={kind:'user',userId:'u_owner2',role:'owner'};

beforeAll(resetFamilies,120000);
let phone=180;const phoneNext=()=>'+1202555'+String(++phone).padStart(4,'0');
const read=async(month:string,p:Principal=admin)=>monthlyRevenue({db:env.DB,auth:authorize(p,'reports.read')!},{month:[month]});
type Report=Awaited<ReturnType<typeof monthlyRevenue>>;
const delta=(after:Report,before:Report)=>after.currencies.map(r=>{
  const old=before.currencies.find(v=>v.currency===r.currency)!;
  return {currency:r.currency,gross_received:r.gross_received-old.gross_received,refunded:r.refunded-old.refunded,net:r.net-old.net};
});
const money=(currency:Currency,gross_received:number,refunded:number,net:number)=>({currency,gross_received,refunded,net});
async function pay(currency:Currency,amount:number,paid_at:string,created_at=paid_at){
  const f=(await createCard(phoneNext())).family.id,id=ulid(),at='2026-01-01T12:00:00.000Z';
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-31',?3,1000,0,1000,'open',?4,?4)",id,f,currency,at);
  return record(ctx(admin,env.DB,new Date(created_at)),{...receipt(f,id,amount,currency),paid_at});
}
async function approve(payment_id:string,currency:Currency,amount:number,at:string){
  const allocation=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',payment_id).first<{id:string}>();
  if(!allocation)throw Error('missing fictional refund allocation');
  const idempotency_key=crypto.randomUUID();
  const a=await createRefundApproval(ctx(owner,env.DB,new Date(at)),{payment_id,currency,amount,reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key,allocations:[{allocation_id:allocation.id,amount}]});
  return {approval_id:a.approval_id,idempotency_key};
}

it.each([
  ['2026-01','2026-02','2026-01-31T21:59:00.000Z','2026-01-31T22:00:00.000Z'],
  ['2026-07','2026-08','2026-07-31T20:59:00.000Z','2026-07-31T21:00:00.000Z']
])('P1-T09-13: %s to %s uses actual Cairo payment dates, not recording dates',async(month,next,beforeMidnight,midnight)=>{
  const first=await read(month),second=await read(next),recorded=new Date(Date.parse(midnight)+2*86400000).toISOString();
  for(const currency of ['USD','EGP'] as const){
    const n=currency==='USD'?100:200;
    await pay(currency,n,beforeMidnight,recorded);
    await pay(currency,n+10,midnight,recorded);
  }
  const stable=await snapshot(),a=await read(month),b=await read(next);
  expect(a).toMatchObject({month,timezone:'Africa/Cairo'});
  expect(delta(a,first)).toEqual([money('USD',100,0,100),money('EGP',200,0,200)]);
  expect(delta(b,second)).toEqual([money('USD',110,0,110),money('EGP',210,0,210)]);
  expect(await snapshot()).toEqual(stable);
});

it('P1-T09-13: later refund leaves receipt month unchanged; same-day refund and native currencies remain separate',async()=>{
  await refundGate();
  const march=await read('2026-03'),april=await read('2026-04'),may=await read('2026-05');
  const p=await pay('USD',1000,'2026-03-20T12:00:00.000Z');
  const approved=await approve(p.payment_id,'USD',400,'2026-03-31T21:59:00.000Z'),receiptMonth=await read('2026-03');
  expect(delta(receiptMonth,march)).toEqual([money('USD',1000,0,1000),money('EGP',0,0,0)]);
  expect(await read('2026-04')).toEqual(april);
  const refund=await recordRefund(ctx(owner2,env.DB,new Date('2026-03-31T22:00:00.000Z')),approved);
  expect(await stmt('SELECT created_at FROM refunds WHERE id=?1',refund.refund_id).first()).toEqual({created_at:'2026-03-31T22:00:00.000Z'});
  expect(await read('2026-03')).toEqual(receiptMonth);
  expect(delta(await read('2026-04'),april)).toEqual([money('USD',0,400,-400),money('EGP',0,0,0)]);
  const e=await pay('EGP',800,'2026-05-15T10:00:00.000Z'),sameDay=await approve(e.payment_id,'EGP',300,'2026-05-15T11:00:00.000Z');
  await recordRefund(ctx(owner2,env.DB,new Date('2026-05-15T12:00:00.000Z')),sameDay);
  const stable=await snapshot();
  expect(delta(await read('2026-05'),may)).toEqual([money('USD',0,0,0),money('EGP',800,300,500)]);
  expect(await read('2026-03')).toEqual(receiptMonth);expect(await snapshot()).toEqual(stable);
});

it('P1-T09-13: summer-time refund boundary and two partial refunds on one payment land in their own Cairo months',async()=>{
  const jul=await read('2026-07'),aug=await read('2026-08');
  const p=await pay('USD',1000,'2026-07-10T12:00:00.000Z');
  const first=await approve(p.payment_id,'USD',200,'2026-07-31T20:00:00.000Z'),second=await approve(p.payment_id,'USD',150,'2026-07-31T20:00:00.000Z');
  await recordRefund(ctx(owner2,env.DB,new Date('2026-07-31T20:59:00.000Z')),first);
  await recordRefund(ctx(owner2,env.DB,new Date('2026-07-31T21:00:00.000Z')),second);
  expect(delta(await read('2026-07'),jul)).toEqual([money('USD',1000,200,800),money('EGP',0,0,0)]);
  expect(delta(await read('2026-08'),aug)).toEqual([money('USD',0,150,-150),money('EGP',0,0,0)]);
});

it('P1-T09-13: only active human owner/admin may read monthly revenue',async()=>{
  expect(await read('2026-01',owner)).toEqual(await read('2026-01',admin));
  for(const role of ['sales','marketing','coordinator','teacher'] as const)await expect(read('2026-01',{kind:'user',userId:'u_'+role,role})).rejects.toMatchObject({code:'forbidden'});
  await expect(read('2026-01',{kind:'service',tokenId:'fictional',scopes:['reports.read','billing.read','billing.revenueAggregate']})).rejects.toMatchObject({code:'forbidden'});
  for(const month of ['2026-1','2026-00','2026-13','0000-01'])await expect(read(month)).rejects.toMatchObject({code:'validation'});
  await run("UPDATE users SET active=0 WHERE id='u_admin'");
  try{await expect(read('2026-01')).rejects.toMatchObject({code:'forbidden'});}
  finally{await run("UPDATE users SET active=1 WHERE id='u_admin'");}
});

it('accounting ruling: sealed reversals are deducted in the month they were sealed; to_credit is deducted too and shown on its own line',async()=>{
  await active('invoice','payment','payment_reversal');
  const sep=await read('2026-09'),oct=await read('2026-10');
  const at=new Date('2026-10-05T12:00:00.000Z');
  const mk=async(amount:number)=>{
    const f=(await createCard(phoneNext())).family.id,j=await managedInvoice(f);
    const p=await record(ctx(admin,env.DB,new Date('2026-09-10T12:00:00.000Z')),{...receipt(f,j.id,amount,'USD'),paid_at:'2026-09-10T12:00:00.000Z'});
    await backfillLedgerSource(ctx(admin,env.DB,at),{source_type:'payment',source_id:p.payment_id});
    return p.payment_id;
  };
  const a=await mk(500),b=await mk(300);
  await reversePayment(ctx(owner,env.DB,at),{payment_id:a,currency:'USD',mode:'cash_correction',reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:crypto.randomUUID()});
  await reversePayment(ctx(owner,env.DB,at),{payment_id:b,currency:'USD',mode:'to_credit',reason_code:'correction',reversal_reason:'تحويل لرصيد الأسرة',idempotency_key:crypto.randomUUID()});
  const usd=(r:Report)=>r.currencies.find(v=>v.currency==='USD')!;
  const sepDelta=usd(await read('2026-09')),octDelta=usd(await read('2026-10'));
  expect(sepDelta.gross_received-usd(sep).gross_received).toBe(800);expect(sepDelta.net-usd(sep).net).toBe(800); // receipt month unchanged
  expect(octDelta.net-usd(oct).net).toBe(-800);
  expect(octDelta.reversed_cash-usd(oct).reversed_cash).toBe(500);
  expect(octDelta.reversed_to_credit-usd(oct).reversed_to_credit).toBe(300);
  const series=await revenueSeries({db:env.DB,auth:authorize(owner,'reports.read')!},{month:['2026-10']});
  const cell=series.months.find(m=>m.month==='2026-10')!.currencies!.find(v=>v.currency==='USD')!;
  expect(cell).toEqual(octDelta); // chart cell equals the single-month report
  await expect(read('2026-08')).resolves.toMatchObject({month:'2026-08'});
});

it('part 74: revenue series gives 12 months per currency from the same query as the single-month report; months before the first payment are unavailable, not zero',async()=>{
  await pay('USD',900,'2026-01-10T10:00:00.000Z');
  await pay('EGP',800,'2026-03-05T10:00:00.000Z');
  const auth=authorize(admin,'reports.read')!;
  const series=await revenueSeries({db:env.DB,auth},{month:['2026-04']},new Date('2026-04-20T10:00:00.000Z'));
  expect(series.months.map(m=>m.month)).toEqual(['2025-05','2025-06','2025-07','2025-08','2025-09','2025-10','2025-11','2025-12','2026-01','2026-02','2026-03','2026-04']);
  expect(series.current_month_partial).toBe(true);
  for(const m of series.months.filter(x=>x.recorded)){
    const single=await read(m.month);
    expect(m.currencies).toEqual(single.currencies); // chart and detail share one calculation
  }
  const jan=series.months.find(m=>m.month==='2026-01')!;
  expect(jan.recorded).toBe(true);expect(jan.currencies!.find(c=>c.currency==='USD')!.net).toBeGreaterThanOrEqual(900);
  const mar=series.months.find(m=>m.month==='2026-03')!;expect(mar.currencies!.find(c=>c.currency==='EGP')!.net).toBeGreaterThanOrEqual(800);
  expect(series.months.find(m=>m.month==='2025-05')).toMatchObject({recorded:false,currencies:null}); // before the first recorded payment: unavailable
});
it('part 74: revenue series is owner/admin only, rejects future months and unknown parameters',async()=>{
  const auth=authorize(admin,'reports.read')!,now=new Date('2026-04-20T10:00:00.000Z');
  await expect(revenueSeries({db:env.DB,auth},{month:['2026-05']},now)).rejects.toMatchObject({code:'validation'});
  await expect(revenueSeries({db:env.DB,auth},{from:['2026-01']},now)).rejects.toMatchObject({code:'validation'});
  const marketing=authorize({kind:'user',userId:'u_mkt',role:'marketing'} as Principal,'reports.read');
  if(marketing)await expect(revenueSeries({db:env.DB,auth:marketing},{},now)).rejects.toMatchObject({code:'forbidden'});
});

it('revenue series isolates one unsupported month: that month is unavailable with a reason, other months keep real numbers',async()=>{
  const p=await pay('USD',700,'2026-11-10T10:00:00.000Z');
  const cols=(await env.DB.prepare("SELECT name FROM pragma_table_info('payments')").all<{name:string}>()).results.map(c=>c.name);
  // الصف القديم المستنسخ مش بيعدي من مسار الترقيم: journal='PAY' وreference NULL (0141) — NULL في الفهرس الفريد مبيتعارضش.
  const sel=cols.map(c=>c==='id'?"id||'_legacy'":c==='kind'?"'refund'":c==='idempotency_key_hash'?"substr(replace(idempotency_key_hash,'a','b'),1,63)||'f'":c==='journal'?"'PAY'":c==='reference'?'NULL':c).join(',');
  await env.DB.prepare(`INSERT INTO payments(${cols.join(',')}) SELECT ${sel} FROM payments WHERE id=?1`).bind(p.payment_id).run();
  const s=await revenueSeries({db:env.DB,auth:authorize(owner,'reports.read')!},{month:['2026-12']});
  const nov=s.months.find(m=>m.month==='2026-11')!,dec=s.months.find(m=>m.month==='2026-12')!;
  expect(nov.currencies).toBeNull();expect(nov).toMatchObject({recorded:true,unavailable_reason:'unsupported_financial_facts'});
  expect(dec.currencies).not.toBeNull();
});

it('Dot D: a cash refund from reversal credit is not deducted from revenue a second time (same month and across Cairo months)',async()=>{
  await active('invoice','payment','payment_reversal','refund');
  if(!await stmt("SELECT 1 FROM settings WHERE key='finance.refunds_enabled'").first())await refundGate();
  const { readFamilyCredit } = await import('../src/modules/billing/credit-notes');
  const usd=(r:Report)=>r.currencies.find(v=>v.currency==='USD')!;
  const mk=async(payAt:string)=>{
    const f=(await createCard(phoneNext())).family.id,j=await managedInvoice(f);
    const p=await record(ctx(admin,env.DB,new Date(payAt)),{...receipt(f,j.id,1000,'USD'),paid_at:payAt});
    await backfillLedgerSource(ctx(admin,env.DB,new Date(payAt)),{source_type:'payment',source_id:p.payment_id});
    return {f,payment_id:p.payment_id};
  };
  const reverseToCredit=async(payment_id:string,at:Date)=>{
    await reversePayment(ctx(owner,env.DB,at),{payment_id,currency:'USD',mode:'to_credit',reason_code:'other',reversal_reason:'إلغاء فاتورة مدفوعة (بيانات وهمية)',idempotency_key:crypto.randomUUID()});
  };
  const refundFromCredit=async(payment_id:string,f:string,at:Date)=>{
    const lot=(await readFamilyCredit(ctx(owner,env.DB,at),{family_id:f,currency:'USD'})).lots[0]!;
    const a=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',payment_id).first<{id:string}>();if(!a)throw Error('missing fictional allocation');
    const idempotency_key=crypto.randomUUID();
    const ap=await createRefundApproval(ctx(owner,env.DB,at),{payment_id,amount:400,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key,allocations:[{allocation_id:a.id,amount:400}],credit_lot_id:lot.id});
    await recordRefund(ctx(owner2,env.DB,at),{approval_id:ap.approval_id,idempotency_key});
  };
  const sep=await read('2026-09'),oct=await read('2026-10');
  // نفس الشهر: دفعة 1000 ← عكس كامل لرصيد ← رد 400 من الرصيد
  const one=await mk('2026-09-10T12:00:00.000Z');
  await reverseToCredit(one.payment_id,new Date('2026-09-15T12:00:00.000Z'));
  await refundFromCredit(one.payment_id,one.f,new Date('2026-09-20T12:00:00.000Z'));
  const sepRow=usd(await read('2026-09')),sepOld=usd(sep);
  expect(sepRow.gross_received-sepOld.gross_received).toBe(1000);
  expect(sepRow.reversed_to_credit-sepOld.reversed_to_credit).toBe(1000);
  expect(sepRow.refunded-sepOld.refunded).toBe(0); // الرد من رصيد اتخصم من الإيراد قبل كده — مش خصم تاني
  expect(sepRow.refunded_from_credit-sepOld.refunded_from_credit).toBe(400); // بيفضل ظاهر في سطر لوحده
  expect(sepRow.net-sepOld.net).toBe(0); // قبل الإصلاح: −400
  // عبر شهرين: العكس في نوفمبر والرد في ديسمبر — ديسمبر من غير خصم
  const two=await mk('2026-09-12T12:00:00.000Z');
  await reverseToCredit(two.payment_id,new Date('2026-09-25T12:00:00.000Z'));
  await refundFromCredit(two.payment_id,two.f,new Date('2026-10-05T12:00:00.000Z'));
  const octRow=usd(await read('2026-10')),octOld=usd(oct);
  expect(octRow.gross_received-octOld.gross_received).toBe(0);
  expect(octRow.refunded-octOld.refunded).toBe(0);
  expect(octRow.refunded_from_credit-octOld.refunded_from_credit).toBe(400);
  expect(octRow.net-octOld.net).toBe(0); // قبل الإصلاح: −400
},120000);
