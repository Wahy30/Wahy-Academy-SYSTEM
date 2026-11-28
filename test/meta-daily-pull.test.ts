// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { buildRuntime } from '../src/worker/registry';
import { MODULES } from '../src/worker/modules';
import { runDaily } from '../src/worker/cron';
import { runJobBatch, MAX_JOB_ATTEMPTS } from '../src/worker/jobs';
import { createMetaModule } from '../src/modules/meta/module';
import { META_PULL_JOB } from '../src/modules/meta/daily-pull';
import type { MetaDailySpend,MetaInsightsClient,MetaPullAccount } from '../src/integrations/meta-insights';
import { call } from './support/harness';
import { ulid } from '../src/shared/ulid';
import { createAdSpendAccount } from '../src/modules/billing/ad-spend';
import { def as billingDef } from '../src/modules/billing/module';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
const now=new Date('2026-01-15T03:00:00.000Z'),date='2026-01-14',local={...env,APP_ENV:'local' as const};
const sample:MetaDailySpend={amount_minor:321,currency:'USD',impressions:12,conversations:2,leads:1};
class FakeMetaInsightsClient implements MetaInsightsClient {
  calls:Array<[MetaPullAccount,string]>=[];
  constructor(private readonly result:MetaDailySpend|null|Error){}
  async fetchDailySpend(account:MetaPullAccount,day:string){this.calls.push([account,day]);if(this.result instanceof Error)throw this.result;return this.result;}
}
function runtime(client?:MetaInsightsClient){const rt=buildRuntime(MODULES.map(m=>m.def.name==='meta'?createMetaModule(client?{account:'usd',client}:undefined):m));rt.daily=rt.daily.filter(h=>h.module.def.name==='meta');return rt;}
const jobs=()=>env.DB.prepare('SELECT id,status,cursor,progress,attempts,error FROM jobs WHERE type=?1').bind(META_PULL_JOB).all<{id:string;status:string;cursor:string|null;progress:number;attempts:number;error:string|null}>();
const spend=()=>env.DB.prepare('SELECT date,account,spend,currency,impressions,conversations,leads FROM ad_spend_daily ORDER BY date').all();
const count=async(sql:string,...args:unknown[])=>(await env.DB.prepare(sql).bind(...args).first<{n:number}>())!.n;
const audits=()=>count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='ad_spend_daily' AND action='create'");
const billing=()=>count('SELECT COUNT(*) AS n FROM ad_spend_entries');
const manual={date,account:'usd',currency:'USD',spend:321,impressions:12,conversations:2,leads:1};
async function queue(rt:ReturnType<typeof runtime>){expect((await runDaily(local,rt,now)).failed).toEqual([]);const j=(await jobs()).results;expect(j).toHaveLength(1);return j[0]!.id;}
async function exhaust(rt:ReturnType<typeof runtime>,id:string){for(let i=0;i<MAX_JOB_ATTEMPTS;i++)expect(await runJobBatch(local,rt,id,new Date(now.getTime()+i*300000))).toBe(i===MAX_JOB_ATTEMPTS-1?'failed':'error');}
beforeEach(async()=>{await env.DB.batch([env.DB.prepare('DELETE FROM ad_spend_daily'),env.DB.prepare('DELETE FROM jobs WHERE type=?1').bind(META_PULL_JOB)]);vi.spyOn(globalThis,'fetch').mockRejectedValue(new Error('network forbidden'));});
afterEach(()=>{try{expect(globalThis.fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();}});
describe('fake daily Meta spend, existing manual/CSV store',()=>{
  it('unconfigured default and nonlocal fake never enqueue, fetch or write spend',async()=>{
    const log=vi.spyOn(console,'info'),client=new FakeMetaInsightsClient(sample);
    await runDaily(local,runtime(),now);await runDaily({...local,APP_ENV:'staging'},runtime(client),now);await runDaily({...local,APP_ENV:'production'},runtime(client),now);
    expect(log).toHaveBeenCalledWith('meta daily spend: not configured');expect(client.calls).toEqual([]);expect((await jobs()).results).toEqual([]);expect((await spend()).results).toEqual([]);
  });
  it('Cairo yesterday, repeat daily and job tick are idempotent; manual re-entry uses same row',async()=>{
    const client=new FakeMetaInsightsClient(sample),rt=runtime(client),before=await audits(),ledgerBefore=await billing(),id=await queue(rt);
    expect(await queue(rt)).toBe(id);expect(await runJobBatch(local,rt,id,now)).toBe('done');expect(await runJobBatch(local,rt,id,now)).toBe('skipped');expect(await queue(rt)).toBe(id);
    expect(client.calls).toEqual([['usd',date]]);expect((await jobs()).results[0]).toMatchObject({status:'done',cursor:'observed',progress:1});
    expect((await spend()).results).toEqual([manual]);expect(await audits()-before).toBe(1);expect(await billing()).toBe(ledgerBefore);
    const res=await call(rt,'POST','/api/meta/spend',{role:'marketing',body:manual});expect(res.status).toBe(200);expect(await res.json()).toEqual({inserted:0,skipped:1});
  });
  it('manual existing row is reused, not reinserted',async()=>{
    const rt=runtime(new FakeMetaInsightsClient(sample)),res=await call(rt,'POST','/api/meta/spend',{role:'marketing',body:manual});expect(res.status).toBe(200);
    const before=await audits(),id=await queue(rt);expect(await runJobBatch(local,rt,id,now)).toBe('done');
    expect((await jobs()).results[0]).toMatchObject({cursor:'observed',progress:0});expect((await spend()).results).toEqual([manual]);expect(await audits()).toBe(before);
  });
  it.each([null,{...sample,amount_minor:0}])('missing versus explicit zero: %j',async observed=>{
    const rt=runtime(new FakeMetaInsightsClient(observed)),id=await queue(rt),before=await audits();
    expect(await runJobBatch(local,rt,id,now)).toBe('done');expect((await jobs()).results[0]).toMatchObject({cursor:observed===null?'missing':'observed',progress:observed===null?0:1});
    expect((await spend()).results).toEqual(observed===null?[]:[{...manual,spend:0}]);expect(await audits()-before).toBe(observed===null?0:1);
  });
  it.each([{...sample,currency:'EGP' as const},{...sample,amount_minor:1.5},{...sample,impressions:undefined as unknown as number},new Error('fictional sensitive upstream error')])('failure leaves spend and audit unchanged, creates existing failed-job task: %j',async result=>{
    const rt=runtime(new FakeMetaInsightsClient(result)),id=await queue(rt),before=await audits(),ledgerBefore=await billing();
    await exhaust(rt,id);expect((await jobs()).results[0]).toMatchObject({status:'failed',attempts:MAX_JOB_ATTEMPTS,cursor:null});expect((await jobs()).results[0]!.error).not.toContain('fictional sensitive');
    expect((await spend()).results).toEqual([]);expect(await audits()).toBe(before);expect(await billing()).toBe(ledgerBefore);
    expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1','job_failed:'+id)).toBe(1);
  });
  it('conflicting manual amount is never overwritten',async()=>{
    const rt=runtime(new FakeMetaInsightsClient(sample)),res=await call(rt,'POST','/api/meta/spend',{role:'marketing',body:{...manual,spend:999}});expect(res.status).toBe(200);
    const before=await audits(),id=await queue(rt);await exhaust(rt,id);expect((await spend()).results).toEqual([{...manual,spend:999}]);expect(await audits()).toBe(before);
  });
  it('blocks the fake pull when a normalized Meta account already exists',async()=>{
    const client=new FakeMetaInsightsClient(sample),rt=runtime(client),id=await queue(rt);
    await env.DB.prepare("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES('u_meta_fake','Fake Admin','u_meta_fake','x','admin',1,?1,?1)").bind(now.toISOString()).run();
    const principal={kind:'user',userId:'u_meta_fake',role:'admin'} as const;
    const {account_id}=await createAdSpendAccount({db:env.DB,now,auth:authorize(principal,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:billingDef,actor:'user:u_meta_fake',now:()=>now})},{platform:'meta',platform_account_id:'fake_test',currency:'USD',sync_start_date:date,active:true});
    try{await exhaust(rt,id);expect(client.calls).toEqual([]);expect((await spend()).results).toEqual([]);}
    finally{
      // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
      // Test-only scoped cleanup, following billing-ad-spend.test.ts: restore immutable guards in the same batch.
      const names=['billing_ad_spend_account_history_no_delete','billing_ad_spend_accounts_no_delete'];
      const defs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
      if(defs.some(d=>!d?.sql))throw Error('missing spend cleanup guard');
      await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM ad_spend_account_history WHERE account_id=?1').bind(account_id),env.DB.prepare('DELETE FROM ad_spend_accounts WHERE id=?1').bind(account_id),...defs.map(d=>env.DB.prepare(d!.sql)),env.DB.prepare("DELETE FROM users WHERE id='u_meta_fake'")]);
    }
  });
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it('failed and soft-deleted jobs permanently reserve the account/date key',async()=>{
    const client=new FakeMetaInsightsClient(new Error('fictional failure')),rt=runtime(client),id=await queue(rt);
    await exhaust(rt,id);
    for(const deleted of [false,true]){
      if(deleted)await env.DB.prepare('UPDATE jobs SET deleted_at=?2 WHERE id=?1').bind(id,now.toISOString()).run();
      expect(await queue(rt)).toBe(id);
      await expect(env.DB.prepare("INSERT INTO jobs(id,type,payload_json,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,'queued',?4,'cron:daily',?4)").bind(ulid(),META_PULL_JOB,JSON.stringify({account:'usd',date}),now.toISOString()).run()).rejects.toThrow(/UNIQUE constraint failed: index ['"]idx_jobs_meta_daily_account_date['"]/i);
      expect((await jobs()).results).toMatchObject([{id,status:'failed',attempts:MAX_JOB_ATTEMPTS}]);
    }
    expect(client.calls).toHaveLength(MAX_JOB_ATTEMPTS);
  });
  it('D1 rejects a second scheduled account/date key even outside scheduler',async()=>{
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const rt=runtime(new FakeMetaInsightsClient(sample)),id=await queue(rt),duplicate=ulid();
    expect(duplicate).not.toBe(id);
    await expect(env.DB.prepare("INSERT INTO jobs(id,type,payload_json,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,'queued',?4,'cron:daily',?4)").bind(duplicate,META_PULL_JOB,JSON.stringify({account:'usd',date}),now.toISOString()).run()).rejects.toThrow(/UNIQUE constraint failed: index ['"]idx_jobs_meta_daily_account_date['"]/i);
    const remaining=(await jobs()).results;expect(remaining).toHaveLength(1);expect(remaining[0]!.id).toBe(id);
  });
});
