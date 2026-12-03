// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// All values fictional. Real routes, real local D1, existing jobs runner; network forbidden.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { buildRuntime } from '../src/worker/registry';
import { MODULES } from '../src/worker/modules';
import { runDaily } from '../src/worker/cron';
import { runJobBatch,MAX_JOB_ATTEMPTS } from '../src/worker/jobs';
import { createMetaModule } from '../src/modules/meta/module';
import { META_CONNECTION_JOB } from '../src/modules/meta/connection';
import { META_PULL_JOB } from '../src/modules/meta/daily-pull';
import { b64url } from '../src/shared/crypto';
import { call,count } from './support/harness';
import { resetFamilies } from './support/families-harness';
import type { Env } from '../src/worker/env';
import type { MetaCredentialClientFactory } from '../src/integrations/meta-graph';
const path='/api/meta/connection',at=new Date('2026-01-15T03:00:00.000Z');
const key=b64url(new Uint8Array(32).fill(37)),local:Env={...env,APP_ENV:'local',INTEGRATION_ENC_KEY:key};
const secret='fictional-test-credential-123',replacement='fictional-replacement-456',account_id='1234567890';
const fakeTest=vi.fn(async(_date:string)=>{}),fakeFetch=vi.fn(async(_account:'usd',_date:string)=>({amount_minor:321,currency:'USD' as const,impressions:12,conversations:2,leads:1}));
const factory=vi.fn<MetaCredentialClientFactory>(()=>({testConnection:fakeTest,fetchDailySpend:fakeFetch}));
const runtime=()=>{const rt=buildRuntime(MODULES.map(m=>m.def.name==='meta'?createMetaModule(undefined,factory):m));rt.daily=rt.daily.filter(h=>h.module.def.name==='meta');return rt;};
const request=(rt:ReturnType<typeof runtime>,method:string,p=path,body?:unknown,over:Partial<Parameters<typeof call>[3]>= {})=>call(rt,method,p,{role:'owner',body,envOverride:local,...over});
const status=async(rt:ReturnType<typeof runtime>)=>(await request(rt,'GET')).json();
const save=(rt:ReturnType<typeof runtime>,token=secret)=>request(rt,'POST',path,{account_id,access_token:token});
const row=()=>env.DB.prepare("SELECT * FROM integration_credentials WHERE id='meta'").first<{revision:string;account_ciphertext:string;token_ciphertext:string|null;test_job_id:string|null}>();
const job=async(type:string)=>type===META_CONNECTION_JOB?(await row())!.test_job_id!:(await env.DB.prepare('SELECT id FROM jobs WHERE type=?1 ORDER BY created_at DESC,id DESC LIMIT 1').bind(type).first<{id:string}>())!.id;
const spend=()=>count('SELECT COUNT(*) AS n FROM ad_spend_daily');
const safeLogs=async()=>JSON.stringify(await Promise.all(['audit_log','jobs','events','settings'].map(t=>env.DB.prepare('SELECT * FROM '+t).all())));
beforeEach(async()=>{
  await resetFamilies();await env.DB.batch([env.DB.prepare('DELETE FROM integration_credentials'),env.DB.prepare('DELETE FROM ad_spend_daily')]);
  fakeTest.mockClear();fakeFetch.mockClear();factory.mockClear();vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('network forbidden'));
});
afterEach(()=>{try{expect(globalThis.fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();}});
it('every connection route is active-human-owner only; errors and reads never echo credential values',async()=>{
  const rt=runtime(),ops=[['GET',path,undefined],['POST',path,{account_id,access_token:secret}],['POST',path+'/test',{}],['DELETE',path,{}],['GET','/api/meta/spend/sync',undefined],['POST','/api/meta/spend/snapshot',{}],['GET','/api/meta/spend/period?from=2026-01-01&to=2026-01-02',undefined]] as const;
  for(const [method,p,body] of ops){
    for(const role of ['admin','marketing','sales','teacher','coordinator'] as const)expect((await request(rt,method,p,body,{role})).status).toBe(403);
    expect((await request(rt,method,p,body,{role:undefined,token:'settings.manage'})).status).toBe(403);
    expect((await request(rt,method,p,body,{role:undefined})).status).toBe(401);
  }
  expect((await request(rt,'POST',path,{account_id,access_token:secret},{origin:'https://fictional.invalid'})).status).toBe(403);
  await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_owner'").run();
  expect((await request(rt,'GET')).status).toBe(403);expect((await save(rt)).status).toBe(403);
  await env.DB.prepare("UPDATE users SET active=1 WHERE id='u_owner'").run();
  expect(await row()).toBeNull();expect((await request(rt,'POST',path,{account_id,access_token:secret,unexpected:'fake'})).status).toBe(400);
  expect((await request(rt,'POST',path,{account_id,access_token:secret},{envOverride:{...local,INTEGRATION_ENC_KEY:undefined}})).status).toBe(500);expect(await row()).toBeNull();
  const saved=await save(rt);expect(saved.status).toBe(200);expect(await saved.json()).toEqual({configured:true});
  const stored=await row();expect(stored?.account_ciphertext).toMatch(/^v1\./);expect(stored?.token_ciphertext).toMatch(/^v1\./);
  expect(JSON.stringify(stored)).not.toContain(secret);expect(JSON.stringify(stored)).not.toContain(account_id);
  const r=await request(rt,'GET');expect(r.headers.get('cache-control')).toBe('no-store');expect(await r.json()).toEqual({configured:true,connection_status:'untested',pull_status:'awaiting connection'});
  expect(await safeLogs()).not.toContain(secret);expect(await safeLogs()).not.toContain(stored!.token_ciphertext!);expect(await safeLogs()).not.toContain(account_id);
  expect(factory).not.toHaveBeenCalled();expect(await spend()).toBe(0);
});
it('test is queued, not external I/O; verified revision pulls once, rotates safely and disconnects without rewriting spend',async()=>{
  const rt=runtime();expect((await save(rt)).status).toBe(200);
  await runDaily(local,rt,at);expect(await count('SELECT COUNT(*) AS n FROM jobs WHERE type=?1',META_PULL_JOB)).toBe(0);
  const queued=await request(rt,'POST',path+'/test',{});expect(queued.status).toBe(202);expect(fakeTest).not.toHaveBeenCalled();
  expect((await request(rt,'POST',path+'/test',{})).status).toBe(202);expect(await count('SELECT COUNT(*) AS n FROM jobs WHERE type=?1',META_CONNECTION_JOB)).toBe(1);
  expect(await runJobBatch(local,rt,await job(META_CONNECTION_JOB),at)).toBe('done');expect(fakeTest).toHaveBeenCalledWith('2026-01-14');
  expect(factory).toHaveBeenCalledWith({account_id,access_token:secret});expect(await status(rt)).toMatchObject({connection_status:'connected',pull_status:'ready'});
  await runDaily(local,rt,at);await runDaily(local,rt,at);const first=await job(META_PULL_JOB);
  expect(await runJobBatch(local,rt,first,at)).toBe('done');expect(await runJobBatch(local,rt,first,at)).toBe('skipped');expect(fakeFetch).toHaveBeenCalledTimes(1);
  expect(await env.DB.prepare('SELECT spend,currency FROM ad_spend_daily').first()).toEqual({spend:321,currency:'USD'});expect(await status(rt)).toMatchObject({pull_status:'observed'});
  const synced = await request(rt, 'GET', '/api/meta/spend/sync');
  expect(await synced.json()).toMatchObject({days: [{date: '2026-01-14', spend: 321}]});
  const prior=await row();expect((await save(rt,replacement)).status).toBe(200);expect((await row())?.revision).not.toBe(prior?.revision);expect((await row())?.token_ciphertext).not.toBe(prior?.token_ciphertext);
  expect(await status(rt)).toMatchObject({connection_status:'untested'});expect((await request(rt,'POST',path,{account_id:'987654321',access_token:replacement})).status).toBe(409);
  expect((await request(rt,'POST',path+'/test',{})).status).toBe(202);const oldJob=await job(META_CONNECTION_JOB);
  expect((await request(rt,'DELETE',path,{})).status).toBe(200);expect((await row())?.token_ciphertext).toBeNull();
  expect(await runJobBatch(local,rt,oldJob,at)).toBe('done');expect(fakeTest).toHaveBeenCalledTimes(1);expect(await status(rt)).toEqual({configured:false,connection_status:'not_configured',pull_status:'not configured'});
  expect(await spend()).toBe(1);expect(await safeLogs()).not.toContain(replacement);expect(await safeLogs()).not.toContain(secret);
});
it('provider failure and corrupt ciphertext fail closed and upstream text is never persisted',async()=>{
  const logs=[vi.spyOn(console,'error').mockImplementation(()=>{}),vi.spyOn(console,'warn').mockImplementation(()=>{}),vi.spyOn(console,'info').mockImplementation(()=>{})];
  const rt=runtime();expect((await save(rt)).status).toBe(200);const upstream='fictional-provider-error-with-'+secret;
  fakeTest.mockRejectedValueOnce(Error(upstream));expect((await request(rt,'POST',path+'/test',{})).status).toBe(202);
  const id=await job(META_CONNECTION_JOB);expect(await runJobBatch(local,rt,id,at)).toBe('error');
  const failure=await env.DB.prepare('SELECT error FROM jobs WHERE id=?1').bind(id).first();expect(failure).toEqual({error:'meta connection test failed'});
  await env.DB.prepare("UPDATE integration_credentials SET token_ciphertext='v1.corrupt.ciphertext' WHERE id='meta'").run();
  for(let i=1;i<MAX_JOB_ATTEMPTS;i++)expect(await runJobBatch(local,rt,id,new Date(at.getTime()+i*300000))).toBe(i===MAX_JOB_ATTEMPTS-1?'failed':'error');
  expect(await status(rt)).toMatchObject({connection_status:'failed'});await runDaily(local,rt,at);expect(await spend()).toBe(0);expect(fakeFetch).not.toHaveBeenCalled();expect(await safeLogs()).not.toContain(upstream);
  const logText=logs.flatMap(log=>log.mock.calls.flatMap(args=>args.map(arg=>String(arg)))).join(' ');expect(logText).not.toContain(secret);expect(logText).not.toContain(upstream);
  expect((await request(rt,'DELETE',path,{}, {envOverride:{...local,INTEGRATION_ENC_KEY:undefined}})).status).toBe(200);
});
it('a queued credential-backed pull never uses a replacement token or writes after disconnection',async()=>{
  const rt=runtime();await save(rt);await request(rt,'POST',path+'/test',{});await runJobBatch(local,rt,await job(META_CONNECTION_JOB),at);await runDaily(local,rt,at);
  const id=await job(META_PULL_JOB);await request(rt,'DELETE',path,{});expect(await runJobBatch(local,rt,id,at)).toBe('done');
  expect(fakeFetch).not.toHaveBeenCalled();expect(await spend()).toBe(0);
});
it('nonlocal fake injection stays disabled even with stored credentials',async()=>{
  const rt=runtime(),staging:Env={...local,APP_ENV:'staging'};
  expect((await request(rt,'POST',path,{account_id,access_token:secret},{envOverride:staging})).status).toBe(200);
  expect((await request(rt,'POST',path+'/test',{}, {envOverride:staging})).status).toBe(409);
  await runDaily(staging,rt,at);expect(factory).not.toHaveBeenCalled();expect(await spend()).toBe(0);
});
it('disconnect during an observed pull prevents its financial commit',async()=>{
  const rt=runtime();expect((await save(rt)).status).toBe(200);expect((await request(rt,'POST',path+'/test',{})).status).toBe(202);
  expect(await runJobBatch(local,rt,await job(META_CONNECTION_JOB),at)).toBe('done');await runDaily(local,rt,at);
  let disconnectStatus=0;fakeFetch.mockImplementationOnce(async()=>{disconnectStatus=(await request(rt,'DELETE',path,{})).status;return {amount_minor:321,currency:'USD',impressions:12,conversations:2,leads:1};});
  const id=await job(META_PULL_JOB);expect(await runJobBatch(local,rt,id,at)).toBe('error');expect(disconnectStatus).toBe(200);expect(fakeFetch).toHaveBeenCalledTimes(1);expect(await spend()).toBe(0);
  expect(await runJobBatch(local,rt,id,new Date(at.getTime()+300000))).toBe('done');expect(fakeFetch).toHaveBeenCalledTimes(1);expect(await spend()).toBe(0);
});

it('reads the current account day without adding a daily spend row', async () => {
  const rt = runtime();
  const staging: Env = { // التسمية اتاريخية: منطق السحب الحي بيتجرب كإنتاج — Meta إنتاج-بس بعد Dot 14 (staging مقفول حتى مع السويتش)
    ...local, APP_ENV: 'production', META_LIVE_READ_ENABLED: 'true', META_LIVE_PULL_ENABLED: 'true',
    META_GRAPH_VERSION: 'v24.0', META_CONVERSATION_ACTION: 'conversation',
    META_LEAD_ACTION: 'lead', META_ACTION_ATTRIBUTION_WINDOWS: '7d_click', META_ACTION_REPORT_TIME: 'impression',
  };
  const over = {envOverride: staging};
  const fetcher = vi.mocked(globalThis.fetch);
  const zone = 'America/Los_Angeles';
  const graphAccount = {account_id, currency: 'USD', timezone_name: zone};
  try {
    expect((await request(rt, 'POST', path, {account_id, access_token: secret}, over)).status).toBe(200);
    expect((await request(rt, 'POST', '/api/meta/spend/snapshot', {}, over)).status).toBe(409);
    expect((await request(rt, 'POST', path + '/test', {}, over)).status).toBe(202);
    fetcher.mockResolvedValueOnce(Response.json(graphAccount)).mockResolvedValueOnce(Response.json({data: []}));
    expect(await runJobBatch(staging, rt, await job(META_CONNECTION_JOB), at)).toBe('done');

    fetcher.mockResolvedValueOnce(Response.json(graphAccount)).mockImplementationOnce(async url => {
      const query = new URL(String(url)).searchParams;
      const day = JSON.parse(query.get('time_range')!).since;
      return Response.json({data: [{
        account_id, account_currency: 'USD', date_start: day, date_stop: day, spend: '3.21', impressions: '1',
      }]});
    });
    const res = await request(rt, 'POST', '/api/meta/spend/snapshot', {}, over);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const snapshot = await res.json<{date: string; requested_at: string; spend: number}>();
    const {localDate} = await import('../src/shared/time');
    expect(snapshot.date).toBe(localDate(new Date(snapshot.requested_at), zone));
    expect(snapshot.spend).toBe(321);
    expect(await spend()).toBe(0);
    expect(fetcher).toHaveBeenCalledTimes(4);
    const period = '/api/meta/spend/period';
    const selected = period + '?from=2026-01-10&to=2026-01-12';
    const readOnly = {envOverride: {...staging, META_LIVE_PULL_ENABLED: 'false'}};
    for (const bad of [period, selected + '&to=2026-01-13', period + '?from=2026-01-01&to=2026-04-01']) {
      expect((await request(rt, 'GET', bad, undefined, readOnly)).status).toBe(400);
    }
    expect(fetcher).toHaveBeenCalledTimes(4);
    const spendRow = (date: string, spend: string) =>
      ({account_id, account_currency: 'USD', date_start: date, date_stop: date, spend});
    fetcher.mockResolvedValueOnce(Response.json(graphAccount)).mockImplementationOnce(async url => {
      const query = new URL(String(url)).searchParams;
      expect(JSON.parse(query.get('time_range')!)).toEqual({since: '2026-01-10', until: '2026-01-12'});
      expect(query.get('time_increment')).toBe('1');
      return Response.json({data: [spendRow('2026-01-12', '0'), spendRow('2026-01-10', '3.21')]});
    });
    const report = await request(rt, 'GET', selected, undefined, readOnly);
    expect(report.status).toBe(200);
    expect(report.headers.get('cache-control')).toBe('no-store');
    expect(await report.json()).toMatchObject({total_minor: 321, days: [
      {date: '2026-01-10', spend: 321}, {date: '2026-01-11', spend: null}, {date: '2026-01-12', spend: 0},
    ]});
    fetcher.mockResolvedValueOnce(Response.json(graphAccount)).mockResolvedValueOnce(
      Response.json({data: [spendRow('2026-01-10', '3.21'), spendRow('2026-01-10', '3.21')]}),
    );
    expect((await request(rt, 'GET', selected, undefined, readOnly)).status).toBe(500);

    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date('2026-11-29T22:18:00.000Z'));
    try {
      fetcher.mockResolvedValueOnce(Response.json(graphAccount)).mockImplementationOnce(async url => {
        const range = new URL(String(url)).searchParams.get('time_range');
        expect(JSON.parse(range!)).toEqual({since: '2026-09-15', until: '2026-11-29'});
        return Response.json({data: [spendRow('2026-11-29', '3.21')]});
      });
      const cairoToday = await request(rt, 'GET', period + '?from=2026-09-15&to=2026-11-30', undefined, readOnly);
      expect(cairoToday.status).toBe(200);
      expect(await cairoToday.json()).toMatchObject({
        from: '2026-09-15', to: '2026-11-29', requested_to: '2026-11-30', account_today: '2026-11-29', total_minor: 321,
      });
      const calls = fetcher.mock.calls.length;
      fetcher.mockResolvedValueOnce(Response.json(graphAccount)).mockResolvedValueOnce(Response.json(graphAccount));
      for (const range of ['from=2026-11-30&to=2026-11-30', 'from=2026-11-29&to=2026-12-01']) {
        expect((await request(rt, 'GET', period + '?' + range, undefined, readOnly)).status).toBe(400);
      }
      expect(fetcher).toHaveBeenCalledTimes(calls + 2);
    } finally {
      vi.useRealTimers();
    }
    expect(await spend()).toBe(0);
  } finally {
    fetcher.mockClear();
  }
});
