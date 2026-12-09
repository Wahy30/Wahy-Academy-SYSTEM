// Fictional data only. Modelled, not D1, definitions unconfirmed by the owner (proposal by the engineer and ChatGPT).
import { beforeAll,expect,it } from 'vitest';
import { call } from './support/harness';
import { frt } from './support/families-harness';
import { acquisitionQuery,readActivity,moneyRatio,resolvedRates } from '../src/modules/reports/acquisition';
import { env,resetFamilies,stmt,run,rows,jan,ulid,teacher,snapshot } from './support/accounting-review-2';
import { createCard,req } from './support/families-harness';
const at=jan.toISOString(),day='2026-01-15',url='/reports/acquisition?from=2026-01-15&to=2026-01-16',now=new Date('2026-05-01T12:00:00.000Z');
const get=(path=url)=>req('GET',path,'admin'),family=async(phone:string)=>(await createCard(phone)).family.id;
beforeAll(resetFamilies,120000);
async function touch(f:string,account:'usd'|'egp',campaign:string,kind:'first'|'subsequent'='first'){
 await run('INSERT INTO ads_attribution(id,family_id,campaign_id,ad_account,touch,clicked_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6,?6)',ulid(),f,campaign,account,kind,'2026-01-01T12:00:00.000Z');
}
async function trial(f:string,start:string,status:'attended'|'booked'|'no_show'|'cancelled'|'rescheduled'='attended'){
 const child=ulid(),t=await teacher();
 await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)",child,f,at);
 await run('INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,?7,?7)',ulid(),child,f,t,start,status,at);
}
const spendStmt=(date:string,account:'usd'|'egp',campaign:string,spend:number)=>stmt('INSERT INTO ad_spend_daily(id,date,account,campaign_id,currency,spend,spend_charged,impressions,conversations,leads,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,10,4,2,?8,?8)',ulid(),date,account,campaign,account==='usd'?'USD':'EGP',spend,account==='egp'?spend:null,at);
const metric=(list:any[],key:string,currency:string|null=null)=>list.find(r=>r.metric_key===key&&r.currency===currency);
it.sequential('acquisition: internal Cairo day/campaign facts, first touch, outcomes, native currency and cost arithmetic; public gates',async()=>{
 const a=await family('+12025550160'),b=await family('+12025550161'),e=await family('+12025550162'),u=await family('+12025550163');
 await touch(a,'usd','101');await touch(a,'usd','999','subsequent');await touch(b,'usd','101');await touch(e,'egp','101');
 await trial(a,'2026-01-14T22:05:00.000Z');await trial(b,'2026-01-15T10:00:00.000Z');await trial(b,'2026-01-15T12:00:00.000Z','no_show');await trial(b,'2026-01-15T13:00:00.000Z','booked');await trial(e,'2026-01-14T22:05:00.000Z');await trial(u,'2026-01-15T14:00:00.000Z');
 await trial(a,'2026-01-15T22:00:00.000Z'); // next Cairo day, excluded
 for(const [account,campaign,amount] of [['usd','101',3000],['egp','101',9000]] as const)await spendStmt(day,account,campaign,amount).run();
 const facts=await readActivity(env.DB,day,'2026-01-16',now),usd=facts.find(r=>r.level==='daily'&&r.ad_account==='usd'&&r.campaign_id==='101')!,egp=facts.find(r=>r.level==='campaign'&&r.ad_account==='egp')!;
 expect(usd).toMatchObject({day,currency:'USD',spend:3000,conversations:4,leads:2,attended:2,no_show:1,booked_unresolved:1,scheduled_attempts:4,family_count:2});
 expect(egp).toMatchObject({currency:'EGP',spend:9000,attended:1});expect(facts.some(r=>r.campaign_id==='999')).toBe(false);
 expect(facts.find(r=>r.level==='campaign'&&r.ad_account===null)).toMatchObject({attended:1,spend:null});
 expect([moneyRatio(usd.spend,usd.conversations!),moneyRatio(usd.spend,usd.leads!),moneyRatio(usd.spend,usd.attended)]).toEqual([750,1500,1500]);
 expect(moneyRatio(100,0)).toBeNull();expect(moneyRatio(null,1)).toBeNull();expect(moneyRatio(5,2)).toBe(3);
 expect(resolvedRates(20,20)).toEqual({resolved_attempts:40,no_show_percent:50,attendance_percent:50});expect(resolvedRates(0,0)).toEqual({resolved_attempts:0,no_show_percent:null,attendance_percent:null});
 const all=facts.find(r=>r.level==='trial_total')!;expect(all).toMatchObject({scheduled_attempts:6,attended:4,no_show:1,booked_unresolved:1,family_count:4});
 const before=await snapshot(),other=await Promise.all(['ads_attribution','ad_spend_daily','trials','tasks','jobs'].map(rows)),r=await get();
 expect(r.status).toBe(200);expect(r.json.status).toContain('modelled, not D1, definitions unconfirmed');
 for(const currency of ['USD','EGP']){
  expect(metric(r.json.metrics,'meta_cost_per_conversation',currency)).toMatchObject({availability:'unavailable',reason_code:'incomplete_period',cost_per_conversation_minor:null,spend_minor:null,observed_days:1});
  expect(metric(r.json.metrics,'meta_cost_per_lead',currency)).toMatchObject({availability:'unavailable',cost_per_lead_minor:null});
 }
 expect(metric(r.json.metrics,'trial_outcomes')).toMatchObject({availability:'unavailable',reason_code:'privacy_suppressed',n:null,small_sample:null,attended:null});
 expect(metric(r.json.metrics,'trial_no_show_rate')).toMatchObject({availability:'unavailable',no_show_percent:null,attendance_percent:null,resolved_attempts:null});
 expect(metric(r.json.metrics,'attribution_coverage')).toMatchObject({availability:'unavailable',n:null,small_sample:null,eligible_families:null,matched_first_touch_families:null,coverage_percent:null});
 expect(r.json.deferred.length).toBeGreaterThan(0);for(const v of r.json.deferred){expect(v).toMatchObject({availability:'unavailable',reason_code:'owner_decision_required',value:null});expect(v.owner_decisions.length).toBeGreaterThan(0);}
 expect(r.json.deferred.map((v:any)=>v.metric_key)).toEqual(expect.arrayContaining(['converted','cac','cpa','roas','ltv_realized','ltv_predicted','payback','roi','ltv_cac','cost_per_attended_trial']));
 expect(JSON.stringify(r.json)).not.toMatch(/family_id|child_id|teacher_id|campaign_id|adset_id|ctwa_clid|Fake Child|fake.parent|net_paid_minor/);
 const common=['metric_key','period','as_of','currency','n','n_unit','small_sample','availability','reason_code','source'];
 expect(Object.keys(metric(r.json.metrics,'meta_cost_per_conversation','USD')).sort()).toEqual([...common,'spend_minor','conversations','cost_per_conversation_minor','spend_basis','observed_days','basis'].sort());
 expect(Object.keys(metric(r.json.metrics,'trial_outcomes')).sort()).toEqual([...common,'scheduled_attempts','attended','no_show','cancelled','rescheduled','booked_unresolved','report_submitted','offer_sent'].sort());
 expect(await snapshot()).toEqual(before);expect(await Promise.all(['ads_attribution','ad_spend_daily','trials','tasks','jobs'].map(rows))).toEqual(other);
},120000);
it.sequential('acquisition: k is canonical families, not attempts; 19/20 and complementary suppression',async()=>{
 const from='2026-02-01',to='2026-03-01',start='2026-02-10T12:00:00.000Z';
 for(let i=0;i<19;i++){const f=await family('+120255501'+String(70+i));await trial(f,start);if(i===0)await trial(f,start);}
 const raw=async()=> (await readActivity(env.DB,from,to,now)).find(r=>r.level==='trial_total')!;
 const read=async()=>metric((await acquisitionQuery(env.DB,from,to,now)).metrics,'trial_outcomes');
 expect(await raw()).toMatchObject({family_count:19,scheduled_attempts:20});expect(await read()).toMatchObject({availability:'unavailable',reason_code:'privacy_suppressed',n:null,small_sample:null});
 const f=await family('+12025550189');await trial(f,start);
 expect(await raw()).toMatchObject({family_count:20,scheduled_attempts:21,attended:21});expect(await read()).toMatchObject({availability:'available',n:21,small_sample:false,attended:21});
 const g=await family('+12025550190');await trial(g,start,'no_show');
 expect(await raw()).toMatchObject({family_count:21,no_show:1});expect(await read()).toMatchObject({availability:'unavailable',reason_code:'privacy_suppressed',n:null,attended:null,no_show:null});
 const coverage=metric((await acquisitionQuery(env.DB,from,to,now)).metrics,'attribution_coverage');expect(coverage).toMatchObject({availability:'unavailable',reason_code:'insufficient_history',eligible_families:null,coverage_percent:null});
},120000);
it('acquisition: owner/admin only, no service token, strict ranges/parameters and no-store',async()=>{
 for(const role of ['marketing','sales','coordinator','teacher'] as const){const r=await req('GET',url,role);expect(r.status).toBe(403);expect(r.json.error.code).toBe('forbidden');}
 expect((await req('GET',url,null)).status).toBe(401);expect((await call(frt,'GET','/api'+url,{token:'reports.read'})).status).toBe(403);
 const owner=await call(frt,'GET','/api'+url,{role:'owner'});expect(owner.status).toBe(200);expect(owner.headers.get('cache-control')).toBe('no-store');
 for(const path of ['/reports/acquisition?from=2026-01-01&to=2026-02-02','/reports/acquisition?from=2026-02-30&to=2026-03-01',url+'&from=2026-01-15',url+'&scope=all',url+'&campaign_id=101','/reports/acquisition']){
  const r=await get(path);expect(r.status).toBe(400);expect(r.json.error.code).toBe('validation');
 }
});
it.sequential('acquisition: 501 distinct campaign rows exceed the cap with Arabic conflict',async()=>{
 for(let start=0;start<501;start+=20)await env.DB.batch(Array.from({length:Math.min(20,501-start)},(_,i)=>spendStmt('2026-04-01','usd',String(10000+start+i),1)));
 expect(await stmt("SELECT COUNT(*) AS n FROM ad_spend_daily WHERE date='2026-04-01'").first()).toEqual({n:501});
 const r=await get('/reports/acquisition?from=2026-04-01&to=2026-04-02');expect(r.status).toBe(409);expect(r.json).toMatchObject({error:{code:'conflict',reason:'result_too_large',message:'النتيجة أكبر من الحد المسموح. ضيّق الفترة أو الفلاتر وجرّب تاني.'}});
},120000);
