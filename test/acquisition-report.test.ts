// Fictional data only. Modelled, not D1, definitions unconfirmed by the owner (proposal by the engineer and ChatGPT).
import { beforeAll,expect,it } from 'vitest';
import { env,resetFamilies,ctx,admin,owner,active,invoice,receipt,refundGate,stmt,run,rows,jan,mar,ulid,teacher,snapshot } from './support/accounting-review-2';
import { createCard,req } from './support/families-harness';
import { record } from '../src/modules/billing/service';
import { createRefundApproval,recordRefund } from '../src/modules/billing/refunds';
import { createCreditNote,confirmCreditNote,readFamilyCredit } from '../src/modules/billing/credit-notes';
import { applyCredit } from '../src/modules/billing/credit-applications';
import type { Currency } from '../src/contracts/types';
const at=jan.toISOString(),day='2026-01-15',first='2026-01-14T22:30:00.000Z',url='/reports/acquisition?from=2026-01-15&to=2026-01-16';
const get=(path=url)=>req('GET',path,'marketing'),family=async(phone:string)=>(await createCard(phone)).family.id;
beforeAll(async()=>{await resetFamilies();await active('invoice','payment','refund','credit_note','credit_application');await refundGate();},120000);
async function touch(f:string,account:'usd'|'egp',campaign:string,kind:'first'|'subsequent'='first'){
 await run('INSERT INTO ads_attribution(id,family_id,campaign_id,ad_account,touch,clicked_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6,?6)',ulid(),f,campaign,account,kind,'2026-01-01T12:00:00.000Z');
}
async function trial(f:string,start:string,status:'attended'|'booked'='attended'){
 const child=ulid(),t=await teacher();
 await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)",child,f,at);
 await run('INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,?7,?7)',ulid(),child,f,t,start,status,at);
}
const spendStmt=(date:string,account:'usd'|'egp',campaign:string,spend:number)=>stmt('INSERT INTO ad_spend_daily(id,date,account,campaign_id,currency,spend,spend_charged,impressions,conversations,leads,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,10,4,2,?8,?8)',ulid(),date,account,campaign,account==='usd'?'USD':'EGP',spend,account==='egp'?spend:null,at);
const pay=(f:string,i:string,amount:number,currency:Currency,paid_at=first)=>record(ctx(admin,env.DB,mar),{...receipt(f,i,amount,currency),paid_at});
type Metric={ad_account:string|null;campaign_id:string|null;currency:string|null};
const metric=(list:Metric[],account:string|null,campaign:string|null,currency:string|null)=>list.find(r=>r.ad_account===account&&r.campaign_id===campaign&&r.currency===currency);
it.sequential('acquisition: Cairo first-payment cohort, attended only, refund, no FX, no writes',async()=>{
 const a=await family('+12025550160'),b=await family('+12025550161'),e=await family('+12025550162'),u=await family('+12025550163'),x=await family('+12025550164');
 await touch(a,'usd','101');await touch(a,'usd','999','subsequent');await touch(b,'usd','101');await touch(e,'egp','101');await touch(x,'usd','102');
 await trial(a,'2026-01-14T22:05:00.000Z');await trial(b,'2026-01-15T10:00:00.000Z');await trial(b,'2026-01-15T12:00:00.000Z','booked');await trial(e,'2026-01-14T22:05:00.000Z');await trial(x,'2026-01-14T22:05:00.000Z');
 for(const [account,campaign,amount] of [['usd','101',3000],['egp','101',9000],['usd','102',700],['usd','103',500]] as const)await spendStmt(day,account,campaign,amount).run();
 const i=(await invoice(a,'USD',false)).id,p=await pay(a,i,400,'USD');await pay(a,i,300,'USD','2026-02-02T10:00:00.000Z');
 await pay(e,(await invoice(e,'EGP')).id,800,'EGP');await pay(u,(await invoice(u)).id,500,'USD');await pay(x,(await invoice(x,'EGP')).id,200,'EGP');
 const before=await snapshot(),other=await Promise.all(['ads_attribution','ad_spend_daily','trials','tasks','jobs'].map(rows)),r=await get();
 expect(r.status).toBe(200);expect(r.json.status).toBe('modelled, not D1, definitions unconfirmed by the owner (proposal by the engineer and ChatGPT)');
 expect(metric(r.json.daily,'usd','101','USD')).toMatchObject({day,spend:3000,conversations:4,leads:2,attended_trials:2,new_paying_families:1,cost_per_attended_trial:1500,cac:3000,attended_to_paying:0.5,converted_attending_families:1});
 expect(metric(r.json.campaigns,'usd','101','USD')).toMatchObject({spend:3000,new_paying_families:1,cac:3000});
 expect(metric(r.json.campaigns,'egp','101','EGP')).toMatchObject({spend:9000,new_paying_families:1,cac:9000});
 expect(metric(r.json.campaigns,null,null,'USD')).toMatchObject({attribution:'unattributed',new_paying_families:1,spend:null,cac:null});
 expect(metric(r.json.campaigns,'usd','102','EGP')).toMatchObject({new_paying_families:1,spend:null,cac:null});
 expect(metric(r.json.campaigns,'usd','102','USD')).toMatchObject({attended_trials:1,new_paying_families:0,cac:null});
 expect(metric(r.json.campaigns,'usd','103','USD')).toMatchObject({spend:500,attended_trials:0,new_paying_families:0,cac:null,cost_per_attended_trial:null,attended_to_paying:null});
 expect(metric(r.json.totals,'usd',null,'USD')).toMatchObject({spend:4200,new_paying_families:1,attended_trials:3});
 expect(metric(r.json.totals,'egp',null,'EGP')).toMatchObject({spend:9000,new_paying_families:1});
 expect(r.json.campaigns.some((v:Metric)=>v.campaign_id==='999')).toBe(false);
 expect(JSON.stringify(r.json)).not.toMatch(/family_id|child_id|teacher_id|Fake Child|fake.parent/);
 expect(await snapshot()).toEqual(before);expect(await Promise.all(['ads_attribution','ad_spend_daily','trials','tasks','jobs'].map(rows))).toEqual(other);
 const renewal=await get('/reports/acquisition?from=2026-02-02&to=2026-02-03');expect(renewal.status).toBe(200);expect(renewal.json.campaigns.every((v:{new_paying_families:number})=>v.new_paying_families===0)).toBe(true);
 const cohort=(body:any)=>body.ltv_cohorts.find((v:{month:string;currency:string})=>v.month==='2026-01'&&v.currency==='USD');
 expect(cohort(r.json)).toMatchObject({family_count:2,net_paid_minor:1200,ltv:600,small_sample:true});
 const allocation=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',p.payment_id).first<{id:string}>();expect(allocation).not.toBeNull();
 const key=crypto.randomUUID(),approval=await createRefundApproval(ctx(owner,env.DB,mar),{payment_id:p.payment_id,amount:100,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:allocation!.id,amount:100}],idempotency_key:key,requester_user_id:'u_admin'});
 await recordRefund(ctx(admin,env.DB,mar),{approval_id:approval.approval_id,idempotency_key:key});
 const after=await get();expect(after.status).toBe(200);expect(cohort(after.json)).toMatchObject({family_count:2,net_paid_minor:1100,ltv:550,small_sample:true});
},120000);
it.sequential('acquisition: only applied credit-note credit reduces observed LTV, not unused credit',async()=>{
 const f=await family('+12025550165'),i=(await invoice(f)).id;await pay(f,i,1000,'USD','2026-03-01T12:00:00.000Z');
 const n=await createCreditNote(ctx(admin,env.DB,mar),{invoice_id:i,amount:200,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});
 await confirmCreditNote(ctx(owner,env.DB,mar),n.credit_note_id);
 const q='/reports/acquisition?from=2026-03-01&to=2026-03-02',cohort=(body:any)=>body.ltv_cohorts.find((v:{month:string;currency:string})=>v.month==='2026-03'&&v.currency==='USD');
 const before=await get(q);expect(before.status).toBe(200);expect(cohort(before.json)).toMatchObject({family_count:1,net_paid_minor:1000,ltv:1000});
 const second=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id,credit=await readFamilyCredit(ctx(admin,env.DB,mar),{family_id:f,currency:'USD'});
 expect(credit.lots).toHaveLength(1);await applyCredit(ctx(admin,env.DB,mar),{origin_id:credit.lots[0]!.id,invoice_id:second,amount:100,currency:'USD',idempotency_key:crypto.randomUUID()});
 const after=await get(q);expect(after.status).toBe(200);expect(cohort(after.json)).toMatchObject({family_count:1,net_paid_minor:900,ltv:900});
},120000);
it('acquisition: sales scope is forbidden and strict ranges/parameters are validated',async()=>{
 const sales=await req('GET',url,'sales');expect(sales.status).toBe(403);expect(sales.json.error.code).toBe('forbidden');
 for(const path of ['/reports/acquisition?from=2026-01-01&to=2026-02-02','/reports/acquisition?from=2026-02-30&to=2026-03-01',url+'&from=2026-01-15',url+'&scope=all','/reports/acquisition']){
  const r=await get(path);expect(r.status).toBe(400);expect(r.json.error.code).toBe('validation');
 }
});
it.sequential('acquisition: 501 distinct campaign rows exceed the cap with Arabic conflict',async()=>{
 for(let start=0;start<501;start+=20)await env.DB.batch(Array.from({length:Math.min(20,501-start)},(_,i)=>spendStmt('2026-04-01','usd',String(10000+start+i),1)));
 expect(await stmt("SELECT COUNT(*) AS n FROM ad_spend_daily WHERE date='2026-04-01'").first()).toEqual({n:501});
 const r=await get('/reports/acquisition?from=2026-04-01&to=2026-04-02');expect(r.status).toBe(409);expect(r.json).toMatchObject({error:{code:'conflict',message:'النتيجة كبيرة، اختار فترة أضيق'}});
},120000);
