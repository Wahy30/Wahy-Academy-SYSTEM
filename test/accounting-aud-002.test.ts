// AUD-002 — exact Cairo calendar and historical reconciliation; fictional data only.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import type { Currency } from '../src/contracts/types';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createRefundApproval,recordRefund,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { postJournal } from '../src/modules/billing/ledger-posting';
import { reconcileLedger,backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
import { sourceIssues,type LegacyType } from '../src/modules/billing/ledger-legacy';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { cairoToday,offsetMinutes } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at),timeout=120000;
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},owner2:Principal={kind:'user',userId:'u_owner2',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
type OffsetRow={start_utc:string;end_utc:string;offset_minutes:number};
const start='1970-01-01T00:00:00.000Z',end='2051-01-01T00:00:00.000Z';
it('AUD-002 every calendar boundary and both sides agree with the runtime IANA data; outside coverage has no offset',async()=>{
  const rows=(await stmt('SELECT start_utc,end_utc,offset_minutes FROM ledger_cairo_utc_offsets_v1 ORDER BY start_utc').all<OffsetRow>()).results;
  expect(rows.length).toBeGreaterThan(1);expect(rows[0]!.start_utc).toBe(start);expect(rows.at(-1)!.end_utc).toBe(end);
  const samples=new Set<string>();
  for(const [i,r] of rows.entries()){
    const a=Date.parse(r.start_utc),b=Date.parse(r.end_utc);
    expect(b).toBeGreaterThan(a);expect(Number.isInteger(r.offset_minutes)).toBe(true);
    if(i>0){expect(r.start_utc).toBe(rows[i-1]!.end_utc);expect(r.offset_minutes).not.toBe(rows[i-1]!.offset_minutes);}
    for(const ms of [a,b])for(const delta of [-1000,0,1000])samples.add(new Date(ms+delta).toISOString());
    for(const ms of [a,b-1000,Math.floor((a+b)/120000)*60000])expect(offsetMinutes(ms,'Africa/Cairo'),r.start_utc+' '+new Date(ms).toISOString()).toBe(r.offset_minutes);
  }
  const instants=[...samples].sort();
  for(let i=0;i<instants.length;i+=25){
    const batch=instants.slice(i,i+25);
    const actual=(await stmt("SELECT s.value AS instant,c.offset_minutes,date(s.value,printf('%+d minutes',c.offset_minutes)) AS day FROM json_each(?1) s LEFT JOIN ledger_cairo_utc_offsets_v1 c ON s.value>=c.start_utc AND s.value<c.end_utc ORDER BY s.value",JSON.stringify(batch)).all<{instant:string;offset_minutes:number|null;day:string|null}>()).results;
    expect(actual.map(r=>r.instant)).toEqual(batch);
    for(const r of actual){
      const covered=r.instant>=start&&r.instant<end;
      expect(r.offset_minutes,r.instant).toBe(covered?offsetMinutes(Date.parse(r.instant),'Africa/Cairo'):null);
      if(covered)expect(r.day,r.instant).toBe(cairoToday(new Date(r.instant)));
    }
  }
},timeout);
it('AUD-002 pins Egypt tzdata DST transitions for 2026–2030 independently of the generated calendar',async()=>{
  // Owner-supplied tzdata reference: last Friday in April 00:00 local to last Thursday in October 24:00 local.
  const expected=[
    {start_utc:'2026-04-23T22:00:00.000Z',offset_minutes:180},
    {start_utc:'2026-10-29T21:00:00.000Z',offset_minutes:120},
    {start_utc:'2027-04-29T22:00:00.000Z',offset_minutes:180},
    {start_utc:'2027-10-28T21:00:00.000Z',offset_minutes:120},
    {start_utc:'2028-04-27T22:00:00.000Z',offset_minutes:180},
    {start_utc:'2028-10-26T21:00:00.000Z',offset_minutes:120},
    {start_utc:'2029-04-26T22:00:00.000Z',offset_minutes:180},
    {start_utc:'2029-10-25T21:00:00.000Z',offset_minutes:120},
    {start_utc:'2030-04-25T22:00:00.000Z',offset_minutes:180},
    {start_utc:'2030-10-31T21:00:00.000Z',offset_minutes:120}
  ];
  const rows=(await stmt("SELECT start_utc,offset_minutes FROM ledger_cairo_utc_offsets_v1 WHERE start_utc>=?1 AND start_utc<?2 ORDER BY start_utc",'2026-01-01T00:00:00.000Z','2031-01-01T00:00:00.000Z').all<{start_utc:string;offset_minutes:number}>()).results;
  expect(rows).toEqual(expected);
  for(const {start_utc,offset_minutes} of expected){
    const ms=Date.parse(start_utc),before=new Date(ms-1000).toISOString();
    expect(await stmt("SELECT offset_minutes FROM ledger_cairo_utc_offsets_v1 WHERE ?1>=start_utc AND ?1<end_utc",before).first()).toEqual({offset_minutes:offset_minutes===180?120:180});
    expect(offsetMinutes(ms-1000,'Africa/Cairo')).toBe(offset_minutes===180?120:180);
    expect(offsetMinutes(ms,'Africa/Cairo')).toBe(offset_minutes);
    expect(offsetMinutes(ms+1000,'Africa/Cairo')).toBe(offset_minutes);
  }
});
async function enable(...types:LegacyType[]){
  for(const source_type of types){const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');if(s.active===0)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});}
}
let phone=180;
async function family(){return (await createCard('+1202555'+String(++phone).padStart(4,'0'))).family.id;}
async function invoice(f:string,currency:Currency,instant=at){
  const id=ulid();await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-01',?3,100,0,100,'open',?4,?4,'user:u_admin')",id,f,currency,instant);return id;
}
const paid=(f:string,i:string,currency:Currency,instant:string,n=1,duplicate_ack=false)=>record(ctx(),{family_id:f,amount:n,currency,paid_at:instant,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount:n}],...(duplicate_ack?{duplicate_ack:true}:{})});
const backfill=(source_type:LegacyType,source_id:string)=>backfillLedgerSource(ctx(),{source_type,source_id});
const reconcile=()=>reconcileLedger(ctx(),{limit:100,after:null});
const close=(db=env.DB)=>changePeriodLock(ctx(owner,db),{period:'2026-01',action:'close',expected_version:0,expected_locked:false});
const snapshot=()=>Promise.all(['invoices','payments','payment_allocations','refunds','refund_approvals','journal_entries','journal_lines','period_lock_actions','audit_log','events'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
const kind={invoice:'issue',payment:'record',refund:'refund'} as const;
function posting(type:LegacyType,id:string,currency:Currency,posting_date:string,n:number){
  const line=(account_id:string,category_version_id:string|null,debit:number,credit:number)=>({account_id,category_version_id,currency,debit,credit,reverses_line_id:null});
  const lines=type==='payment'?[line('la_cash',null,n,0),line('la_receivable',null,0,n)]:type==='invoice'?[line('la_receivable',null,n,0),line('la_tuition','fv_tuition_1',0,n)]:[line('la_returns','fv_returns_1',n,0),line('la_cash',null,0,n)];
  return {source_type:type,source_id:id,posting_kind:kind[type],posting_date,currency,reversal_of:null,lines};
}
async function valid(type:LegacyType,id:string,correct:string){
  const j=await backfill(type,id);expect(await stmt('SELECT posting_date FROM journal_entries WHERE id=?1',j.journal_id).first()).toEqual({posting_date:correct});
  expect(await sourceIssues(env.DB,type,id)).toEqual([]);const before=await snapshot();
  expect(await backfill(type,id)).toEqual({journal_id:j.journal_id,inserted:false});expect(await snapshot()).toEqual(before);
}
async function wrong(type:LegacyType,id:string,currency:Currency,date:string,n:number){
  expect(await sourceIssues(env.DB,type,id)).toEqual(['missing']);
  // A standalone raw/pilot posting models historical data; it must never become reconciled.
  const j=await postJournal(ctx(),posting(type,id,currency,date,n));
  expect(await stmt('SELECT posting_date FROM journal_entries WHERE id=?1',j.journal_id).first()).toEqual({posting_date:date});
  // عقد ٧ ديسمبر ٢٠٢٦ (ميجريشن 0192): القيد سليم في كل حاجة إلا تاريخ الترحيل، فالكود بقى posting_date_mismatch
  // بدل amount_mismatch العام — التقسيم لستة أكواد عشان الشاشة تقول السبب الحقيقي.
  expect(await sourceIssues(env.DB,type,id)).toEqual(['posting_date_mismatch']);
  const before=await snapshot();await expect(backfill(type,id)).rejects.toMatchObject({code:'conflict',message:'legacy source has reconciliation differences'});expect(await snapshot()).toEqual(before);
}
async function refund(payment_id:string,currency:Currency,instant:string,historical=false){
  const a=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',payment_id).first<{id:string}>();if(!a)throw Error('missing allocation');
  const idempotency_key=crypto.randomUUID(),clock=new Date(instant),v=await createRefundApproval(ctx(owner,env.DB,clock),{payment_id,currency,amount:1,reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key,allocations:[{allocation_id:a.id,amount:1}]});
  if(historical)await run("UPDATE financial_source_types SET active=0 WHERE code='refund'");
  try{return (await recordRefund(ctx(owner2,env.DB,clock),{approval_id:v.approval_id,idempotency_key})).refund_id;}
  finally{if(historical)await enable('refund');}
}
it('AUD-002 ported midnight probe: exact dates, historical mismatches and atomic close refusal',async()=>{
  await resetFamilies();await enable('invoice','payment','refund');
  await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),REFUND_ENABLE_KEY,'true',at);
  const cases=[
    {instant:'2026-01-31T21:30:00.000Z',correct:'2026-01-31',wrong:'2026-02-01',offset:120},
    {instant:'2026-04-23T21:30:00.000Z',correct:'2026-04-23',wrong:'2026-04-24',offset:120},
    {instant:'2026-04-24T21:30:00.000Z',correct:'2026-04-25',wrong:'2026-04-24',offset:180},
    {instant:'2026-10-28T21:30:00.000Z',correct:'2026-10-29',wrong:'2026-10-28',offset:180},
    {instant:'2026-10-29T21:30:00.000Z',correct:'2026-10-29',wrong:'2026-10-30',offset:120}
  ];
  const prepared:{f:string;i:string;currency:Currency;c:typeof cases[number]}[]=[];
  for(const [index,c] of cases.entries()){
    const instant=new Date(c.instant),currency:Currency=index%2?'EGP':'USD';
    expect(cairoToday(instant),c.instant).toBe(c.correct);expect(offsetMinutes(instant.getTime(),'Africa/Cairo'),c.instant).toBe(c.offset);
    const f=await family(),i=await invoice(f,currency),p=await paid(f,i,currency,c.instant);
    await valid('invoice',i,'2026-11-15');await valid('payment',p.payment_id,c.correct);prepared.push({f,i,currency,c});
  }
  const f=await family(),i=await invoice(f,'USD','2026-01-15T22:30:00.000Z'),p=await paid(f,i,'USD','2026-01-15T22:30:00.000Z',10);
  await valid('invoice',i,'2026-01-16');await valid('payment',p.payment_id,'2026-01-16');
  await valid('refund',await refund(p.payment_id,'USD','2026-01-15T22:30:00.000Z'),'2026-01-16');
  // قرار ٧ ديسمبر ٢٠٢٦: القراءة مبقتش بتعيد الحساب — إعادة الحساب فعل صريح، فالتست بينداها بنفسه قبل ما يقرا.
  await recomputeAll(env.DB);
  expect((await reconcile()).issues).toEqual([]);
  // Close preflight is clean; simulate an existing source timestamp drifting across the winter midnight edge before commit.
  const db=env.DB,proxy=Object.create(db) as D1Database;proxy.prepare=db.prepare.bind(db);let raced=false,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
  proxy.batch=async stmts=>{raced=true;await run("UPDATE payments SET paid_at='2026-01-15T21:30:00.000Z' WHERE id=?1",p.payment_id);settled=await snapshot();return db.batch(stmts);};
  await expect(close(proxy)).rejects.toMatchObject({code:'conflict'});expect(raced).toBe(true);expect(await snapshot()).toEqual(settled);
  // عقد جديد: صف البند بقى معاه مرجع المستند المقروء (PAY/…) بدل ما الشاشة تعرض الـULID الخام.
  // قرار ٧ ديسمبر ٢٠٢٦: القراءة مبقتش بتعيد الحساب — إعادة الحساب فعل صريح، فالتست بينداها بنفسه قبل ما يقرا.
  await recomputeAll(env.DB);
  expect((await reconcile()).issues).toEqual([expect.objectContaining({source_type:'payment',source_id:p.payment_id,issue:'posting_date_mismatch',document_ref:expect.stringMatching(/^PAY\//)})]);
  const before=await snapshot();await expect(close()).rejects.toMatchObject({code:'conflict'});
  await expect(run("INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by) VALUES(?1,'2026-01',1,'close',?2,'user:u_owner')",ulid(),at)).rejects.toThrow(/ledger_reconciliation_conflict/);expect(await snapshot()).toEqual(before);
  for(const {f,i,currency,c} of prepared){
    // Historical missing-payment fixture: record before enabling the payment adapter, then inject the old wrong-date journal.
    await run("UPDATE financial_source_types SET active=0 WHERE code='payment'");
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const bad=await paid(f,i,currency,c.instant,1,true);await enable('payment');await wrong('payment',bad.payment_id,currency,c.wrong,1);
  }
  const g=await family(),k=await invoice(g,'EGP','2026-01-31T21:30:00.000Z'),q=await paid(g,k,'EGP','2026-01-31T21:30:00.000Z',10);
  await valid('payment',q.payment_id,'2026-01-31');await wrong('invoice',k,'EGP','2026-02-01',100);
  await wrong('refund',await refund(q.payment_id,'EGP','2026-01-31T21:30:00.000Z',true),'EGP','2026-02-01',1);
  // End-exclusive range: missing source posting fails closed, already present historical journal is flagged.
  const outside=await invoice(await family(),'USD',end),unchanged=await snapshot();
  await expect(backfill('invoice',outside)).rejects.toMatchObject({code:'conflict',message:'Cairo accounting calendar unavailable or differs'});expect(await snapshot()).toEqual(unchanged);
  await wrong('invoice',outside,'USD','2051-01-01',100);
},timeout);
