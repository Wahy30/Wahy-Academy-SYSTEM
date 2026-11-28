// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// F04 v4: real HTTP and fictional D1/posted receipts, not a billing-context call or a DTO mock.
import { beforeAll,it } from 'vitest';
import { call } from './support/harness';
import { frt,createCard } from './support/families-harness';
import { env,expect,resetFamilies,active,invoice,receipt,ctx,stmt,run,ulid,jan } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { addDays } from '../src/shared/time';
import type { DecisionMetricsDto } from '../src/modules/reports/decision-metrics';
// Retain the base decision-report boundary (20), not the assistant field-policy default.
const k=20,at=jan.toISOString(),janPay='2026-01-16T12:00:00.000Z',febPay='2026-02-16T12:00:00.000Z';
const read=async(month:string)=>{const r=await call(frt,'GET','/api/reports/decision-metrics?month='+month,{role:'admin'});expect(r.status).toBe(200);expect(r.headers.get('cache-control')).toBe('no-store');return r.json<DecisionMetricsDto>();};
const metric=(dto:DecisionMetricsDto,key:string,currency='USD')=>dto.currencies.find(c=>c.currency===currency)!.metrics.find(m=>m.key===key)!;
const blocked=(dto:DecisionMetricsDto,key:string)=>expect(metric(dto,key)).toMatchObject({value:null,n:null,availability:'unavailable',reason_code:'privacy_suppressed'});
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// D1 state persists between cases: use disjoint receipt/spend months and reserved fictional phone ranges.
const phone=(i:number,area='202')=>'+1'+area+'55501'+String(i).padStart(2,'0');
async function payer(i:number,paid_at:string,attributed=true,area='202'){
  const f=(await createCard(phone(i,area))).family.id,start=paid_at.slice(0,7)+'-01',end=addDays(start,32).slice(0,7)+'-01';
  const inv=await invoice(f,'USD',false,start,end);
  await record(ctx(undefined,env.DB,new Date(paid_at)),{...receipt(f,inv.id,600,'USD'),paid_at});
  if(attributed)await run('INSERT INTO ads_attribution(id,family_id,campaign_id,ad_account,touch,clicked_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6,?6)',ulid(),f,'101','usd','first',start+'T12:00:00.000Z');
  return f;
}
async function trial(f:string,starts:string,status:'attended'|'no_show'){
  const sub=await stmt('SELECT child_id,teacher_id FROM subscriptions WHERE family_id=?1',f).first<{child_id:string;teacher_id:string}>();
  await run('INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,?7,?7)',ulid(),sub!.child_id,f,sub!.teacher_id,starts,status,at);
}
async function spend(from:string,to:string){for(let d=from;d<to;d=addDays(d,1))await run('INSERT INTO ad_spend_daily(id,date,account,campaign_id,currency,spend,spend_charged,impressions,conversations,leads,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,100,NULL,10,4,2,?6,?6)',ulid(),d,'usd','101','USD',at);}
beforeAll(resetFamilies,120000);
it('F04 complement: existing secondary suppression hides the attributed subset, not the safe total',async()=>{
  const paid='2026-04-16T12:00:00.000Z';
  await active('invoice','payment');await spend('2026-04-01','2026-05-01');
  for(let i=0;i<20;i++)await payer(i,paid,true,'212');
  await payer(20,paid,false,'212');
  const dto=await read('2026-04');blocked(dto,'cost_per_paid_conversion_ad_only');
  expect(metric(dto,'ltv_cash')).toMatchObject({value:600,n:21,availability:'available'});
  expect(metric(dto,'ltv_revenue')).toMatchObject({value:1000,n:21,availability:'available'});
},240000);
it('F04 adjacent months: disjoint first receipts are available, but a subsequent cross-month merge must not revise either published cohort',async()=>{
  await active('invoice','payment');await spend('2026-01-01','2026-03-01');
  const a:string[]=[],b:string[]=[];
  for(let i=0;i<20;i++)a.push(await payer(i,janPay));
  for(let i=20;i<41;i++)b.push(await payer(i,febPay));
  const beforeA=await read('2026-01'),beforeB=await read('2026-02');
  expect(metric(beforeA,'ltv_cash')).toMatchObject({value:600,n:20,availability:'available'});
  expect(metric(beforeB,'ltv_cash')).toMatchObject({value:600,n:21,availability:'available'});
  expect(metric(beforeA,'cost_per_paid_conversion_ad_only')).toMatchObject({value:155,n:20,availability:'available',basis:'period_flow'});
  expect(metric(beforeB,'cost_per_paid_conversion_ad_only')).toMatchObject({value:133,n:21,availability:'available',basis:'period_flow'});
  // Same valid pending-handler lineage fixture as test/cohort-facts.test.ts; both months remain above the old threshold.
  await run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',b[0],a[0],'2026-03-11T12:00:00.000Z');
  for(const month of ['2026-01','2026-02']){const dto=await read(month);for(const key of ['cost_per_paid_conversion_ad_only','ltv_cash','ltv_revenue']){blocked(dto,key);expect(metric(dto,key).small_sample).toBeNull();}}
},240000);
it('F04 happy path: the existing minimum of twenty permits closed-month period-flow CPA, mature LTV and attended trials',async()=>{
  const paid='2026-03-16T12:00:00.000Z',from='2026-03-01',to='2026-04-01';
  await active('invoice','payment');await spend(from,to);
  for(let i=0;i<k;i++){const f=await payer(i,paid,true,'213');await trial(f,paid,'attended');}
  for(let i=k;i<2*k;i++){const f=(await createCard(phone(i,'213'))).family.id;await invoice(f,'USD',false,from,to);await trial(f,paid,'no_show');}
  const dto=await read('2026-03');
  expect(metric(dto,'cost_per_paid_conversion_ad_only')).toMatchObject({value:155,n:k,availability:'available',basis:'period_flow'});
  expect(metric(dto,'ltv_cash')).toMatchObject({value:600,n:k,availability:'available'});
  expect(metric(dto,'ltv_revenue')).toMatchObject({value:1000,n:k,availability:'available'});
  expect(metric(dto,'cac_full')).toMatchObject({value:null,n:null,availability:'unavailable',reason_code:'sales_cost_missing'});
  expect(metric(dto,'ltv_cash','EGP').value).toBeNull();
  expect(dto.attended_trials).toEqual({value:k,availability:'available',reason_code:null});
  expect(JSON.stringify(dto)).not.toMatch(/family_id|payment_id|campaign_id|fake.parent/);
},240000);
