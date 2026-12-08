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
import { backfillAdSpend,postDeferredAdSpend,readAdSpendDay,AD_SPEND_CATEGORY_KEY } from '../src/modules/billing/ad-spend-ledger';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { reconcileLedger,postMissingJournal } from '../src/modules/billing/ledger-reconciliation';
import { resetFamilies } from './support/families-harness';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),day='2026-01-14',early='2026-01-15T09:00:00.000Z',later='2026-01-15T10:00:00.000Z',latest='2026-01-15T11:00:00.000Z';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const tables=['ad_spend_postings','ad_spend_entries','ad_spend_observations','ad_spend_account_history','ad_spend_accounts'];
const snapshot=()=>Promise.all([...tables,'audit_log','journal_entries','journal_lines','period_lock_actions'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
async function cleanup(){
  const db=env.DB,names=[...tables.map(t=>'billing_'+t+'_no_delete'),'ledger_journal_lines_no_delete','ledger_journal_entries_no_delete','ledger_period_actions_no_delete','ledger_period_locks_no_delete'],defs=await Promise.all(names.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing spend cleanup guard');
  await db.batch([...names.map(n=>db.prepare('DROP TRIGGER '+n)),...tables.map(t=>db.prepare('DELETE FROM '+t)),db.prepare("DELETE FROM journal_lines WHERE entry_id IN (SELECT id FROM journal_entries WHERE source_type='ad_spend')"),db.prepare("DELETE FROM journal_entries WHERE source_type='ad_spend'"),db.prepare('DELETE FROM period_lock_actions'),db.prepare('DELETE FROM period_locks'),...defs.map(d=>db.prepare(d!.sql)),db.prepare("UPDATE financial_source_types SET active=0,updated_at='2026-01-01T00:00:00.000Z' WHERE code='ad_spend'"),db.prepare('DELETE FROM settings WHERE key=?1').bind(AD_SPEND_CATEGORY_KEY)]);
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

const feb=new Date('2026-02-15T12:00:00.000Z');
async function enableSpend(){
  const r=await env.DB.prepare("SELECT updated_at FROM financial_source_types WHERE code='ad_spend'").first<{updated_at:string}>();
  await setFinancialSourceActive(ctx(owner),{source_type:'ad_spend',active:true,expected_updated_at:r!.updated_at});
}
const readDay=(id:string,d=day,campaign_key:string|null=null)=>readAdSpendDay(ctx(),{account_id:id,day:d,campaign_key});
const reconcile=async()=>{await recomputeAll(env.DB);return (await reconcileLedger(ctx(owner),{limit:100,after:null})).issues;};
const close=(period:string,clock=now)=>changePeriodLock(ctx(owner,env.DB,clock),{period,action:'close',expected_version:0,expected_locked:false});
async function entry(id:string,n:number,observed=early){return (await pull(api(id,n,observed)))[0]!.entry_id!;}
describe('Phase G2 accounting adapter',()=>{
  it('disabled source retains spend as missing posting; explicit zero is reconciled without a journal and missing day is not zero',async()=>{
    const a=await account(),b=await account(),id=await entry(a,1000),zero=await entry(b,0);
    expect(await readDay(a)).toMatchObject({platform_total:1000,manual_total:0,spend_total:1000,ledger_total:0,pending_entries:1,missing_api_day:false,unposted_difference:1000});
    expect(await readDay(b)).toMatchObject({platform_total:0,spend_total:0,ledger_total:0,pending_entries:0,missing_api_day:false});
    expect(await readDay(b,'2026-01-13')).toMatchObject({platform_total:null,missing_api_day:true,spend_total:0});
    // عقد ٧ ديسمبر ٢٠٢٦: صف البند بقى شايل document_ref + document_day + journal_posting_date للعرض،
    // فالمقارنة على حقول الهوية (objectContaining) مش على الصف كامل.
    expect(await reconcile()).toContainEqual(expect.objectContaining({source_type:'ad_spend',source_id:id,issue:'missing'}));
    expect(await reconcile()).not.toContainEqual(expect.objectContaining({source_type:'ad_spend',source_id:zero,issue:'missing'}));
    await rejected(()=>backfillAdSpend(ctx(),id));await rejected(()=>close('2026-01'));
    expect(await backfillAdSpend(ctx(),zero)).toEqual({journal_id:null,inserted:false});
    await enableSpend();const r=await backfillAdSpend(ctx(),id);expect(r.inserted).toBe(true);
    const stable=await snapshot();expect(await backfillAdSpend(ctx(owner),id)).toEqual({journal_id:r.journal_id,inserted:false});expect(await snapshot()).toEqual(stable);
    expect(await readDay(a)).toMatchObject({ledger_total:1000,unposted_difference:0,pending_entries:0});
    expect(await reconcile()).toEqual([]);expect(await close('2026-01')).toMatchObject({locked:true});
  });
  it('QA-I28 ad spend: owner posts the missing journal of spend recorded while the source was off; audited with reason, replay-safe',async()=>{
    const a=await account(),id=await entry(a,1000);
    const input={source_type:'ad_spend',source_id:id,reason:'الإعلان اتسجل والمصدر مقفول'};
    await expect(postMissingJournal(ctx(owner),input)).rejects.toMatchObject({code:'conflict'});// source still off
    await enableSpend();
    expect(await reconcile()).toContainEqual(expect.objectContaining({source_type:'ad_spend',source_id:id,issue:'missing'}));
    await expect(postMissingJournal(ctx(sales),input)).rejects.toMatchObject({code:'forbidden'});
    await expect(postMissingJournal(ctx(owner),{...input,reason:''})).rejects.toMatchObject({code:'validation'});
    // Phase G: الصرف الإعلاني بقى سياسة لوحده (src/contracts/ad-spend-access.ts) — الترحيل للمالك بس،
    // فالأدمن اللي كان بيترحّل قبل كده بقى مرفوض بـ forbidden/not_permitted. العقد اتغيّر مش التست اتضعّف.
    await expect(postMissingJournal(ctx(admin),input)).rejects.toMatchObject({code:'forbidden'});
    const r=await postMissingJournal(ctx(owner),input);expect(r).toMatchObject({inserted:true,journal_id:expect.any(String)});
    expect((await reconcile()).filter(i=>i.source_id===id)).toEqual([]);
    const audit=(await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity='ad_spend_postings' AND entity_id=?1").bind(id).all<{after_json:string}>()).results;
    expect(audit).toHaveLength(1);expect(audit[0]!.after_json).toContain('الإعلان اتسجل');expect(audit[0]!.after_json).toContain('backfill_reason');
    const stable=await snapshot();await postMissingJournal(ctx(owner),input);expect(await snapshot()).toEqual(stable);
    expect(await readDay(a)).toMatchObject({ledger_total:1000,unposted_difference:0,pending_entries:0});
  });
  it('positive and negative restatements post exact signed expense and payable movements; manual source is separately visible',async()=>{
    const a=await account();await enableSpend();
    const base=await entry(a,1000),up=await entry(a,1200,later),down=await entry(a,900,latest),m=await enterManualAdSpend(ctx(),manual(a,80,'adjustment','correction'));
    for(const id of [base,up,down,m.entry_id])await backfillAdSpend(ctx(),id);
    const r=await readDay(a),group=r.campaigns[0]!;
    expect(r).toMatchObject({platform_total:900,api_entry_total:900,manual_total:80,manual_on_api_day:true,spend_total:980,ledger_total:980,unposted_difference:0,platform_entry_difference:0,pending_entries:0});
    expect(group.entries).toHaveLength(4);expect(group.latest_observation).toMatchObject({amount:900,observed_at:latest});
    const p=(await rows('ad_spend_postings')).find(x=>x.id===down)!,lines=(await rows('journal_lines')).filter(x=>x.entry_id===p.journal_id);
    expect(lines).toHaveLength(2);expect(lines).toEqual(expect.arrayContaining([expect.objectContaining({account_id:'la_ads',category_version_id:'fv_ads_1',debit:0,credit:300}),expect.objectContaining({account_id:'la_expense_payable',category_version_id:null,debit:300,credit:0})]));
    expect(group.entries).toContainEqual(expect.objectContaining({id:m.entry_id,source:'manual',reason_code:'correction',amount:80,ledger_amount:80}));
    expect(await reconcile()).toEqual([]);
  });
  it('closed-period restatement remains pending until explicit next-open-period deferral; no rewrite or reopening',async()=>{
    const a=await account();await enableSpend();const id=await entry(a,1000);await backfillAdSpend(ctx(),id);await close('2026-01');
    const v=api(a,800,'2026-02-15T09:00:00.000Z'),result=await ingestAdSpend(ctx(admin,env.DB,feb),[v]),adjustment=result[0]!.entry_id!;
    await rejected(()=>backfillAdSpend(ctx(admin,env.DB,feb),adjustment));await rejected(()=>close('2026-02',feb));
    expect(await reconcile()).toContainEqual(expect.objectContaining({source_type:'ad_spend',source_id:adjustment,issue:'missing'}));
    expect(await readDay(a)).toMatchObject({platform_total:800,ledger_total:1000,unposted_difference:-200,pending_entries:1});
    await rejected(()=>postDeferredAdSpend(ctx(sales,env.DB,feb),{entry_id:adjustment,reason_code:'late_restatement'}),'forbidden');
    const input={entry_id:adjustment,reason_code:'late_restatement'},posted=await postDeferredAdSpend(ctx(admin,env.DB,feb),input);
    const r=(await rows('ad_spend_postings')).find(x=>x.id===adjustment);
    expect(r).toMatchObject({journal_id:posted.journal_id,posting_date:'2026-02-01',reason_code:'late_restatement'});
    expect((await rows('ad_spend_entries')).find(e=>e.id===adjustment)).toMatchObject({day,amount:-200,source:'api',kind:'adjustment'});
    const stable=await snapshot();expect(await postDeferredAdSpend(ctx(admin,env.DB,feb),input)).toEqual({journal_id:posted.journal_id,inserted:false});expect(await snapshot()).toEqual(stable);
    await rejected(()=>postDeferredAdSpend(ctx(admin,env.DB,feb),{...input,reason_code:'other'}));
    expect((await rows('period_lock_actions')).filter(x=>x.period==='2026-01')).toMatchObject([{action:'close',version:1}]);
    expect(await readDay(a)).toMatchObject({platform_total:800,ledger_total:800,pending_entries:0});expect(await reconcile()).toEqual([]);expect(await close('2026-02',feb)).toMatchObject({locked:true});
  });
  it('uses the configured expense category, fails closed on invalid settings, and posting receipt is immutable',async()=>{
    const a=await account(null,'EGP'),v=await enterManualAdSpend(ctx(),manual(a,500,'base',null,day,'account','EGP'));await enableSpend();
    await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),AD_SPEND_CATEGORY_KEY,JSON.stringify('not_a_category'),at);
    await rejected(()=>backfillAdSpend(ctx(),v.entry_id));
    await run('UPDATE settings SET value_json=?2 WHERE key=?1',AD_SPEND_CATEGORY_KEY,JSON.stringify('marketing'));
    const r=await backfillAdSpend(ctx(),v.entry_id);
    expect((await rows('journal_lines')).filter(x=>x.entry_id===r.journal_id)).toEqual(expect.arrayContaining([expect.objectContaining({account_id:'la_marketing',category_version_id:'fv_marketing_1',currency:'EGP',debit:500,credit:0})]));
    expect(await readDay(a)).toMatchObject({currency:'EGP',platform_total:null,manual_total:500,ledger_total:500,missing_api_day:false});
    await expect(run('UPDATE ad_spend_postings SET reason_code=?2 WHERE id=?1',v.entry_id,'other')).rejects.toThrow(/billing_ad_spend_immutable/);
    expect(await reconcile()).toEqual([]);
  });
  it('late posting failure is atomic; competing exact posting replays without duplicating the journal',async()=>{
    const a=await account(),id=await entry(a,100);await enableSpend();
    const before=await snapshot();await run("CREATE TRIGGER test_ad_receipt_fail BEFORE INSERT ON ad_spend_postings BEGIN SELECT RAISE(ABORT,'test ad receipt rollback'); END");
    try{await expect(backfillAdSpend(ctx(),id)).rejects.toThrow(/test ad receipt rollback/);expect(await snapshot()).toEqual(before);}finally{await run('DROP TRIGGER test_ad_receipt_fail');}
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let winner:Awaited<ReturnType<typeof backfillAdSpend>>|undefined,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{winner=await backfillAdSpend(ctx(),id);settled=await snapshot();return real.batch(stmts);};
    const replay=await backfillAdSpend(ctx(admin,proxy),id);expect(winner).toBeDefined();expect(replay).toEqual({journal_id:winner!.journal_id,inserted:false});expect(await snapshot()).toEqual(settled);
    expect(await reconcile()).toEqual([]);
  });
});

async function rejectedMessage(f:()=>Promise<unknown>,message:string,code='conflict'){
  const before=await snapshot();await expect(f()).rejects.toMatchObject({code,message});expect(await snapshot()).toEqual(before);
}
const mar=new Date('2026-03-15T12:00:00.000Z'),apr=new Date('2026-04-15T12:00:00.000Z');
const defer=(id:string,clock:Date,reason_code='late_restatement',db=env.DB)=>postDeferredAdSpend(ctx(admin,db,clock),{entry_id:id,reason_code});
const reopen=(period:string,clock:Date)=>changePeriodLock(ctx(owner,env.DB,clock),{period,action:'reopen',expected_version:1,expected_locked:true});
describe('Phase G mutation coverage — independent fictional fixtures',()=>{
  it('rejects invalid references, negative zero, noncanonical or future instants and future spend days',async()=>{
    const a=await account(),v=api(a,100);
    for(const platform_account_id of ['', 'fake account','x'.repeat(129),123])await rejectedMessage(()=>createAdSpendAccount(ctx(),{...accountInput(),platform_account_id}),'invalid opaque advertising reference','validation');
    for(const campaign_key of ['', 'fake/campaign','x'.repeat(129),123])await rejectedMessage(()=>ingestAdSpend(ctx(),[{...v,campaign_key}]),'invalid opaque advertising reference','validation');
    await rejectedMessage(()=>pull({...v,amount:-0}),'invalid spend minor units','validation');
    for(const observed_at of ['not-a-date','2026-01-15T09:00:00Z','2026-01-15T09:00:00.000+00:00','2026-01-15T12:00:00.001Z'])await rejectedMessage(()=>pull({...v,observed_at}),'invalid spend observation instant','validation');
    await rejectedMessage(()=>pull({...v,day:'2026-01-16'}),'spend day is in the future','validation');
    const m=await account(null);await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(m,-0)),'invalid spend minor units','validation');
    await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(m,1,'base',null,'2026-01-16')),'spend day is in the future','validation');
  });
  it('configuration no-op is read-only; stale version, cutover overlap, fixed cutover, inactive account and wrong currency are distinct',async()=>{
    const a=await account(null),config={account_id:a,expected_version:1,sync_start_date:null,active:true},stable=await snapshot();
    expect(await configureAdSpendAccount(ctx(),config)).toEqual({account_id:a,version:1});expect(await snapshot()).toEqual(stable);
    await rejectedMessage(()=>pull(api(a,100)),'ad day is manual only');
    await enterManualAdSpend(ctx(),manual(a,100,'base',null,'2026-01-09'));
    await rejectedMessage(()=>configureAdSpendAccount(ctx(),{...config,sync_start_date:'2026-01-09'}),'cutover overlaps manual base');
    const linked={...config,sync_start_date:'2026-01-10'};await configureAdSpendAccount(ctx(),linked);
    await rejectedMessage(()=>configureAdSpendAccount(ctx(),linked),'ad account version changed');
    await rejectedMessage(()=>configureAdSpendAccount(ctx(),{...linked,expected_version:2,sync_start_date:'2026-01-11'}),'ad account cutover is fixed');
    await rejectedMessage(()=>pull(api(a,100,early,'fake_campaign',day,'EGP')),'ad spend account unavailable');
    await configureAdSpendAccount(ctx(),{...linked,expected_version:2,active:false});
    await rejectedMessage(()=>pull(api(a,100)),'ad spend account unavailable');
    await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(a,1,'base',null,'2026-01-08')),'ad spend account unavailable');
  });
  it('validates batch limits, duplicate logical keys and duplicate idempotency keys before writing',async()=>{
    const a=await account(),v=api(a,100);
    for(const input of [null,[],Array.from({length:5},(_,i)=>api(a,100,early,'campaign_'+i))])await rejectedMessage(()=>ingestAdSpend(ctx(),input),'expected 1–4 spend observations','validation');
    await rejectedMessage(()=>ingestAdSpend(ctx(),[v,api(a,101,later)]),'duplicate spend observation in batch','validation');
    await rejectedMessage(()=>ingestAdSpend(ctx(),[v,{...api(a,200,early,'campaign_2'),idempotency_key:v.idempotency_key}]),'duplicate spend observation in batch','validation');
    await rejectedMessage(()=>ingestAdSpend(ctx(),[v,api(a,100,early,'account')]),'account and campaign totals cannot mix');
    const result=await ingestAdSpend(ctx(),Array.from({length:4},(_,i)=>api(a,100,early,'campaign_'+i)));
    expect(result).toHaveLength(4);expect(result.every(r=>r.status==='recorded')).toBe(true);
    await rejectedMessage(()=>pull(api(a,100,later,'account')),'account and campaign totals cannot mix');
  });
  it('manual adjustments require explicit kind, nonzero amount and reason; base, level and replay checks remain independent',async()=>{
    const a=await account(null),v=manual(a,100);
    await rejectedMessage(()=>enterManualAdSpend(ctx(),{...v,kind:'unknown'}),'explicit spend entry kind required','validation');
    await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(a,10,'adjustment')),'nonzero adjustment and reason required','validation');
    await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(a,0,'adjustment','correction')),'nonzero adjustment and reason required','validation');
    await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(a,10,'adjustment','correction')),'adjustment requires existing base');
    await enterManualAdSpend(ctx(),v);
    await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(a,100)),'manual base already recorded for this day: use an adjustment');
    await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(a,100,'base',null,day,'account')),'account and campaign totals cannot mix');
    const adj=manual(a,20,'adjustment','correction'),r=await enterManualAdSpend(ctx(),adj);
    await rejectedMessage(()=>enterManualAdSpend(ctx(),{...adj,reason_code:'other'}),'manual spend replay differs');
    await rejectedMessage(()=>enterManualAdSpend(ctx(owner),adj),'manual spend replay differs');
    const stable=await snapshot();expect(await enterManualAdSpend(ctx(),adj)).toEqual(r);expect(await snapshot()).toEqual(stable);
    const b=await account(),linked=api(b,100);await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(b,100)),'manual base not permitted');
    await rejectedMessage(()=>enterManualAdSpend(ctx(),manual(b,10,'adjustment','correction')),'adjustment requires existing base');
    const observed=await pull(linked),adjustment=await enterManualAdSpend(ctx(),{...manual(b,10,'adjustment','correction'),idempotency_key:linked.idempotency_key});
    expect(adjustment.entry_id).not.toBe(observed[0]!.entry_id);
    expect((await rows('ad_spend_entries')).filter(e=>e.account_id===b)).toEqual(expect.arrayContaining([expect.objectContaining({source:'api',amount:100}),expect.objectContaining({source:'manual',amount:10})]));
  });
  it('account version race and competing manual bases reject atomically without changing the winning snapshot',async()=>{
    const a=await account(),b=await account(null),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await configureAdSpendAccount(ctx(),{account_id:a,expected_version:1,sync_start_date:'2026-01-10',active:false});stable=await snapshot();return real.batch(stmts);};
    await expect(ingestAdSpend(ctx(admin,proxy),[api(a,100)])).rejects.toMatchObject({code:'conflict'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);
    proxy.batch=async stmts=>{await enterManualAdSpend(ctx(),manual(b,80));stable=await snapshot();return real.batch(stmts);};
    await expect(enterManualAdSpend(ctx(admin,proxy),manual(b,100))).rejects.toMatchObject({code:'conflict'});
    expect(await snapshot()).toEqual(stable);expect((await rows('ad_spend_entries')).filter(e=>e.account_id===b)).toMatchObject([{amount:80,kind:'base'}]);
  });
  it('zero is read-only even with source enabled; disabled source and open-period deferral reject specifically',async()=>{
    const a=await account(),z=await entry(a,0),id=await entry(await account(),100);
    await rejectedMessage(()=>backfillAdSpend(ctx(),id),'ad_spend ledger source disabled');
    await rejectedMessage(()=>defer(z,now),'zero spend needs no deferral');
    // Phase G: التأجيل في شهر مفتوح بقى بيرجع سبب صريح invalid_state (المستند بيترحّل عادي)، مش رسالة إنجليزية داخلية.
    await enableSpend();await expect(defer(id,feb)).rejects.toMatchObject({code:'conflict',reasonCode:'invalid_state'});
    const stable=await snapshot();expect(await backfillAdSpend(ctx(),z)).toEqual({journal_id:null,inserted:false});expect(await snapshot()).toEqual(stable);
    await backfillAdSpend(ctx(),id);expect(await reconcile()).toEqual([]);
  });
  it('deferral skips closed months, waits for an eligible month and rejects concurrent earlier reopen',async()=>{
    const a=await account(),b=await account();await enableSpend();
    await close('2026-01');await close('2026-02',feb);await close('2026-03',mar);
    const id=(await ingestAdSpend(ctx(admin,env.DB,mar),[api(a,100)]))[0]!.entry_id!,other=(await ingestAdSpend(ctx(admin,env.DB,mar),[api(b,200)]))[0]!.entry_id!;
    // Phase G: الفترة المقفولة بقت بترجع سبب عربي للمستخدم (الشهر مقفول + إن التأجيل هو الطريق) مع reason=period_locked،
    // بدل الرسالة الإنجليزية الداخلية اللي كانت بتضيع في الشاشة. العقد الجديد: كود السبب هو اللي بيتحفظ.
    await expect(backfillAdSpend(ctx(admin,env.DB,mar),id)).rejects.toMatchObject({code:'conflict',reasonCode:'period_locked'});
    await rejectedMessage(()=>defer(id,mar),'no eligible next open period within review limit');
    await defer(id,apr);expect((await rows('ad_spend_postings')).find(p=>p.id===id)).toMatchObject({posting_date:'2026-04-01',reason_code:'late_restatement'});
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await reopen('2026-03',apr);stable=await snapshot();return real.batch(stmts);};
    await expect(defer(other,apr,'late_restatement',proxy)).rejects.toMatchObject({code:'conflict'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);
    // 29 Nov 2026 closed-month rule: the entry posts after the LAST closed month, so the race that matters is reopening that month (March).
    await defer(other,apr);expect((await rows('ad_spend_postings')).find(p=>p.id===other)).toMatchObject({posting_date:'2026-03-01'});
    expect(await reconcile()).toEqual([]);
  });
  it('a concurrent deferral with different reason or different posting date is not an exact replay',async()=>{
    const a=await account(),b=await account();await enableSpend();await close('2026-01');await close('2026-02',feb);
    const id=(await ingestAdSpend(ctx(admin,env.DB,mar),[api(a,100)]))[0]!.entry_id!,other=(await ingestAdSpend(ctx(admin,env.DB,mar),[api(b,200)]))[0]!.entry_id!;
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await defer(id,mar,'late_ad_spend');stable=await snapshot();return real.batch(stmts);};
    await expect(defer(id,mar,'late_restatement',proxy)).rejects.toMatchObject({code:'conflict',message:'ad spend posting changed'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);
    await rejectedMessage(()=>defer(id,mar),'deferred spend replay differs');
    proxy.batch=async stmts=>{await reopen('2026-02',mar);await defer(other,mar);stable=await snapshot();return real.batch(stmts);};
    await expect(defer(other,mar,'late_restatement',proxy)).rejects.toMatchObject({code:'conflict',message:'ad spend posting changed'});
    expect(await snapshot()).toEqual(stable);
    expect((await rows('ad_spend_postings')).find(p=>p.id===other)).toMatchObject({posting_date:'2026-02-01',reason_code:'late_restatement'});
    expect(await reconcile()).toEqual([]);
  });
  it('malformed category setting fails closed and a mismatched historical receipt cannot replay',async()=>{
    const a=await account(),id=await entry(a,100);await enableSpend();
    await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),AD_SPEND_CATEGORY_KEY,JSON.stringify('ads'),at);
    for(const key of [123,'Ads!','', 'a'.repeat(65),null]){
      await run('UPDATE settings SET value_json=?2 WHERE key=?1',AD_SPEND_CATEGORY_KEY,JSON.stringify(key));
      await rejectedMessage(()=>backfillAdSpend(ctx(),id),'invalid advertising category setting');
    }
    await run('UPDATE settings SET value_json=?2 WHERE key=?1',AD_SPEND_CATEGORY_KEY,JSON.stringify('ads'));
    await backfillAdSpend(ctx(),id);
    const name='billing_ad_spend_postings_no_update',db=env.DB,guard=await db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{sql:string}>();
    // Deliberately inconsistent historical receipt, with the immutability trigger restored atomically.
    await db.batch([db.prepare('DROP TRIGGER '+name),db.prepare('UPDATE ad_spend_postings SET posting_date=?2 WHERE id=?1').bind(id,'2026-01-13'),db.prepare(guard!.sql)]);
    expect(await reconcile()).toContainEqual(expect.objectContaining({source_type:'ad_spend',source_id:id,issue:'amount_mismatch'}));
    await rejectedMessage(()=>backfillAdSpend(ctx(),id),'advertising posting does not reconcile');
  });
  it('day reads reject missing accounts and invalid campaign references',async()=>{
    const a=await account();await rejectedMessage(()=>readDay(ulid()),'ad account unavailable');
    for(const campaign_key of ['', 'fake campaign', 'x'.repeat(129),123])await rejectedMessage(()=>readAdSpendDay(ctx(),{account_id:a,day,campaign_key}),'invalid campaign reference');
  });
  it('limits drill-down to 500 financial entries and permits a narrower campaign read',async()=>{
    const a=await account(null),db=env.DB;
    for(let start=0;start<501;start+=50){
      const stmts:D1PreparedStatement[]=[];
      for(let i=start;i<Math.min(start+50,501);i++)stmts.push(db.prepare("INSERT INTO ad_spend_entries(id,account_id,account_version,day,campaign_key,currency,amount,kind,source,reason_code,observation_id,observed_at,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,1,?3,?4,'USD',1,'base','manual',NULL,NULL,?5,?6,?5,'user:u_admin')").bind(ulid(),a,day,'campaign_'+i,at,crypto.randomUUID().replace(/-/g,'').repeat(2)));
      await db.batch(stmts);
    }
    await expect(readDay(a)).rejects.toMatchObject({code:'conflict',message:'spend drill-down requires a narrower selection'});
    expect(await readDay(a,day,'campaign_0')).toMatchObject({manual_total:1,spend_total:1,ledger_total:0,campaigns:[{campaign_key:'campaign_0'}]});
  },15000);
  it('limits latest observations independently of the entry limit for incomplete historical imports',async()=>{
    const a=await account(),db=env.DB;
    // Deliberately incomplete observations, permitted as raw source rows but flagged by reconciliation.
    for(let start=0;start<501;start+=50){
      const stmts:D1PreparedStatement[]=[];
      for(let i=start;i<Math.min(start+50,501);i++)stmts.push(db.prepare("INSERT INTO ad_spend_observations(id,account_id,account_version,day,campaign_key,currency,amount,delta,previous_id,observed_at,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,1,?3,?4,'USD',1,1,NULL,?5,?6,?5,'user:u_admin')").bind(ulid(),a,day,'campaign_'+i,at,crypto.randomUUID().replace(/-/g,'').repeat(2)));
      await db.batch(stmts);
    }
    expect((await rows('ad_spend_entries')).filter(e=>e.account_id===a)).toHaveLength(0);
    await expect(readDay(a)).rejects.toMatchObject({code:'conflict',message:'spend drill-down requires a narrower selection'});
    expect(await readDay(a,day,'campaign_0')).toMatchObject({platform_total:1,api_entry_total:0,platform_entry_difference:1});
  },15000);
});
