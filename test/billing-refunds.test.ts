// Fictional local D1, no transfers or real data. Real billing transactions and database guards.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createRefundApproval,recordRefund,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { ulid } from '../src/shared/ulid';
import { createCard,req,resetFamilies } from './support/families-harness';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'},token:Principal={kind:'service',tokenId:'fake',scopes:['billing.recordPayment']};
function ctx(p:Principal=admin,db=env.DB):Ctx{
  return {db,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};
}
const key=(n=1)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const ledger=()=>Promise.all(['payments','payment_allocations','invoices','invoice_lines'].map(rows));
const snapshot=()=>Promise.all(['payments','payment_allocations','invoices','invoice_lines','refund_approvals','refunds','events','audit_log'].map(rows));
const count=async(t:string)=>(await rows(t)).length;
async function gate(raw:string|null='true',deleted=false){
  await run('DELETE FROM settings WHERE key=?1',REFUND_ENABLE_KEY);
  if(raw!==null)await run('INSERT INTO settings(id,key,value_json,created_at,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?4,?5)',ulid(),REFUND_ENABLE_KEY,raw,at,deleted?at:null);
}
async function cleanup(){
  const names=['billing_refunds_no_delete','billing_refund_approvals_no_delete'];
  const guards=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(guards.some(g=>!g?.sql))throw new Error('missing refund delete guard');
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM refunds'),env.DB.prepare('DELETE FROM refund_approvals'),...guards.map(g=>env.DB.prepare(g!.sql))]);
  await gate(null);
}
beforeEach(async()=>{await cleanup();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(cleanup);
// ٨ ديسمبر ٢٠٢٦: قرار ٧ ديسمبر — المنفّذ ≠ مسجّل السداد («اللي مسك الفلوس مبيخرّجهاش»).
// الفيكستشر بقى بيسجّل الدفعة بحساب أدمن تالت مختلف عن المطلوب والموافق، والحارس نفسه ليه تستين لوحدهم.
async function recorder():Promise<Principal>{
  const userId=ulid();
  await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES(?1,'Fake Recorder',?1,'x','admin',1,?2,?2)",userId,at);
  return {kind:'user',userId,role:'admin'};
}
async function fixture(phone='+12125550180'){
  const f=(await createCard(phone)).family.id,ids=[ulid(),ulid()];
  for(const [i,total] of [600,400].entries())await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',?3,0,?3,'open',?4,?4)",ids[i],f,total,at);
  const rec=await recorder();
  const payment=await record(ctx(rec),{family_id:f,amount:1000,currency:'USD',paid_at:at,idempotency_key:crypto.randomUUID(),allocations:ids.map((invoice_id,i)=>({invoice_id,amount:i===0?600:400}))});
  const allocations=(await env.DB.prepare('SELECT id,amount FROM payment_allocations WHERE payment_id=?1 ORDER BY amount DESC').bind(payment.payment_id).all<{id:string;amount:number}>()).results;
  const body={payment_id:payment.payment_id,amount:500,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_admin',idempotency_key:key(),allocations:[{allocation_id:allocations[0]!.id,amount:300},{allocation_id:allocations[1]!.id,amount:200}]};
  return {f,body,allocations,rec};
}
const approve=(body:unknown,p:Principal=owner)=>createRefundApproval(ctx(p),body);
const execute=(approval_id:string,n=1,p:Principal=admin)=>recordRefund(ctx(p),{approval_id,idempotency_key:key(n)});
async function unchanged(fn:()=>Promise<unknown>,code:string){
  const before=await snapshot();await expect(fn()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);
}
const events=async()=> (await rows('events')).filter(e=>e.name==='payment.refunded');

describe('refund service: disabled by default, explicit approval and immutable facts',()=>{
  it('default-off and malformed/false/deleted settings deny both operations; no default enable',async()=>{
    const {body}=await fixture();
    for(const [raw,deleted] of [[null,false],['false',false],['"true"',false],['1',false],['{',false],['true',true]] as const){
      await gate(raw,deleted);await unchanged(()=>approve(body),'forbidden');
    }
    await gate();const a=await approve(body);
    await gate('false');await unchanged(()=>execute(a.approval_id),'forbidden');
    await gate();await execute(a.approval_id);expect(await count('refunds')).toBe(1);
    await gate(null);await unchanged(()=>execute(a.approval_id),'forbidden');
  });
  it('approval alone has no refund effect; one real refund writes audit and existing event, preserves original ledger, exact replays do not write',async()=>{
    const {f,body}=await fixture();await gate();
    const before=await ledger(),base=await rows('audit_log'),a=await approve(body),approvalRows=await rows('refund_approvals');
    expect(await ledger()).toEqual(before);expect(await events()).toEqual([]);expect(await rows('refunds')).toEqual([]);
    expect(approvalRows).toMatchObject([{id:a.approval_id,created_by:'user:u_owner',requester_actor:'user:u_admin',amount:500,currency:'USD',reason_code:body.reason_code,idempotency_key_hash:expect.stringMatching(/^[0-9a-f]{64}$/)}]);
    const approved=await snapshot();expect(await approve({...body,allocations:[...body.allocations].reverse()})).toEqual(a);expect(await snapshot()).toEqual(approved);
    const r=await execute(a.approval_id);expect(await ledger()).toEqual(before);expect(await rows('refund_approvals')).toEqual(approvalRows);
    const refunds=await rows('refunds');expect(refunds).toMatchObject([{id:r.refund_id,approval_id:a.approval_id,payment_id:body.payment_id,amount:500,currency:'USD',reason_code:body.reason_code,created_by:'user:u_admin'}]);
    expect(JSON.parse(String(refunds[0]!.allocations_json))).toEqual([...body.allocations].sort((x,y)=>x.allocation_id.localeCompare(y.allocation_id)));
    const emitted=await events();expect(emitted).toHaveLength(1);expect(JSON.parse(String(emitted[0]!.payload_json))).toEqual({paymentId:body.payment_id,familyId:f,amountMinor:500,currency:'USD'});
    const ids=new Set(base.map(a=>a.id)),delta=(await rows('audit_log')).filter(a=>!ids.has(a.id));
    expect(delta.map(a=>a.entity).sort()).toEqual(['refund_approvals','refunds']);expect(JSON.stringify(delta)).not.toContain(body.idempotency_key);
    const settled=await snapshot();expect(await execute(a.approval_id)).toEqual(r);expect(await approve(body)).toEqual(a);expect(await snapshot()).toEqual(settled);
  });
  it('rejects invalid amount, currency, reason, key, duplicate or mismatched allocation sums, and injected approval flag',async()=>{
    const {body}=await fixture();await gate();
    for(const over of [{amount:0},{amount:-1},{amount:0.5},{amount:NaN},{amount:'500'},{currency:'XXX'},{reason_code:'free text'},{idempotency_key:'bad'},{approved:true},{allocations:[]},{allocations:[body.allocations[0],body.allocations[0]]},{amount:501}]){
      await unchanged(()=>approve({...body,...over}),'validation');
    }
    await unchanged(()=>approve({...body,currency:'EGP'}),'conflict');
  });
  it('requires distinct current human administration, exact scope, matching actor and the designated requester',async()=>{
    const {body}=await fixture();await gate();
    for(const p of [sales,token])await unchanged(()=>approve(body,p),'forbidden');
    const read=ctx(owner);read.auth=authorize(owner,'billing.read')!;
    await unchanged(()=>createRefundApproval(read,body),'forbidden');
    const bad=ctx(owner);bad.tx=new TxImpl({db:env.DB,module:def,actor:'user:u_admin',now:()=>now});
    await unchanged(()=>createRefundApproval(bad,body),'forbidden');
    await unchanged(()=>approve({...body,requester_user_id:'u_owner'}),'forbidden');
    await unchanged(()=>approve({...body,requester_user_id:'u_sales'}),'forbidden');
    const a=await approve(body);
    for(const p of [sales,token])await unchanged(()=>execute(a.approval_id,1,p),'forbidden');
    await unchanged(()=>execute(a.approval_id,1,owner),'conflict');
    await unchanged(()=>execute(a.approval_id,2),'conflict');
    await unchanged(()=>recordRefund(ctx(),{approval_id:a.approval_id,idempotency_key:key(),approved:true}),'validation');
    await run("UPDATE users SET active=0 WHERE id='u_owner'");await unchanged(()=>execute(a.approval_id),'forbidden');
    await run("UPDATE users SET active=1 WHERE id='u_owner'");await run("UPDATE users SET active=0 WHERE id='u_admin'");await unchanged(()=>execute(a.approval_id),'forbidden');
  });
  it('rejects over-payment, over-allocation and cross-payment allocation; approval binds facts and cannot be reused with another key',async()=>{
    const {body,allocations}=await fixture(),other=await fixture('+12125550181');await gate();
    await unchanged(()=>approve({...body,amount:1001,allocations:[{allocation_id:allocations[0]!.id,amount:601},{allocation_id:allocations[1]!.id,amount:400}]}),'conflict');
    await unchanged(()=>approve({...body,amount:601,allocations:[{allocation_id:allocations[0]!.id,amount:601}]}),'conflict');
    await unchanged(()=>approve({...body,allocations:[{...body.allocations[0]!,allocation_id:other.allocations[0]!.id},body.allocations[1]]}),'conflict');
    const a=await approve(body);
    await unchanged(()=>approve({...body,reason_code:'other'}),'conflict');
    await execute(a.approval_id);
    await unchanged(()=>execute(a.approval_id,2),'conflict');
    await unchanged(()=>approve({...body,reason_code:'other'}),'conflict');
  });
  it('partial refunds exhaust exact payment and each original allocation; no invoice reversal',async()=>{
    const {body,allocations}=await fixture();await gate();const before=await ledger();
    const a=await approve(body);await execute(a.approval_id);
    await unchanged(()=>approve({...body,idempotency_key:key(2),amount:301,allocations:[{allocation_id:allocations[0]!.id,amount:301}]}),'conflict');
    const b=await approve({...body,idempotency_key:key(3)});await execute(b.approval_id,3);
    expect(await rows('refunds')).toHaveLength(2);expect((await rows('refunds')).reduce((sum,r)=>sum+Number(r.amount),0)).toBe(1000);
    await unchanged(()=>approve({...body,idempotency_key:key(4),amount:1,allocations:[{allocation_id:allocations[1]!.id,amount:1}]}),'conflict');
    expect(await ledger()).toEqual(before);expect(await events()).toHaveLength(2);
  });
  it('rolls back refund and audit on outbox failure, leaves approval usable',async()=>{
    const {body}=await fixture();await gate();const a=await approve(body),before=await snapshot();
    await run("CREATE TRIGGER test_refund_fail BEFORE INSERT ON events WHEN NEW.name='payment.refunded' BEGIN SELECT RAISE(ABORT,'test refund rollback'); END");
    try{await expect(execute(a.approval_id)).rejects.toThrow(/test refund rollback/);expect(await snapshot()).toEqual(before);}
    finally{await run('DROP TRIGGER test_refund_fail');}
    await execute(a.approval_id);expect(await count('refunds')).toBe(1);
  });
  it.each([true,false])('concurrent same-key=%s refunds replay winner or reject over-allocation atomically',async(same)=>{
    const {body,allocations}=await fixture();await gate();
    const v={...body,amount:700,allocations:[{allocation_id:allocations[0]!.id,amount:500},{allocation_id:allocations[1]!.id,amount:200}]};
    const a=await approve(v);
    if(!same){
      // العقد الجديد (دوت round62 بند 1): الغطاء بيتحجز وقت الموافقة على مستوى التخصيص — الموافقة التانية على نفس التخصيصات بتترفض فورًا من غير ما يحصل سباق أصلًا، والتنفيذ بعدها نظيف بمرتجع واحد.
      const before=await snapshot();
      await expect(approve({...v,idempotency_key:key(2)})).rejects.toMatchObject({code:'conflict',message:'refund allocation already reserved'});
      expect(await snapshot()).toEqual(before);
      await execute(a.approval_id);
      expect(await count('refunds')).toBe(1);expect(await events()).toHaveLength(1);return;
    }
    const b=a;
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let winner:{refund_id:string}|undefined,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async statements=>{winner=await execute(b.approval_id,1);settled=await snapshot();return real.batch(statements);};
    const result=recordRefund(ctx(admin,proxy),{approval_id:a.approval_id,idempotency_key:key()});
    expect(await result).toEqual(winner);
    expect(winner).toBeDefined();expect(await snapshot()).toEqual(settled);expect(await count('refunds')).toBe(1);expect(await events()).toHaveLength(1);
  });
  it.each(['gate','actor','approver','family'] as const)('rechecks %s at commit; stale approval cannot write',async(target)=>{
    const {f,body}=await fixture();await gate();const a=await approve(body),before=await snapshot(),real=env.DB,proxy=Object.create(real) as D1Database;
    const other=(await createCard('+12125550181')).family.id,stable=await snapshot();let raced=false;
    proxy.prepare=real.prepare.bind(real);
    proxy.batch=async statements=>{
      raced=true;
      if(target==='gate')await gate('false');
      else if(target==='actor')await run("UPDATE users SET active=0 WHERE id='u_admin'");
      else if(target==='approver')await run("UPDATE users SET active=0 WHERE id='u_owner'");
      else await run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',f,other,at);
      return real.batch(statements);
    };
    await expect(recordRefund(ctx(admin,proxy),{approval_id:a.approval_id,idempotency_key:key()})).rejects.toMatchObject({code:'conflict'});
    expect(raced).toBe(true);expect(await snapshot()).toEqual(stable);expect(await count('refunds')).toBe(0);expect(before).toBeDefined();
  });
  it('raw update/delete/replace and mismatching refund inserts cannot bypass approval or rewrite facts',async()=>{
    const {body}=await fixture();await gate();const a=await approve(body);
    const approval=(await rows('refund_approvals'))[0]!;
    const raw=(amount:number,approvalId:string,actor='user:u_admin',allocations=approval.allocations_json)=>run("INSERT INTO refunds(id,payment_id,amount,currency,reason_code,allocations_json,idempotency_key_hash,created_at,created_by,approval_id) VALUES(?1,?2,?3,'USD',?4,?5,?6,?7,?8,?9)",ulid(),body.payment_id,amount,body.reason_code,allocations,approval.idempotency_key_hash,at,actor,approvalId);
    const before=await snapshot();
    await expect(raw(501,a.approval_id)).rejects.toThrow(/billing_refund_conflict/);
    await expect(raw(500,ulid())).rejects.toThrow(/billing_refund_conflict/);
    await expect(raw(500,a.approval_id,'user:u_owner')).rejects.toThrow(/billing_refund_conflict/);
    await expect(raw(500,a.approval_id,'user:u_admin','[]')).rejects.toThrow(/billing_refund_conflict/);
    expect(await snapshot()).toEqual(before);await execute(a.approval_id);
    const settled=await snapshot();
    for(const t of ['refunds','refund_approvals']){
      for(const sql of [`UPDATE ${t} SET amount=amount+1`,`DELETE FROM ${t}`,`INSERT OR REPLACE INTO ${t} SELECT * FROM ${t}`])
        await expect(run(sql)).rejects.toThrow(/billing_refund_(append_only|conflict)/);
    }
    expect(await snapshot()).toEqual(settled);
  });
  it('anonymization preserves refund/approval/financial facts and blocks new operations',async()=>{
    const {f,body}=await fixture();await gate();const a=await approve(body);await execute(a.approval_id);
    const before=await ledger(),refunds=await rows('refunds'),approvals=await rows('refund_approvals');
    const card=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?').bind(f).first<{updated_at:string}>();
    expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:card!.updated_at})).status).toBe(200);
    expect(await ledger()).toEqual(before);expect(await rows('refunds')).toEqual(refunds);expect(await rows('refund_approvals')).toEqual(approvals);
    await unchanged(()=>approve({...body,idempotency_key:key(2)}),'conflict');await unchanged(()=>execute(a.approval_id),'conflict');
  });
  // ٨ ديسمبر ٢٠٢٦: قرار ٧ ديسمبر — اللي مسك الفلوس مبيخرّجهاش. الحارس ده بيتأكد لوحده إن نفس الفاعل مرفوض،
  // والفيكستشر (اللي بيسجّل بحساب تالت) بيثبت إن فاعل مختلف بيعدّي.
  it('refuses a refund executor who is also the payment recorder (maker-checker)',async()=>{
    const {body,rec}=await fixture();await gate();
    if(rec.kind!=='user')throw new Error('expected human fixture');
    const a=await approve({...body,requester_user_id:rec.userId});
    const err=await execute(a.approval_id,1,rec).then(()=>null,e=>e as {code:string;message:string});
    expect(err).not.toBeNull();expect(err!.code).toBe('conflict');
    expect(String(err!.message)).toContain('refund executor cannot be the payment recorder');
    expect(await count('refunds')).toBe(0);
  });
});

describe('refund mutation hardening',()=>{
  it('rejects inherited required fields, unexpected nested keys and malformed requester IDs',async()=>{
    const {body}=await fixture();await gate();
    const inherited=Object.assign(Object.create({requester_user_id:body.requester_user_id}),body);
    delete inherited.requester_user_id;
    await unchanged(()=>approve(inherited),'validation');
    const nested=Object.assign(Object.create({amount:body.allocations[0]!.amount}),{allocation_id:body.allocations[0]!.allocation_id});
    await unchanged(()=>approve({...body,allocations:[nested,body.allocations[1]]}),'validation');
    await unchanged(()=>approve({...body,allocations:[{...body.allocations[0],extra:true},body.allocations[1]]}),'validation');
    for(const requester_user_id of [undefined,null,42,'','x'.repeat(129)])
      await unchanged(()=>approve({...body,requester_user_id}),'validation');
    const a=await approve(body),input=Object.assign(Object.create({idempotency_key:key()}),{approval_id:a.approval_id});
    await unchanged(()=>recordRefund(ctx(),input),'validation');
  });
  it('rejects balanced zero, fractional, unsafe, duplicate and oversized allocation inputs before commit',async()=>{
    const {body,allocations}=await fixture();await gate();
    const first=allocations[0]!.id,second=allocations[1]!.id;
    const parts=(a:number,b:number)=>[{allocation_id:first,amount:a},{allocation_id:second,amount:b}];
    const cases=[
      {...body,amount:0,allocations:[{allocation_id:first,amount:0}]},
      {...body,amount:500,allocations:parts(500,0)},
      {...body,amount:500,allocations:parts(300.5,199.5)},
      {...body,amount:9007199254740992,allocations:parts(4503599627370496,4503599627370496)},
      {...body,amount:500,allocations:[{allocation_id:first,amount:300},{allocation_id:first,amount:200}]},
      {...body,amount:51,allocations:Array.from({length:51},()=>({allocation_id:ulid(),amount:1}))},
    ];
    for(const v of cases)await unchanged(()=>approve(v),'validation');
  });
  async function anotherOwner():Promise<Principal>{
    const userId=ulid();
    await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES(?1,'Fake Owner',?1,'x','owner',1,?2,?2)",userId,at);
    return {kind:'user',userId,role:'owner'};
  }
  it('rejects mismatched transaction actor even when both actors independently qualify and differ from requester',async()=>{
    const {body}=await fixture();await gate();const other=await anotherOwner(),bad=ctx(owner);
    if(other.kind!=='user')throw new Error('expected human fixture');
    bad.tx=new TxImpl({db:env.DB,module:def,actor:`user:${other.userId}`,now:()=>now});
    await unchanged(()=>createRefundApproval(bad,body),'forbidden');
  });
  it('rejects nonempty transaction on approval and execution, without committing caller writes',async()=>{
    const {f,body}=await fixture();await gate();
    const invoice=await env.DB.prepare('SELECT id FROM invoices WHERE family_id=?1 LIMIT 1').bind(f).first<{id:string}>();
    const pending=(p:Principal)=>{
      const c=ctx(p);c.tx.run('UPDATE invoices SET updated_at=?2 WHERE id=?1',[invoice!.id,'2026-01-16T12:00:00.000Z'],{entity:'invoices',entityId:invoice!.id,action:'update'});return c;
    };
    const approvalCtx=pending(owner);
    await unchanged(()=>createRefundApproval(approvalCtx,body),'conflict');expect(approvalCtx.tx.pending).toBe(1);
    const a=await approve(body),refundCtx=pending(admin);
    await unchanged(()=>recordRefund(refundCtx,{approval_id:a.approval_id,idempotency_key:key()}),'conflict');expect(refundCtx.tx.pending).toBe(1);
  });
  it('exact replays perform no batch at all; different approver, requester, amount or allocation split conflicts',async()=>{
    const {body}=await fixture();await gate();const other=await anotherOwner(),a=await approve(body),r=await execute(a.approval_id);
    if(other.kind!=='user')throw new Error('expected human fixture');
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let batches=0;proxy.batch=async stmts=>{batches++;return real.batch(stmts);};
    const settled=await snapshot();
    expect(await createRefundApproval(ctx(owner,proxy),body)).toEqual(a);
    expect(await recordRefund(ctx(admin,proxy),{approval_id:a.approval_id,idempotency_key:key()})).toEqual(r);
    expect(batches).toBe(0);expect(await snapshot()).toEqual(settled);
    await unchanged(()=>approve(body,other),'conflict');
    await unchanged(()=>approve({...body,requester_user_id:other.userId}),'conflict');
    await unchanged(()=>approve({...body,amount:501,allocations:[{...body.allocations[0]!,amount:301},body.allocations[1]]}),'conflict');
    await unchanged(()=>approve({...body,allocations:[{...body.allocations[0]!,amount:301},{...body.allocations[1]!,amount:199}]}),'conflict');
  });
  it('replay rechecks original payment kind, live family and currency even without a new insert',async()=>{
    const {f,body}=await fixture();await gate();const a=await approve(body);await execute(a.approval_id);
    const rejects=async()=>{await unchanged(()=>approve(body),'conflict');await unchanged(()=>execute(a.approval_id),'conflict');};
    // Deliberate legacy corruption in isolated fixtures; M-03 protections on original rows are not active.
    await run("UPDATE payments SET kind='refund' WHERE id=?1",body.payment_id);await rejects();
    await run("UPDATE payments SET kind='payment' WHERE id=?1",body.payment_id);
    await run('UPDATE families SET deleted_at=?2 WHERE id=?1',f,at);await rejects();
    await run('UPDATE families SET deleted_at=NULL WHERE id=?1',f);
    // Remove the old allocation FK dependants first; the immutable refund records retain their source references.
    await run('DELETE FROM payment_allocations WHERE payment_id=?1',body.payment_id);
    await run("UPDATE payments SET currency='EGP' WHERE id=?1",body.payment_id);await rejects();
  });
  it.each(['approval','refund'] as const)('commit-time role change within admin/owner must still reject %s',async(operation)=>{
    const {body}=await fixture();await gate();const a=operation==='refund'?await approve(body):null;
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let raced=false;
    proxy.batch=async statements=>{
      raced=true;
      if(operation==='approval')await run("UPDATE users SET role='admin' WHERE id='u_owner'");
      else await run("UPDATE users SET role='owner' WHERE id='u_admin'");
      return real.batch(statements);
    };
    const before=await snapshot();
    const result=operation==='approval'?createRefundApproval(ctx(owner,proxy),body):recordRefund(ctx(admin,proxy),{approval_id:a!.approval_id,idempotency_key:key()});
    await expect(result).rejects.toMatchObject({code:'conflict'});expect(raced).toBe(true);expect(await snapshot()).toEqual(before);
  });
  it('rejects commit after a completed canonical merge moves payment and invoices, rather than emitting stale family ID',async()=>{
    const {f,body}=await fixture();await gate();const a=await approve(body),target=(await createCard('+12125550181')).family.id;
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async statements=>{
      // Model committed merge plus billing handler before the pending refund batch.
      await real.batch([
        real.prepare('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1').bind(f,target,at),
        real.prepare('UPDATE payments SET family_id=?2 WHERE id=?1').bind(body.payment_id,target),
        real.prepare('UPDATE invoices SET family_id=?2 WHERE family_id=?1').bind(f,target),
      ]);
      settled=await snapshot();return real.batch(statements);
    };
    await expect(recordRefund(ctx(admin,proxy),{approval_id:a.approval_id,idempotency_key:key()})).rejects.toMatchObject({code:'conflict'});
    expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);expect(await events()).toHaveLength(0);
    // A fresh attempt can use current canonical ownership.
    await execute(a.approval_id);
    expect(JSON.parse(String((await events())[0]!.payload_json))).toMatchObject({familyId:target});
  });
  it('separately enforces cumulative allocation cap at execution even when total payment has headroom and both approvals existed first',async()=>{
    const {body,allocations}=await fixture();await gate();const first=allocations[0]!.id,second=allocations[1]!.id;
    const make=(n:number,allocation_id:string,amount:number)=>({...body,idempotency_key:key(n),amount,allocations:[{allocation_id,amount}]});
    const a=await approve(make(1,first,400));
    // العقد الجديد (دوت round62 بند 1): 400+201 فوق تخصيص 600 يترفض من وقت الموافقة مش وقت التنفيذ، وده أضيق من غطاء الدفعة (1000).
    await unchanged(()=>approve(make(2,first,201)),'conflict');
    await execute(a.approval_id);
    // وبعد التنفيذ 201 لسه فوق الباقي (200)، والحارس المستقل بيرفضه كمان.
    await unchanged(()=>approve(make(3,first,201)),'conflict');
    const c=await approve(make(4,first,200)),d=await approve(make(5,second,400));
    await execute(c.approval_id,4);await execute(d.approval_id,5);
    const r=await rows('refunds'),sum=(id:string)=>r.flatMap(x=>JSON.parse(String(x.allocations_json)) as {allocation_id:string;amount:number}[]).filter(x=>x.allocation_id===id).reduce((s,x)=>s+x.amount,0);
    expect(sum(first)).toBe(600);expect(sum(second)).toBe(400);expect(r.reduce((s,x)=>s+Number(x.amount),0)).toBe(1000);
    expect(await events()).toHaveLength(3);
  });
});
