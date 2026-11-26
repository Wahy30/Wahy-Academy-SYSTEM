// Phase G1 fictional data only. Unconfirmed, owner to confirm; reviewed by ChatGPT only.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { ulid } from '../src/shared/ulid';
import { createAdSpendAccount,configureAdSpendAccount,readAdSpendAccount,ingestAdSpend,enterManualAdSpend } from '../src/modules/billing/ad-spend';
import { resetFamilies } from './support/families-harness';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),day='2026-01-14',early='2026-01-15T09:00:00.000Z',later='2026-01-15T10:00:00.000Z',latest='2026-01-15T11:00:00.000Z';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?'user:'+p.userId:'service:'+p.tokenId,now:()=>clock})};}
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const tables=['ad_spend_entries','ad_spend_observations','ad_spend_account_history','ad_spend_accounts'];
const snapshot=()=>Promise.all([...tables,'audit_log','journal_entries','journal_lines'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
async function cleanup(){
  const db=env.DB,names=tables.map(t=>'billing_'+t+'_no_delete'),defs=await Promise.all(names.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing spend cleanup guard');
  await db.batch([...names.map(n=>db.prepare('DROP TRIGGER '+n)),...tables.map(t=>db.prepare('DELETE FROM '+t)),...defs.map(d=>db.prepare(d!.sql))]);
}
beforeEach(async()=>{await cleanup();await resetFamilies();});afterEach(cleanup);
const accountInput=(sync_start_date:string|null='2026-01-10',currency='USD')=>({platform:'meta',platform_account_id:'fake_'+ulid(),currency,sync_start_date,active:true});
const account=async(sync:string|null='2026-01-10',currency='USD')=>(await createAdSpendAccount(ctx(),accountInput(sync,currency))).account_id;
const api=(account_id:string,amount:number,observed_at=early,campaign_key='fake_campaign',d=day,currency='USD')=>({account_id,day:d,campaign_key,currency,amount,observed_at,idempotency_key:crypto.randomUUID()});
const manual=(account_id:string,amount:number,kind='base',reason_code:string|null=null,d=day,campaign_key='fake_campaign',currency='USD')=>({account_id,day:d,campaign_key,currency,amount,kind,reason_code,idempotency_key:crypto.randomUUID()});
const pull=(v:ReturnType<typeof api>)=>ingestAdSpend(ctx(),[v]);
describe('Phase G1 normalized spend',()=>{
  it('accepts API base, exact replay, up and down restatements without including manual adjustments in API delta',async()=>{
    const a=await account(),v=api(a,1000),first=await pull(v),before=await snapshot();
    expect(first[0]).toMatchObject({status:'recorded'});expect((await pull(v))[0]).toMatchObject({status:'replayed',entry_id:first[0]!.entry_id});expect(await snapshot()).toEqual(before);
    await enterManualAdSpend(ctx(),manual(a,80,'adjustment','correction'));await pull(api(a,1200,later));await pull(api(a,900,latest));
    const entries=(await rows('ad_spend_entries')).filter(e=>e.account_id===a);
    expect(entries).toHaveLength(4);expect(entries).toEqual(expect.arrayContaining([expect.objectContaining({kind:'base',source:'api',amount:1000}),expect.objectContaining({kind:'adjustment',source:'api',amount:200,reason_code:'platform_restatement'}),expect.objectContaining({kind:'adjustment',source:'api',amount:-300}),expect.objectContaining({kind:'adjustment',source:'manual',amount:80})]));
    expect(entries.reduce((s,e)=>s+Number(e.amount),0)).toBe(980);expect(entries.filter(e=>e.source==='api').reduce((s,e)=>s+Number(e.amount),0)).toBe(900);
    await rejected(()=>pull({...v,amount:1001}));await rejected(()=>pull({...v,observed_at:later}));
  });
  it('advances the watermark on newer unchanged observations and ignores stale/equal pulls without new spend',async()=>{
    const a=await account(),v=api(a,100);await pull(v);const repeat=api(a,100,latest);
    expect((await pull(repeat))[0]).toMatchObject({status:'unchanged',entry_id:null});expect(await rows('ad_spend_entries')).toHaveLength(1);expect(await rows('ad_spend_observations')).toHaveLength(2);
    const stable=await snapshot();expect((await pull(api(a,999,later)))[0]).toMatchObject({status:'stale',entry_id:null});expect((await pull(api(a,100,latest)))[0]).toMatchObject({status:'unchanged',entry_id:null});
    expect(await snapshot()).toEqual(stable);await rejected(()=>pull(api(a,101,latest)));await rejected(()=>pull({...repeat,amount:101}));
  });
  it('enforces one-way cutover, manual bases before link, and explicit adjustments on API days',async()=>{
    const a=await account(null),v=manual(a,400,'base',null,'2026-01-09');const r=await enterManualAdSpend(ctx(),v),before=await snapshot();
    expect(await enterManualAdSpend(ctx(),v)).toEqual(r);expect(await snapshot()).toEqual(before);
    await rejected(()=>pull(api(a,100)));await rejected(()=>configureAdSpendAccount(ctx(),{account_id:a,expected_version:1,sync_start_date:'2026-01-09',active:true}));
    await configureAdSpendAccount(ctx(owner),{account_id:a,expected_version:1,sync_start_date:'2026-01-10',active:true});
    expect(await readAdSpendAccount(ctx(),a)).toMatchObject({version:2,sync_start_date:'2026-01-10'});
    await rejected(()=>configureAdSpendAccount(ctx(),{account_id:a,expected_version:2,sync_start_date:null,active:true}));
    await rejected(()=>pull(api(a,100,early,'fake_campaign','2026-01-09')));await rejected(()=>enterManualAdSpend(ctx(),manual(a,100)));
    await rejected(()=>enterManualAdSpend(ctx(),manual(a,100,'adjustment','correction')));await pull(api(a,100));
    await rejected(()=>enterManualAdSpend(ctx(),manual(a,100)));await rejected(()=>enterManualAdSpend(ctx(),manual(a,10,'adjustment')),'validation');
    const adj=manual(a,-20,'adjustment','correction');await enterManualAdSpend(ctx(),adj);await rejected(()=>enterManualAdSpend(ctx(),{...adj,amount:-21}));await rejected(()=>enterManualAdSpend(ctx(owner),adj));
    expect((await rows('ad_spend_entries')).map(e=>e.amount).sort((x,y)=>Number(x)-Number(y))).toEqual([-20,100,400]);
  });
  it('does not mix account totals with campaigns, even within a multi-row batch; zero is an explicit base',async()=>{
    const a=await account(),b=await account(null,'EGP');
    await rejected(()=>ingestAdSpend(ctx(),[api(a,0,early,'account'),api(a,10,early,'campaign_1')]));
    const zero=await pull(api(a,0,early,'account'));expect(zero[0]).toMatchObject({status:'recorded'});
    await rejected(()=>pull(api(a,10,later,'campaign_1')));await rejected(()=>enterManualAdSpend(ctx(),manual(a,1,'adjustment','correction',day,'campaign_1')));
    await enterManualAdSpend(ctx(),manual(b,0,'base',null,day,'account','EGP'));
    expect(await rows('ad_spend_entries')).toEqual(expect.arrayContaining([expect.objectContaining({account_id:a,amount:0,source:'api',kind:'base'}),expect.objectContaining({account_id:b,amount:0,source:'manual',currency:'EGP'})]));
    expect((await rows('ad_spend_entries')).filter(e=>e.day==='2026-01-13')).toHaveLength(0);
  });
  it('requires an active correct-currency account and human accounting role, with immutable history',async()=>{
    const a=await account();await rejected(()=>createAdSpendAccount(ctx(sales),accountInput()),'forbidden');await rejected(()=>ingestAdSpend(ctx(sales),[api(a,1)]),'forbidden');await rejected(()=>enterManualAdSpend(ctx(sales),manual(a,1)),'forbidden');
    await rejected(()=>pull(api(a,100,early,'fake_campaign',day,'EGP')));
    for(const n of [-1,1.5,Number.MAX_SAFE_INTEGER+1])await rejected(()=>pull(api(a,n)),'validation');
    const r=await pull(api(a,100));await configureAdSpendAccount(ctx(),{account_id:a,expected_version:1,sync_start_date:'2026-01-10',active:false});
    await rejected(()=>pull(api(a,120,later)));await rejected(()=>configureAdSpendAccount(ctx(),{account_id:a,expected_version:1,sync_start_date:'2026-01-10',active:true}));
    await expect(run('UPDATE ad_spend_entries SET amount=101 WHERE id=?1',r[0]!.entry_id)).rejects.toThrow(/billing_ad_spend_immutable/);
    await expect(run('DELETE FROM ad_spend_account_history WHERE account_id=?1',a)).rejects.toThrow(/billing_ad_spend_immutable/);
    expect((await rows('ad_spend_account_history')).filter(h=>h.account_id===a)).toHaveLength(2);
  });
  it('accepts distinct campaigns in one atomic pull and keeps both keys separate',async()=>{
    const a=await account(),first=api(a,100,early,'campaign_1'),second=api(a,200,early,'campaign_2');
    const result=await ingestAdSpend(ctx(),[first,second]);expect(result.map(x=>x.status)).toEqual(['recorded','recorded']);
    const before=await snapshot();await rejected(()=>ingestAdSpend(ctx(),[api(a,150,later,'campaign_1'),{...second,amount:201}]));
    expect(await snapshot()).toEqual(before);
    expect((await rows('ad_spend_entries')).filter(e=>e.account_id===a)).toEqual(expect.arrayContaining([expect.objectContaining({campaign_key:'campaign_1',amount:100}),expect.objectContaining({campaign_key:'campaign_2',amount:200})]));
  });
  it('concurrent observations cannot both compute a delta from the same snapshot',async()=>{
    const a=await account();await pull(api(a,100));const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await pull(api(a,120,later));stable=await snapshot();return real.batch(stmts);};
    const v=api(a,90,latest);await expect(ingestAdSpend(ctx(admin,proxy),[v])).rejects.toMatchObject({code:'conflict'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);await pull(v);
    expect((await rows('ad_spend_entries')).filter(e=>e.account_id===a).reduce((s,e)=>s+Number(e.amount),0)).toBe(90);
  });
});
