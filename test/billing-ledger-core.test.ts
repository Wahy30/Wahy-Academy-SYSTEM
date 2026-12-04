// Phase A pilot; fictional data only. Real D1 migrations, audited Tx and raw SQL bypass tests.
import { env } from 'cloudflare:test';
import { afterEach,beforeAll,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createLedgerAccount,updateLedgerAccount,createFinancialCategory,reviseFinancialCategory,registerFinancialSource,setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { postJournal,reverseJournal,stageJournal,isPeriodLocked } from '../src/modules/billing/ledger-posting';
import { ulid } from '../src/shared/ulid';
import { resetFamilies } from './support/families-harness';

const at='2026-01-15T12:00:00.000Z',now=new Date(at),day='2026-01-15';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'},token:Principal={kind:'service',tokenId:'fake',scopes:['billing.recordPayment']};
function ctx(p:Principal=owner,db=env.DB):Ctx{
  return {db,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};
}
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='staff_pay_categories'?'department_code,pay_type':'id')).all()).results;
const snapshot=()=>Promise.all(['ledger_accounts','financial_categories','financial_category_history','financial_source_types','journal_entries','journal_lines','period_locks','audit_log','events','invoices','payments','refunds'].map(rows));
async function unchanged(fn:()=>Promise<unknown>,code:string){const before=await snapshot();await expect(fn()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
const enable=async(source_type='invoice')=>{
  const row=await env.DB.prepare('SELECT updated_at FROM financial_source_types WHERE code=?1').bind(source_type).first<{updated_at:string}>();
  if(!row)throw Error('missing source fixture');
  await setFinancialSourceActive(ctx(),{source_type,active:true,expected_updated_at:row.updated_at});
};
function body(currency:'USD'|'EGP'='USD',source_id=ulid()){
  return {source_type:'invoice',source_id,posting_kind:'issue',posting_date:day,currency,reversal_of:null,lines:[
    {account_id:'la_receivable',category_version_id:null,currency,debit:1000,credit:0,reverses_line_id:null},
    {account_id:'la_tuition',category_version_id:'fv_tuition_1',currency,debit:0,credit:1000,reverses_line_id:null},
  ]};
}
const lock=async(period:string)=>run('INSERT INTO period_locks(id,period,created_at,created_by) VALUES(?1,?2,?3,?4)',ulid(),period,at,'user:u_owner');
async function rawHeader(over:Record<string,unknown>={}){
  const v={id:ulid(),source_type:'invoice',source_id:ulid(),posting_kind:'issue',posting_date:day,currency:'USD',reversal_of:null,status:'draft',posted_at:null,created_at:at,created_by:'user:u_owner',updated_at:at,...over};
  const keys=Object.keys(v);
  await run('INSERT INTO journal_entries('+keys.join(',')+') VALUES('+keys.map((_,i)=>'?'+(i+1)).join(',')+')',...Object.values(v));return v.id as string;
}
async function rawLine(entry_id:string,over:Record<string,unknown>={}){
  const v={id:ulid(),entry_id,currency:'USD',account_id:'la_receivable',category_version_id:null,debit:1000,credit:0,reverses_line_id:null,created_at:at,created_by:'user:u_owner',...over};
  const keys=Object.keys(v);
  await run('INSERT INTO journal_lines('+keys.join(',')+') VALUES('+keys.map((_,i)=>'?'+(i+1)).join(',')+')',...Object.values(v));return v.id as string;
}
const rawFinalize=(id:string)=>run("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1",id,at);
const rawCredit=(id:string,n=1000)=>rawLine(id,{account_id:'la_tuition',category_version_id:'fv_tuition_1',debit:0,credit:n});
// D1 state persists between tests in this runner. Restore the exact initial catalog and empty
// journals/locks in a single test-only batch; never relax a production migration or the shared harness.
const catalogTables=['ledger_accounts','financial_categories','financial_category_history','financial_source_types','staff_pay_categories'] as const;
const deleteOrder=['staff_pay_categories','journal_lines','journal_entries','period_locks','financial_category_history','financial_categories','ledger_accounts','financial_source_types'] as const;
let initialCatalog: Awaited<ReturnType<typeof rows>>[]=[];
beforeAll(async()=>{initialCatalog=await Promise.all(catalogTables.map(rows));});
beforeEach(resetFamilies);
afterEach(async()=>{
  const db=env.DB,names=[...deleteOrder.filter(t=>t!=='staff_pay_categories').map(t=>'ledger_'+t+'_no_delete'),'ledger_period_actions_no_delete','billing_staff_pay_categories_insert_guard','billing_staff_pay_categories_update_guard','billing_staff_pay_categories_no_delete'];
  const guards=await Promise.all(names.map(name=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{sql:string}>()));
  if(guards.some(g=>!g?.sql)||initialCatalog.length!==catalogTables.length)throw Error('missing ledger fixture baseline or delete guard');
  const restore=catalogTables.flatMap((table,i)=>initialCatalog[i]!.map(row=>{
    const keys=Object.keys(row);
    return db.prepare('INSERT INTO '+table+'('+keys.join(',')+') VALUES('+keys.map((_,j)=>'?'+(j+1)).join(',')+')').bind(...keys.map(k=>row[k]));
  }));
  await db.batch([...names.map(n=>db.prepare('DROP TRIGGER '+n)),...deleteOrder.map(t=>db.prepare('DELETE FROM '+t)),db.prepare('DELETE FROM period_lock_actions'),...restore,...guards.map(g=>db.prepare(g!.sql))]);
});

describe('ledger core service',()=>{
  it('unconfirmed seed is configurable, every source disabled; nothing posts automatically',async()=>{
    expect((await rows('ledger_accounts')).length).toBeGreaterThan(20);
    expect((await rows('financial_source_types')).every(s=>s.active===0)).toBe(true);
    expect(await rows('journal_entries')).toEqual([]);
    await unchanged(()=>postJournal(ctx(),body()),'conflict');
    const before=await snapshot();await expect(registerFinancialSource(ctx(admin),{code:'fake_source'})).rejects.toMatchObject({code:'forbidden'});expect(await snapshot()).toEqual(before);
    await registerFinancialSource(ctx(),{code:'fake_source'});
    expect(await env.DB.prepare("SELECT active FROM financial_source_types WHERE code='fake_source'").first()).toEqual({active:0});
  });
  it('posts balanced USD and EGP separately with audit; same source tuple is idempotent and exact replay is read-only',async()=>{
    await enable();const v=body(),base=await rows('audit_log'),r=await postJournal(ctx(admin),v);
    expect(await rows('journal_entries')).toMatchObject([{id:r.journal_id,status:'posted',currency:'USD',posted_at:at,source_type:v.source_type,source_id:v.source_id,posting_kind:v.posting_kind}]);
    const l=await rows('journal_lines');expect(l).toHaveLength(2);expect(l.reduce((n,x)=>n+Number(x.debit),0)).toBe(1000);expect(l.reduce((n,x)=>n+Number(x.credit),0)).toBe(1000);
    const old=new Set(base.map(x=>x.id)),delta=(await rows('audit_log')).filter(x=>!old.has(x.id));
    expect(delta.map(x=>x.action).sort()).toEqual(['create','create','create','post']);
    const before=await snapshot(),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let batches=0;proxy.batch=async stmts=>{batches++;return real.batch(stmts);};
    expect(await postJournal(ctx(admin,proxy),{...v,lines:[...v.lines].reverse()})).toEqual(r);expect(batches).toBe(0);expect(await snapshot()).toEqual(before);
    await unchanged(()=>postJournal(ctx(),{...v,posting_date:'2026-01-16'}),'conflict');
    await unchanged(()=>postJournal(ctx(),body('EGP',v.source_id)),'conflict');
    await postJournal(ctx(),body('EGP'));expect((await rows('journal_entries')).map(e=>e.currency).sort()).toEqual(['EGP','USD']);
    expect(await rows('events')).toEqual([]);
  });
  it('rejects invalid/unsafe totals, currency mixing, invalid line count and unbalanced journals before writes',async()=>{
    await enable();const v=body(),[a,b]=v.lines;
    const cases=[{...v,currency:'XXX'},{...v,posting_date:'2026-02-30'},{...v,lines:[]},{...v,lines:[a]},
      {...v,lines:[a,{...b,credit:999}]},{...v,lines:[a,{...b,currency:'EGP'}]},
      {...v,lines:[{...a,debit:1000.5},{...b,credit:1000.5}]},{...v,lines:[{...a,debit:0},{...b,credit:0}]},
      {...v,lines:[{...a,credit:1},{...b,credit:999}]},{...v,lines:Array.from({length:21},()=>a)},
      {...v,lines:[{...a,debit:9007199254740991},{...a,debit:1},{...b,credit:9007199254740991},{...b,credit:1}]},
      {...v,lines:[{...a,debit:1000,credit:-0},b]},{...v,extra:true}];
    for(const x of cases)await unchanged(()=>postJournal(ctx(),x),'validation');
  });
  it('requires authenticated billing administration; catalog is owner-only; actor must match',async()=>{
    await enable();const v=body();
    for(const p of [sales,token])await unchanged(()=>postJournal(ctx(p),v),'forbidden');
    const read=ctx(admin);read.auth=authorize(admin,'billing.read')!;await unchanged(()=>postJournal(read,v),'forbidden');
    const bad=ctx(admin);bad.tx=new TxImpl({db:env.DB,module:def,actor:'user:u_owner',now:()=>now});await unchanged(()=>postJournal(bad,v),'forbidden');
    const account={code:'fake_expense',number:'9010',label:'Fake expense',account_type:'expense',active:true};
    await unchanged(()=>createLedgerAccount(ctx(admin),account),'forbidden');await createLedgerAccount(ctx(),account);
    await run("UPDATE users SET active=0 WHERE id='u_owner'");await unchanged(()=>postJournal(ctx(),v),'forbidden');
  });
  it('caller-owned stage leaves writes pending; commits only with caller transaction',async()=>{
    await enable();const c=ctx(),v=body(),before=await snapshot(),r=await stageJournal({db:c.db,tx:c.tx,now},v);
    expect(c.tx.pending).toBe(4);expect(await snapshot()).toEqual(before);
    await c.tx.commit();expect((await rows('journal_entries')).filter(j=>j.source_id===v.source_id)).toMatchObject([{id:r.journal_id,status:'posted'}]);
  });
  it('failed finalization rolls back header, lines and audits; exact retry succeeds',async()=>{
    await enable();const v=body(),before=await snapshot();
    await run("CREATE TRIGGER test_ledger_failure BEFORE UPDATE ON journal_entries WHEN NEW.status='posted' BEGIN SELECT RAISE(ABORT,'test ledger rollback'); END");
    try{await expect(postJournal(ctx(),v)).rejects.toThrow(/test ledger rollback/);expect(await snapshot()).toEqual(before);}
    finally{await run('DROP TRIGGER test_ledger_failure');}
    const r=await postJournal(ctx(),v);expect((await rows('journal_entries')).filter(j=>j.source_id===v.source_id)).toMatchObject([{id:r.journal_id,status:'posted'}]);
  });
  it('same-key concurrent posting returns winner with one journal; different payload conflicts',async()=>{
    await enable();const v=body(),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let winner:{journal_id:string}|undefined,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{winner=await postJournal(ctx(),v);settled=await snapshot();return real.batch(stmts);};
    expect(await postJournal(ctx(admin,proxy),v)).toEqual(winner);expect(winner).toBeDefined();expect(await snapshot()).toEqual(settled);
    expect((await rows('journal_entries')).filter(j=>j.source_id===v.source_id)).toMatchObject([{id:winner!.journal_id,status:'posted'}]);await unchanged(()=>postJournal(ctx(),{...v,posting_date:'2026-01-16'}),'conflict');
  });
});

describe('ledger database invariants, no trusted service bypass',()=>{
  it('cannot raw insert posted journal, finalize empty/unbalanced/mixed-currency or edit identity in finalize',async()=>{
    await enable();const before=await snapshot();
    await expect(rawHeader({status:'posted',posted_at:at})).rejects.toThrow(/ledger_post_conflict/);expect(await snapshot()).toEqual(before);
    const id=await rawHeader();await expect(rawFinalize(id)).rejects.toThrow(/ledger_finalize_conflict/);
    await rawLine(id);await expect(rawLine(id,{currency:'EGP',account_id:'la_tuition',category_version_id:'fv_tuition_1',debit:0,credit:1000})).rejects.toThrow(/ledger_line_conflict/);
    await rawCredit(id,999);await expect(rawFinalize(id)).rejects.toThrow(/ledger_finalize_conflict/);
    const valid=await rawHeader();await rawLine(valid);await rawCredit(valid);
    await expect(run("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2,posting_date='2026-01-16' WHERE id=?1",valid,at)).rejects.toThrow(/ledger_finalize_conflict/);
    await rawFinalize(valid);expect(await env.DB.prepare('SELECT status FROM journal_entries WHERE id=?1').bind(valid).first()).toEqual({status:'posted'});
  });
  it('a later closed month blocks draft finalization, and staging into a locked month is a clean conflict (t21)',async()=>{
    await enable();
    // t21 finding scenario: a balanced January draft exists, then a LATER month closes behind it.
    const id=await rawHeader();await rawLine(id);await rawCredit(id);
    const id2=await rawHeader();await rawLine(id2);await rawCredit(id2); // both drafts exist before any later lock (insert guard 0083 blocks new ones after)
    await lock('2026-02'); // raw legacy lock; its draft check covers 2026-02 only
    await expect(rawFinalize(id)).rejects.toThrow(/ledger_finalize_conflict/);
    // The versioned close already refuses while any draft exists (ledger_period_actions_reconciled), so only raw locks were exposed.
    await expect(rawFinalize(id2)).rejects.toThrow(/ledger_finalize_conflict/);
    // App preflight is inclusive like isPeriodLocked: staging into the locked month itself is a clean conflict, not a D1 trigger error.
    await lock('2026-05');
    const c=ctx();
    await expect(stageJournal({db:c.db,tx:c.tx,now},{...body(),posting_date:'2026-05-10'})).rejects.toMatchObject({code:'conflict'});
  });
  it('rejects raw invalid amounts, mapping mismatch, missing P&L category and aggregate unsafe total',async()=>{
    await enable();const id=await rawHeader();
    for(const over of [{debit:0},{debit:1.5},{credit:1},{debit:-1},{debit:9007199254740992}])await expect(rawLine(id,over)).rejects.toThrow(/CHECK constraint failed/);
    await expect(rawLine(id,{account_id:'la_tuition'})).rejects.toThrow(/ledger_line_conflict/);
    await expect(rawLine(id,{account_id:'la_tuition',category_version_id:'fv_registration_1'})).rejects.toThrow(/ledger_line_conflict/);
    await expect(rawLine(id,{category_version_id:'fv_tuition_1'})).rejects.toThrow(/ledger_line_conflict/);
    await rawLine(id,{debit:9007199254740991});await rawLine(id,{debit:1});await rawCredit(id,9007199254740991);await rawCredit(id,1);
    await expect(rawFinalize(id)).rejects.toThrow(/ledger_finalize_conflict/);
  });
  it('posted headers and lines reject raw update/delete/replace and late insert; tuple uniqueness catches new-ID replace',async()=>{
    await enable();const v=body(),r=await postJournal(ctx(),v),before=await snapshot();
    for(const [table,col] of [['journal_entries','posting_date'],['journal_lines','debit']]){
      await expect(run('UPDATE '+table+' SET '+col+'='+col)).rejects.toThrow(/ledger_(immutable|finalize_conflict)/);
      await expect(run('DELETE FROM '+table)).rejects.toThrow(/ledger_immutable/);
      await expect(run('INSERT OR REPLACE INTO '+table+' SELECT * FROM '+table)).rejects.toThrow(/ledger_(duplicate|post_conflict|line_conflict)/);
    }
    await expect(rawLine(r.journal_id)).rejects.toThrow(/ledger_line_conflict/);
    await expect(run("INSERT OR REPLACE INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,'USD','draft',?6,'user:u_owner',?6)",ulid(),v.source_type,v.source_id,v.posting_kind,day,at)).rejects.toThrow(/ledger_duplicate/);
    expect(await snapshot()).toEqual(before);
  });
  it('lock blocks raw/service posting for whole calendar month, survives delete/update/replace; unfinished drafts block lock',async()=>{
    await enable();const r=await postJournal(ctx(),body());await lock('2026-01');expect(await isPeriodLocked(env.DB,day)).toBe(true);
    expect(await isPeriodLocked(env.DB,'2026-02-01')).toBe(false);
    await unchanged(()=>postJournal(ctx(),body()),'conflict');
    await expect(rawHeader()).rejects.toThrow(/ledger_post_conflict/);
    for(const sql of ["UPDATE period_locks SET period='2026-02'","DELETE FROM period_locks","INSERT OR REPLACE INTO period_locks SELECT * FROM period_locks"])await expect(run(sql)).rejects.toThrow(/ledger_(immutable|duplicate)/);
    expect(await env.DB.prepare('SELECT status FROM journal_entries WHERE id=?1').bind(r.journal_id).first()).toEqual({status:'posted'});
    await rawHeader({posting_date:'2026-02-01'});await expect(lock('2026-02')).rejects.toThrow(/ledger_unposted/);
  });
  it('lock added between initial service read and commit rejects entire atomic posting',async()=>{
    await enable();const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await lock('2026-01');settled=await snapshot();return real.batch(stmts);};
    await expect(postJournal(ctx(admin,proxy),body())).rejects.toMatchObject({code:'conflict'});
    expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
  });
});

describe('versioned catalog and exact reversal',()=>{
  it('new accounts/categories editable by owner via history; old mappings stay traceable, deactivation prevents future posting',async()=>{
    await enable();const original=await postJournal(ctx(),body()),a=await createLedgerAccount(ctx(),{code:'extra_tuition',number:'9030',label:'Extra tuition',account_type:'revenue',active:true});
    const newCat=await createFinancialCategory(ctx(),{code:'extra_course',category_type:'revenue',label:'Extra course',account_id:a.account_id,active:true});
    expect(newCat.version).toBe(1);
    const v=await reviseFinancialCategory(ctx(),{category_id:'fc_tuition',expected_version:1,label:'Tuition revised',account_id:a.account_id,active:true});
    expect(v.version).toBe(2);
    const history=(await rows('financial_category_history')).filter(x=>x.category_id==='fc_tuition').sort((x,y)=>Number(x.version)-Number(y.version));
    expect(history).toMatchObject([{id:'fv_tuition_1',version:1,account_id:'la_tuition',active:1},{id:v.version_id,version:2,account_id:a.account_id,active:1}]);
    await unchanged(()=>postJournal(ctx(),body()),'conflict');
    const current=body();const input={...current,lines:[current.lines[0]!,{...current.lines[1]!,account_id:a.account_id,category_version_id:v.version_id}]};
    await postJournal(ctx(),input);
    const disabled=await reviseFinancialCategory(ctx(),{category_id:'fc_tuition',expected_version:2,label:'Tuition revised',account_id:a.account_id,active:false});
    expect(disabled.version).toBe(3);
    await unchanged(()=>postJournal(ctx(),{...input,source_id:ulid(),lines:[input.lines[0]!,{...input.lines[1]!,category_version_id:disabled.version_id}]}),'conflict');
    await unchanged(()=>reviseFinancialCategory(ctx(),{category_id:'fc_tuition',expected_version:2,label:'Stale',account_id:a.account_id,active:true}),'conflict');
    const l=await env.DB.prepare("SELECT category_version_id,account_id FROM journal_lines WHERE entry_id=?1 AND credit>0").bind(original.journal_id).first();expect(l).toEqual({category_version_id:'fv_tuition_1',account_id:'la_tuition'});
    for(const table of ['financial_categories','financial_category_history'])for(const sql of ['DELETE FROM '+table,'UPDATE '+table+' SET id=id','INSERT OR REPLACE INTO '+table+' SELECT * FROM '+table])await expect(run(sql)).rejects.toThrow(/ledger_(immutable|duplicate|mapping_conflict)/);
    await expect(run("DELETE FROM ledger_accounts WHERE id='la_tuition'")).rejects.toThrow(/ledger_immutable/);
    await expect(run("UPDATE ledger_accounts SET account_type='asset' WHERE id='la_tuition'")).rejects.toThrow(/ledger_immutable/);
    await updateLedgerAccount(ctx(),{account_id:a.account_id,label:'Extra tuition renamed',active:false,expected_updated_at:at});
    expect(await env.DB.prepare('SELECT active FROM ledger_accounts WHERE id=?1').bind(a.account_id).first()).toEqual({active:0});
  });
  it('rejects stale mapping at finalize even if raw draft lines were valid when inserted',async()=>{
    await enable();const id=await rawHeader();await rawLine(id);await rawCredit(id);
    await reviseFinancialCategory(ctx(),{category_id:'fc_tuition',expected_version:1,label:'Tuition inactive',account_id:'la_tuition',active:false});
    await expect(rawFinalize(id)).rejects.toThrow(/ledger_finalize_conflict/);
  });
  it('full reversal in open period preserves original lines/mapping even after deactivation; exact replay and unique original reference',async()=>{
    await enable();await enable('journal_reversal');const p=await postJournal(ctx(),body()),oldLines=(await rows('journal_lines')).filter(x=>x.entry_id===p.journal_id);
    await reviseFinancialCategory(ctx(),{category_id:'fc_tuition',expected_version:1,label:'Tuition inactive',account_id:'la_tuition',active:false});
    await lock('2026-01');await unchanged(()=>reverseJournal(ctx(),{journal_id:p.journal_id,posting_date:day}),'conflict');
    const r=await reverseJournal(ctx(),{journal_id:p.journal_id,posting_date:'2026-02-01'}),all=await rows('journal_lines');
    expect(await env.DB.prepare('SELECT reversal_of,currency,status FROM journal_entries WHERE id=?1').bind(r.journal_id).first()).toEqual({reversal_of:p.journal_id,currency:'USD',status:'posted'});
    expect(all.filter(x=>x.entry_id===p.journal_id)).toEqual(oldLines);
    for(const x of oldLines)expect(all).toContainEqual(expect.objectContaining({entry_id:r.journal_id,reverses_line_id:x.id,debit:x.credit,credit:x.debit,category_version_id:x.category_version_id,account_id:x.account_id}));
    const stable=await snapshot();expect(await reverseJournal(ctx(),{journal_id:p.journal_id,posting_date:'2026-02-01'})).toEqual(r);expect(await snapshot()).toEqual(stable);
    await unchanged(()=>reverseJournal(ctx(),{journal_id:p.journal_id,posting_date:'2026-02-02'}),'conflict');
    await unchanged(()=>reverseJournal(ctx(),{journal_id:r.journal_id,posting_date:'2026-02-02'}),'conflict');
    await expect(rawHeader({source_type:'journal_reversal',posting_kind:'reverse',source_id:p.journal_id,reversal_of:p.journal_id,posting_date:'2026-02-02'})).rejects.toThrow(/ledger_duplicate/);
  });
  it('raw reversal cannot cite missing/unposted/wrong-currency original or invert only selected lines',async()=>{
    await enable();await enable('journal_reversal');const p=await postJournal(ctx(),body()),source=await rawHeader();
    for(const reversal_of of [ulid(),source])await expect(rawHeader({source_type:'journal_reversal',posting_kind:'reverse',source_id:reversal_of,reversal_of})).rejects.toThrow(/ledger_post_conflict/);
    await expect(rawHeader({source_type:'journal_reversal',posting_kind:'reverse',source_id:p.journal_id,reversal_of:p.journal_id,currency:'EGP'})).rejects.toThrow(/ledger_post_conflict/);
    const id=await rawHeader({source_type:'journal_reversal',posting_kind:'reverse',source_id:p.journal_id,reversal_of:p.journal_id}),old=(await rows('journal_lines')).filter(x=>x.entry_id===p.journal_id),l=old.find(x=>x.debit===1000)!;
    await expect(rawLine(id,{reverses_line_id:l.id,debit:0,credit:999})).rejects.toThrow(/ledger_line_conflict/);
    await rawLine(id,{reverses_line_id:l.id,debit:0,credit:1000});await expect(rawFinalize(id)).rejects.toThrow(/ledger_finalize_conflict/);
  });
});

describe('ledger mutation hardening',()=>{
  it('rejects balanced oversized sets, negative opposite sides and inconsistent reversal line references before staging',async()=>{
    await enable();const v=body(),a=v.lines[0]!,b=v.lines[1]!;
    const cases=[
      {...v,lines:[...Array.from({length:20},()=>({...a,debit:1})),{...b,credit:20}]},
      {...v,lines:[{...a,credit:-1},{...b,debit:-1}]},
      {...v,lines:[{...a,reverses_line_id:ulid()},b]},
      {...v,reversal_of:ulid()},
    ];
    for(const input of cases)await unchanged(()=>postJournal(ctx(),input),'validation');
    const max={...v,lines:[...Array.from({length:19},()=>({...a,debit:1})),{...b,credit:19}]};
    const r=await postJournal(ctx(),max);
    expect((await rows('journal_lines')).filter(l=>l.entry_id===r.journal_id)).toHaveLength(20);
  });
  it('rejects a balanced raw draft replay, and conflicting balanced line amounts on a posted source',async()=>{
    await enable();const v=body(),id=await rawHeader({source_id:v.source_id});
    await rawLine(id);await rawCredit(id);
    await unchanged(()=>postJournal(ctx(),v),'conflict');
    await rawFinalize(id);
    expect(await postJournal(ctx(),v)).toEqual({journal_id:id});
    await unchanged(()=>postJournal(ctx(),{...v,lines:[{...v.lines[0]!,debit:1001},{...v.lines[1]!,credit:1001}]}),'conflict');
    await unchanged(()=>postJournal(ctx(),{...v,lines:[v.lines[0]!,{...v.lines[1]!,account_id:'la_registration',category_version_id:'fv_registration_1'}]}),'conflict');
  });
  it('rejects a changed reversal header even when the replayed inverse lines are identical',async()=>{
    await enable();await enable('journal_reversal');
    const original=await postJournal(ctx(),body()),other=await postJournal(ctx(),body());
    const r=await reverseJournal(ctx(),{journal_id:original.journal_id,posting_date:day});
    const l=(await rows('journal_lines')).filter(x=>x.entry_id===r.journal_id).map(x=>({account_id:x.account_id,category_version_id:x.category_version_id,currency:x.currency,debit:x.debit,credit:x.credit,reverses_line_id:x.reverses_line_id}));
    const input={source_type:'journal_reversal',source_id:original.journal_id,posting_kind:'reverse',posting_date:day,currency:'USD',reversal_of:original.journal_id,lines:l};
    expect(await postJournal(ctx(),input)).toEqual(r);
    await unchanged(()=>postJournal(ctx(),{...input,reversal_of:other.journal_id}),'conflict');
  });
  it('exact early replay leaves the caller transaction uncommitted, not merely free of database writes',async()=>{
    await enable();const v=body(),r=await postJournal(ctx(),v),c=ctx();
    const tx=c.tx as TxImpl,before=await snapshot();
    expect(await postJournal(c,v)).toEqual(r);expect(tx.committed).toBe(false);expect(tx.pending).toBe(0);expect(await snapshot()).toEqual(before);
  });
  it('actor demotion after preflight must roll back the posting even though ledger facts remain valid',async()=>{
    await enable();const v=body(),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let raced=false;const before=await snapshot();
    proxy.batch=async stmts=>{raced=true;await run("UPDATE users SET role='owner' WHERE id='u_admin'");return real.batch(stmts);};
    await expect(postJournal(ctx(admin,proxy),v)).rejects.toMatchObject({code:'conflict'});
    expect(raced).toBe(true);expect(await snapshot()).toEqual(before);
  });
  it('same-key race rechecks losing actor authorization before returning winner',async()=>{
    await enable();const v=body(),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let winner:{journal_id:string}|undefined,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{winner=await postJournal(ctx(owner),v);await run("UPDATE users SET active=0 WHERE id='u_admin'");settled=await snapshot();return real.batch(stmts);};
    await expect(postJournal(ctx(admin,proxy),v)).rejects.toMatchObject({code:'forbidden'});
    expect(winner).toBeDefined();expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
  });
  it('refuses to commit a caller-owned pending transaction and leaves its staged writes intact',async()=>{
    await enable();const c=ctx(),v=body(),existing=await postJournal(ctx(),body());
    await stageJournal({db:c.db,tx:c.tx,now},v);expect(c.tx.pending).toBe(4);
    await unchanged(()=>postJournal(c,body()),'conflict');expect(c.tx.pending).toBe(4);
    const saved=(await rows('journal_entries')).find(j=>j.id===existing.journal_id)!;
    const pending=ctx();await stageJournal({db:pending.db,tx:pending.tx,now},body());
    await unchanged(()=>reverseJournal(pending,{journal_id:saved.id,posting_date:day}),'conflict');expect(pending.tx.pending).toBe(4);
  });
  it('requires own keys and non-array objects, including nested lines and catalog objects',async()=>{
    await enable();const v=body(),a=v.lines[0]!,b=v.lines[1]!;
    const inherited=Object.assign(Object.create({source_id:v.source_id}),v);delete inherited.source_id;
    const inheritedLine=Object.assign(Object.create({debit:a.debit}),a);delete inheritedLine.debit;
    for(const input of [inherited,Object.assign([],v),{...v,lines:[inheritedLine,b]},{...v,lines:[Object.assign([],a),b]}])
      await unchanged(()=>postJournal(ctx(),input),'validation');
    const account={code:'fake_catalog',number:'9020',label:'Fake catalog',account_type:'expense',active:true};
    const inheritedLabel=Object.assign(Object.create({label:account.label}),account);delete inheritedLabel.label;
    for(const input of [inheritedLabel,Object.assign([],account)])await unchanged(()=>createLedgerAccount(ctx(),input),'validation');
  });
  it('rejects untrimmed, interior control-character and overlong labels; accepts exactly 120 characters',async()=>{
    const v={code:'fake_label',number:'9040',account_type:'expense',active:true};
    for(const label of [' Fake label','Fake label ','Fake\nlabel','Fake\u007flabel','x'.repeat(121)])
      await unchanged(()=>createLedgerAccount(ctx(),{...v,label}),'validation');
    const r=await createLedgerAccount(ctx(),{...v,label:'x'.repeat(120)});
    expect((await rows('ledger_accounts')).find(x=>x.id===r.account_id)?.label).toBe('x'.repeat(120));
  });
  it('rejects reversing an unposted journal before normalizing an empty inverse',async()=>{
    await enable();await enable('journal_reversal');
    const id=await rawHeader();
    await unchanged(()=>reverseJournal(ctx(),{journal_id:id,posting_date:day}),'conflict');
    await rawLine(id);await rawCredit(id);
    await unchanged(()=>reverseJournal(ctx(),{journal_id:id,posting_date:day}),'conflict');
  });
});
