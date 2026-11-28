import { beforeAll,expect,it } from 'vitest';
import type { Authorization,Principal } from '../src/contracts/api';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/reports/module';
import { sealMonth,monthSealState } from '../src/modules/reports/spend-seal';
import { acquisitionQuery } from '../src/modules/reports/acquisition';
import { env,resetFamilies,run,rows,ulid,admin,owner,competingBatch } from './support/accounting-review-2';
import { req } from './support/families-harness';

const now=new Date('2026-05-01T12:00:00.000Z'),at=now.toISOString(),table='acquisition_spend_month_seals';
const context=(p:Principal=admin,clock=now,db=env.DB,auth:Authorization={principal:p,permission:'reports.read',scope:'all'})=>({db,auth,now:clock,tx:new TxImpl({db,module:def,actor:p.kind==='user'?'user:'+p.userId:'service:'+p.tokenId,now:()=>clock})});
const spend=async(day:string,account:'usd'|'egp',amount:number,conversations=4,leads=2)=>{
  const id=ulid();
  await run('INSERT INTO ad_spend_daily(id,date,account,currency,spend,spend_charged,impressions,conversations,leads,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,10,?7,?8,?9,?9)',id,day,account,account==='usd'?'USD':'EGP',amount,account==='egp'?amount+100:null,conversations,leads,at);return id;
};
const report=(from='2026-01-01',to='2026-02-01',clock=now)=>acquisitionQuery(env.DB,from,to,clock);
const metric=(r:Awaited<ReturnType<typeof report>>,key:string,currency:string)=>r.metrics.find(v=>v.metric_key===key&&v.currency===currency);
const cost=(r:Awaited<ReturnType<typeof report>>,currency:string)=>metric(r,'meta_cost_per_conversation',currency);
const lead=(r:Awaited<ReturnType<typeof report>>,currency:string)=>metric(r,'meta_cost_per_lead',currency);
const before=async()=>({seals:await rows(table),audit:await rows('audit_log')});
beforeAll(resetFamilies,120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('unsealed full month, independent account seals, exact costs, stale totals/count and latest reseal',async()=>{
  const id=await spend('2026-01-01','usd',5,2,0);await spend('2026-01-31','egp',900,3,2);
  const removed=await spend('2026-01-10','usd',99);await run('UPDATE ad_spend_daily SET deleted_at=?2 WHERE id=?1',removed,at);
  expect(await monthSealState(env.DB,'usd','2026-01')).toBe('unsealed');
  expect(cost(await report(),'USD')).toMatchObject({availability:'unavailable',reason_code:'unsealed',spend_minor:null,conversations:null,cost_per_conversation_minor:null});
  const a=await sealMonth(context(),'usd','2026-01');expect(a).toMatchObject({account:'usd',currency:'USD',revision:1,row_count:1,spend_total_minor:5,sealed_by_user_id:'u_admin',sealed_at:at});
  expect(await monthSealState(env.DB,'usd','2026-01')).toBe('sealed_current');
  const r=await report();expect(cost(r,'USD')).toMatchObject({availability:'available',reason_code:null,spend_minor:5,conversations:2,n:2,cost_per_conversation_minor:3});
  expect(lead(r,'USD')).toMatchObject({availability:'unavailable',reason_code:'zero_denominator',spend_minor:5,leads:0,cost_per_lead_minor:null});
  expect(cost(r,'EGP')).toMatchObject({reason_code:'unsealed',spend_minor:null});
  await sealMonth(context(owner),'egp','2026-01');
  expect(cost(await report(),'EGP')).toMatchObject({spend_minor:900,conversations:3,cost_per_conversation_minor:300});
  expect(lead(await report(),'EGP')).toMatchObject({spend_minor:900,leads:2,cost_per_lead_minor:450});
  const partial=await report('2026-01-01','2026-01-02');expect(cost(partial,'USD')).toMatchObject({availability:'unavailable',reason_code:'incomplete_period',spend_minor:null});
  await run('UPDATE ad_spend_daily SET spend=7 WHERE id=?1',id);
  expect(await monthSealState(env.DB,'usd','2026-01')).toBe('sealed_stale');
  expect(cost(await report(),'USD')).toMatchObject({availability:'unavailable',reason_code:'sealed_stale',spend_minor:null,conversations:null});
  const b=await sealMonth(context(),'usd','2026-01');expect(b).toMatchObject({revision:2,row_count:1,spend_total_minor:7});
  expect(cost(await report(),'USD')).toMatchObject({cost_per_conversation_minor:4});
  await spend('2026-01-20','usd',0,0,0);
  expect(await monthSealState(env.DB,'usd','2026-01')).toBe('sealed_stale');
  expect(lead(await report(),'USD')).toMatchObject({reason_code:'sealed_stale',cost_per_lead_minor:null});
  const c=await sealMonth(context(),'usd','2026-01');expect(c).toMatchObject({revision:3,row_count:2,spend_total_minor:7});
  expect(await monthSealState(env.DB,'usd','2026-01')).toBe('sealed_current');
  expect((await rows(table)).filter(v=>v.account==='usd'&&v.month==='2026-01').sort((x,y)=>Number(x.revision)-Number(y.revision))).toEqual([a,b,c]);
  const prior=await before(),http=await req('GET','/reports/acquisition?from=2026-01-01&to=2026-02-01','admin');
  expect(http.status).toBe(200);expect(cost(http.json,'USD')).toMatchObject({availability:'available',cost_per_conversation_minor:4});
  expect(await before()).toEqual(prior);
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('Cairo month boundary, human roles, invalid params and missing/zero counts',async()=>{
  const initial=await before();
  for(const role of ['sales','marketing','teacher','coordinator'] as const)await expect(sealMonth(context({kind:'user',userId:'u_'+role,role}),'usd','2026-02')).rejects.toMatchObject({code:'forbidden'});
  await expect(sealMonth(context({kind:'service',tokenId:'fake',scopes:['reports.read']}),'usd','2026-02')).rejects.toMatchObject({code:'forbidden'});
  await expect(sealMonth(context({kind:'user',userId:'u_sales',role:'admin'}),'usd','2026-02')).rejects.toMatchObject({code:'forbidden'});
  await expect(sealMonth(context(admin,now,env.DB,{principal:admin,permission:'reports.read',scope:'team'}),'usd','2026-02')).rejects.toMatchObject({code:'forbidden'});
  for(const m of ['2026-2','2026-13','2026-05','2026-06'])await expect(sealMonth(context(),'usd',m)).rejects.toMatchObject({code:'validation'});
  await expect(sealMonth(context(),'eur' as 'usd','2026-02')).rejects.toMatchObject({code:'validation'});
  await expect(sealMonth(context(admin,new Date('2026-04-30T20:59:59.999Z')),'usd','2026-04')).rejects.toMatchObject({code:'validation'});
  expect(await before()).toEqual(initial);
  const boundary=new Date('2026-04-30T21:00:00.000Z');
  await spend('2026-04-01','usd',0,2,0);
  expect(cost(await report('2026-04-01','2026-05-01',new Date(boundary.getTime()-1)),'USD')).toMatchObject({availability:'unavailable',reason_code:'incomplete_period'});
  await sealMonth(context(owner,boundary),'usd','2026-04');
  expect(cost(await report('2026-04-01','2026-05-01',boundary),'USD')).toMatchObject({availability:'available',spend_minor:0,cost_per_conversation_minor:0});
  await sealMonth(context(),'egp','2026-04');
  expect(cost(await report('2026-04-01','2026-05-01',boundary),'EGP')).toMatchObject({availability:'unavailable',reason_code:'missing_source',conversations:null,cost_per_conversation_minor:null});
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('append-only including REPLACE and commit-time spend race rollback',async()=>{
  const id=await spend('2026-03-01','usd',20),a=await sealMonth(context(),'usd','2026-03'),prior=await before();
  await expect(run('UPDATE acquisition_spend_month_seals SET spend_total_minor=21 WHERE id=?1',a.id)).rejects.toThrow(/acquisition_spend_seal_immutable/);
  await expect(run('DELETE FROM acquisition_spend_month_seals WHERE id=?1',a.id)).rejects.toThrow(/acquisition_spend_seal_immutable/);
  await expect(run('INSERT OR REPLACE INTO acquisition_spend_month_seals SELECT * FROM acquisition_spend_month_seals WHERE id=?1',a.id)).rejects.toThrow(/acquisition_spend_seal_conflict/);
  const db=competingBatch(async()=>{await run('UPDATE ad_spend_daily SET spend=21 WHERE id=?1',id);});
  await expect(sealMonth(context(admin,now,db),'usd','2026-03')).rejects.toMatchObject({code:'conflict'});
  expect(await before()).toEqual(prior);expect(await monthSealState(env.DB,'usd','2026-03')).toBe('sealed_stale');
},120000);
