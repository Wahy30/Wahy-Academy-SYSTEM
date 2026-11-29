// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional real HTTP/D1 integration, using the existing accounting and acquisition fixtures.
import { beforeAll,it } from 'vitest';
import { call } from './support/harness';
import { frt,createCard } from './support/families-harness';
import { env,expect,resetFamilies,active,invoice,receipt,ctx,stmt,run,rows,snapshot,ulid,jan } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { CURRENCIES } from '../src/contracts/types';
import { addDays, cairoToday } from '../src/shared/time';
import type { DecisionMetricsDto } from '../src/modules/reports/decision-metrics';

const url='/api/reports/decision-metrics',month='2026-01',from=month+'-01',to='2026-02-01',at=jan.toISOString();
const get=(q='?month='+month)=>call(frt,'GET',url+q,{role:'admin'});
const metric=(dto:DecisionMetricsDto,currency:'USD'|'EGP',key:string)=>dto.currencies.find(c=>c.currency===currency)!.metrics.find(m=>m.key===key)!;
const blocked=(m:{value:number|null;availability:string;reason_code:string|null},reason:string)=>expect(m).toMatchObject({value:null,availability:'unavailable',reason_code:reason});
const spend=(day:string,currency:'USD'|'EGP')=>stmt('INSERT INTO ad_spend_daily(id,date,account,campaign_id,currency,spend,spend_charged,impressions,conversations,leads,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,10,4,2,?8,?8)',ulid(),day,currency.toLowerCase(),'101',currency,currency==='USD'?100:200,currency==='EGP'?200:null,at);
beforeAll(resetFamilies,120000);
it('strict month, live human owner/admin only, no-store and no partial-month numbers',async()=>{
  for(const role of ['marketing','sales','coordinator','teacher'] as const)expect((await call(frt,'GET',url+'?month='+month,{role})).status).toBe(403);
  expect((await call(frt,'GET',url+'?month='+month)).status).toBe(401);
  expect((await call(frt,'GET',url+'?month='+month,{token:'reports.read,billing.read,adSpend.read'})).status).toBe(403);
  for(const q of ['', '?month=2026-1','?month=2026-13','?month=1000-01','?month=9999-01','?month=2026-01&month=2026-02','?month=2026-01&scope=all','?from=2026-01-01&to=2026-02-01']){
    const r=await get(q);expect(r.status).toBe(400);expect(await r.json()).toMatchObject({error:{code:'validation'}});
  }
  const owner=await call(frt,'GET',url+'?month=9998-12',{role:'owner'});expect(owner.status).toBe(200);expect(owner.headers.get('cache-control')).toBe('no-store');
  const dto=await owner.json<DecisionMetricsDto>();for(const c of dto.currencies)for(const m of c.metrics){blocked(m,'incomplete_period');expect(m.n).toBeNull();}
  blocked(dto.attended_trials,'incomplete_period');
  expect(dto.spend_coverage).toBeNull();
  await run("UPDATE users SET active=0 WHERE id='u_admin'");
  try{expect((await get()).status).toBe(403);}finally{await run("UPDATE users SET active=1 WHERE id='u_admin'");}
});
it('observed complete month gives separate CPA/LTV; missing spend day never becomes zero',async()=>{
  await active('invoice','payment');
  // One distinct family per currency receipt; legacy helper uses real posting and avoids repeated invoice periods.
  for(const [index,currency] of CURRENCIES.entries())for(let i=0;i<20;i++){
    const f=(await createCard('+120255501'+String(60+index*20+i))).family.id;
    const inv=await invoice(f,currency,false),paid_at='2026-01-16T12:00:00.000Z';
    await record(ctx(undefined,env.DB,new Date(paid_at)),{...receipt(f,inv.id,currency==='USD'?600:800,currency),paid_at});
    await run('INSERT INTO ads_attribution(id,family_id,campaign_id,ad_account,touch,clicked_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6,?6)',ulid(),f,'101',currency.toLowerCase(),'first','2026-01-01T12:00:00.000Z');
    const sub=await stmt('SELECT child_id,teacher_id FROM subscriptions WHERE family_id=?1',f).first<{child_id:string;teacher_id:string}>();
    await run("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,'attended',?6,?6)",ulid(),sub!.child_id,f,sub!.teacher_id,paid_at,at);
  }
  for(let d=from;d<to;d=addDays(d,1)){await spend(d,'USD').run();if(d!=='2026-01-31')await spend(d,'EGP').run();}
  const before=await snapshot(),other=await Promise.all(['ad_spend_daily','ads_attribution','trials','families'].map(rows));
  const r=await get();expect(r.status).toBe(200);expect(r.headers.get('cache-control')).toBe('no-store');
  const dto=await r.json<DecisionMetricsDto>();expect(dto.period).toEqual({from,to});expect(dto.currencies.map(c=>c.currency)).toEqual(['USD','EGP']);
  expect(dto.spend_coverage).toEqual({USD:{observed_days:31,expected_days:31,day_coverage_complete:true,basis:'day_coverage_assumed_complete',reason_code:null},EGP:{observed_days:30,expected_days:31,day_coverage_complete:false,basis:'day_coverage_assumed_complete',reason_code:'incomplete_period'}});
  expect(metric(dto,'USD','cost_per_paid_conversion_ad_only')).toMatchObject({value:155,n:20,availability:'available'});
  expect(metric(dto,'USD','ltv_cash')).toMatchObject({value:600,n:20,availability:'available'});
  expect(metric(dto,'USD','ltv_revenue')).toMatchObject({value:1000,n:20,availability:'available'});
  blocked(metric(dto,'EGP','cost_per_paid_conversion_ad_only'),'incomplete_period');
  expect(metric(dto,'EGP','ltv_cash')).toMatchObject({value:800,n:20,availability:'available'});
  expect(metric(dto,'EGP','ltv_revenue')).toMatchObject({value:1000,n:20,availability:'available'});
  blocked(metric(dto,'USD','cac_full'),'sales_cost_missing');blocked(metric(dto,'USD','roas'),'missing_input');
  expect(dto.attended_trials).toEqual({value:40,availability:'available',reason_code:null});
  expect(await snapshot()).toEqual(before);expect(await Promise.all(['ad_spend_daily','ads_attribution','trials','families'].map(rows))).toEqual(other);
  await spend('2026-01-31','EGP').run();
  const complete=await get();expect(complete.status).toBe(200);const both=await complete.json<DecisionMetricsDto>();
  expect(both.spend_coverage?.EGP).toEqual({observed_days:31,expected_days:31,day_coverage_complete:true,basis:'day_coverage_assumed_complete',reason_code:null});
  expect(metric(both,'EGP','cost_per_paid_conversion_ad_only')).toMatchObject({value:310,n:20,availability:'available'});
  expect(metric(both,'USD','cost_per_paid_conversion_ad_only').value).toBe(155);
  blocked(metric(both,'EGP','cac_full'),'sales_cost_missing');
  expect(JSON.stringify(both)).not.toMatch(/family_id|payment_id|campaign_id|fake.parent/);
},240000);

it('shows saved Meta spend for the current month while leaving an open month’s CAC unavailable', async () => {
  const now = new Date().toISOString();
  const month = cairoToday(new Date(now)).slice(0, 7);
  await run("INSERT INTO ad_spend_daily(id,date,account,currency,spend,impressions,conversations,leads,created_at,updated_at,created_by) VALUES(?1,?2,'usd','USD',250,0,0,0,?3,?3,'job:meta.pullDailySpend')",
    ulid(), month + '-01', now);
  const dto = await (await get('?month=' + month)).json<DecisionMetricsDto>();
  expect(dto.meta_spend).toEqual({observed_days: 1, total_minor: 250});
  blocked(metric(dto,'USD','cac_full'),'incomplete_period');
});
