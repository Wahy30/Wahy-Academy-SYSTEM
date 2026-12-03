// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Synthetic transport only; real-service test pending deployment.
import { env } from 'cloudflare:test';
import { afterEach,expect,it,vi } from 'vitest';
import { graphMetaClient,metaLiveReadReady,metaLivePullReady,metaMappingFingerprint } from '../src/integrations/meta-graph';
import type { Env } from '../src/worker/env';
// منطق القراءة الحية بيتجرب كإنتاج (Meta بقى إنتاج-بس بعد Dot 14 — الحارس في staging-outbound-guard)
const fixture:Env={...env,APP_ENV:'production',META_LIVE_READ_ENABLED:'true',META_GRAPH_VERSION:'v99.0',META_CONVERSATION_ACTION:'fictional.conversation',META_LEAD_ACTION:'fictional.lead',META_ACTION_ATTRIBUTION_WINDOWS:'7d_click',META_ACTION_REPORT_TIME:'conversion'};
const credential={account_id:'1234567890',access_token:'fictional-read-only-token'},day='2026-01-14';
const account={account_id:credential.account_id,currency:'USD',timezone_name:'Africa/Cairo'};
const daily={account_id:credential.account_id,account_currency:'USD',date_start:day,date_stop:day,spend:'12.34',impressions:'42',actions:[{action_type:'fictional.conversation',value:'2'},{action_type:'fictional.lead',value:'1'}]};
const json=(value:unknown)=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const fake=(first:unknown,second:unknown)=>vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('network forbidden')).mockResolvedValueOnce(json(first)).mockResolvedValueOnce(json(second));
afterEach(()=>{vi.restoreAllMocks();});
it('dormant flags, fixed HTTPS origin, Authorization header only, exact USD minor units',async()=>{
  expect(metaLiveReadReady({...fixture,META_LIVE_READ_ENABLED:undefined})).toBe(false);expect(metaLivePullReady(fixture)).toBe(false);
  expect(await metaMappingFingerprint({...fixture,META_LEAD_ACTION:'fictional.changed'})).not.toBe(await metaMappingFingerprint(fixture));
  expect(()=>graphMetaClient({...fixture,APP_ENV:'local'},credential)).toThrow('meta connection unavailable');
  const fetcher=fake(account,{data:[daily]});
  expect(await graphMetaClient(fixture,credential).fetchDailySpend('usd',day)).toEqual({amount_minor:1234,currency:'USD',impressions:42,conversations:2,leads:1});
  for(const [url,opts] of fetcher.mock.calls){expect(new URL(String(url)).origin).toBe('https://graph.facebook.com');expect(String(url)).not.toContain(credential.access_token);expect(new Headers(opts?.headers).get('Authorization')).toBe('Bearer '+credential.access_token);expect(opts?.redirect).toBe('manual');}
});
it.each([{data:[{...daily,spend:'0.001'}]},{data:[{...daily,account_currency:'EGP'}]},{data:[{...daily,date_stop:'2026-01-15'}]},{data:[{...daily,actions:{}}]},{data:[{...daily,actions:[{action_type:'fictional.lead',value:'1'},{action_type:'fictional.lead',value:'2'}]}]},{data:[daily,daily]},{data:[daily],paging:{next:'https://fictional.invalid'}},{error:{message:credential.access_token}}])('rejects ambiguous or invalid observation without exposing upstream data',async value=>{
  fake(account,value);await expect(graphMetaClient(fixture,credential).fetchDailySpend('usd',day)).rejects.toThrow(/^meta connection unavailable$/);
});
it('invalid timezone fails before spend query; null day is not a zero row',async()=>{
  const f=fake({...account,timezone_name:'invalid'},{data:[]});await expect(graphMetaClient(fixture,credential).fetchDailySpend('usd',day)).rejects.toThrow('meta connection unavailable');expect(f).toHaveBeenCalledTimes(1);f.mockRestore();
  fake(account,{data:[]});expect(await graphMetaClient(fixture,credential).fetchDailySpend('usd',day)).toBeNull();
});
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('Meta omits actions, or one action type, when its count is zero: that is a real zero, money stays exact',async()=>{
  const {actions:_a,...noActions}=daily;
  fake(account,{data:[noActions]});expect(await graphMetaClient(fixture,credential).fetchDailySpend('usd',day)).toEqual({amount_minor:1234,currency:'USD',impressions:42,conversations:0,leads:0});
  fake(account,{data:[{...daily,actions:[{action_type:'fictional.lead',value:'3'}]}]});expect(await graphMetaClient(fixture,credential).fetchDailySpend('usd',day)).toEqual({amount_minor:1234,currency:'USD',impressions:42,conversations:0,leads:3});
});

it('diagnoses Meta errors without recording messages or credentials', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(account)).mockResolvedValueOnce(
    Response.json({ error: { code: 190, error_subcode: 463, message: credential.access_token } }, { status: 400 }),
  );
  await expect(graphMetaClient(fixture, credential).testConnection(day)).rejects.toThrow(
    /^meta graph insights: provider_error http=400 code=190 subcode=463$/,
  );
});

it('tests the latest completed day in the Meta account timezone', async () => {
  const fetcher = fake({ ...account, timezone_name: 'America/Los_Angeles' }, { data: [] });
  const client = graphMetaClient(fixture, credential);
  const selected = await client.latestCompletedDay!(new Date('2026-01-15T03:00:00Z'));
  expect(selected).toBe('2026-01-13');
  await client.testConnection(selected);
  expect(fetcher).toHaveBeenCalledTimes(2);
  const query = new URL(String(fetcher.mock.calls[1]![0])).searchParams;
  expect(JSON.parse(query.get('time_range')!)).toEqual({ since: selected, until: selected });
  fetcher.mockRestore();
  fake({ ...account, timezone_name: 'America/Los_Angeles' }, { data: [{ ...daily, date_start: selected, date_stop: selected }] });
  const pullClient = graphMetaClient(fixture, credential);
  const pullDay = await pullClient.latestCompletedDay!(new Date('2026-01-15T03:00:00Z'));
  expect(await pullClient.fetchDailySpend('usd', pullDay)).toMatchObject({amount_minor: 1234, currency: 'USD'});
});

it('reports an invalid Meta timezone before requesting insights', async () => {
  const fetcher = fake({ ...account, timezone_name: 'invalid' }, { data: [] });
  await expect(graphMetaClient(fixture, credential).testConnection(day)).rejects.toThrow(
    /^meta graph account: invalid_timezone$/,
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('rejects redirects without forwarding the authorization header', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    new Response(null, { status: 302, headers: { location: 'https://other.invalid' } }),
  );
  await expect(graphMetaClient(fixture, credential).testConnection(day)).rejects.toThrow(
    /^meta graph account: redirect http=302$/,
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});
