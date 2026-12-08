// R3-12: isolated SQL mutation oracles for 0057–0061 and 0042:20.
// No production DDL, trigger replacement, real data or money logic changes.
// CTE relations deliberately include some inconsistent historical states to isolate
// defensive predicates. Passing an isolated oracle is NOT an end-to-end mutant kill.
// See docs/ACCOUNTING-R3-12-MUTATION-MATRIX.md for scope and redundant guards.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
type Scalar=string|number|null;
type Row=Record<string,Scalar>;
type Relation={columns:string[];rows:Row[]};
type Fixture=Record<string,Relation>;
type Mutation={anchor:string;replacement:string;occurrence?:number};
const at='2026-03-15T12:00:00.000Z',original='2026-01-15',posting='2026-03-01';
const sql=async(name:string,type='trigger')=>{
  const r=await env.DB.prepare('SELECT sql FROM sqlite_master WHERE type=?1 AND name=?2').bind(type,name).first<{sql:string}>();
  if(!r?.sql)throw Error('missing installed '+type+' '+name);return r.sql;
};
const when=async(name:string)=>{
  const m=(await sql(name)).match(/\bWHEN\s+([\s\S]*?)\s+BEGIN\s+SELECT\s+RAISE\s*\(/i);
  if(!m)throw Error('missing WHEN '+name);return m[1]!.replace(/\bNEW\./g,'candidate.').replace(/\bOLD\./g,'previous.');
};
const view=async(name:string)=>{
  const m=(await sql(name,'view')).match(/\bAS\s+([\s\S]+)$/i);if(!m)throw Error('missing view body '+name);return m[1]!.trim().replace(/;$/,'');
};
function rel(row:Row,...more:Row[]):Relation{return {columns:Object.keys(row),rows:[row,...more]};}
const empty=(...columns:string[]):Relation=>({columns,rows:[]});
const drop=(f:Fixture,table:string):Fixture=>({...f,[table]:{...f[table]!,rows:[]}});
function edit(f:Fixture,table:string,changes:Row,index=0):Fixture{
  const r=f[table]!;return {...f,[table]:{columns:r.columns,rows:r.rows.map((row,i)=>i===index?{...row,...changes}:row)}};
}
function replaceRows(f:Fixture,table:string,rows:Row[]):Fixture{return {...f,[table]:{...f[table]!,rows}};}
function mutated(p:string,m:Mutation){
  const parts=p.split(m.anchor),index=m.occurrence??0;
  expect(parts.length,'mutation anchor '+m.anchor).toBeGreaterThan(index+1);
  if(m.occurrence===undefined)expect(parts.length,'unique mutation anchor '+m.anchor).toBe(2);
  return parts.slice(0,index+1).join(m.anchor)+m.replacement+parts.slice(index+1).join(m.anchor);
}
async function query<T>(f:Fixture,select:string){
  const entries=Object.entries(f),args=entries.map(([,r])=>JSON.stringify(r.rows));
  const ctes=entries.map(([name,r],i)=>name+' AS (SELECT '+r.columns.map(c=>"json_extract(value,'$."+c+"') AS "+c).join(',')+' FROM json_each(?'+(i+1)+'))');
  return (await env.DB.prepare('WITH RECURSIVE '+ctes.join(',')+' '+select).bind(...args).all<T>()).results;
}
async function blocked(p:string,f:Fixture){
  const rows=await query<{blocked:number}>(f,'SELECT CASE WHEN ('+p+') THEN 1 ELSE 0 END AS blocked FROM candidate'+(f.previous?',previous':''));
  expect(rows).toHaveLength(1);return rows[0]!.blocked===1;
}
const rm=(anchor:string,occurrence?:number):Mutation=>({anchor,replacement:'',occurrence});
const swap=(anchor:string,replacement:string,occurrence?:number):Mutation=>({anchor,replacement,occurrence});
async function probe(p:string,f:Fixture,m:Mutation,want=true){
  expect(await blocked(p,f),'original predicate '+m.anchor).toBe(want);
  expect(await blocked(mutated(p,m),f),'manual mutant '+m.anchor).toBe(!want);
  expect(await blocked(p,f),'original restored').toBe(want);
}
async function guard(name:string,valid:Fixture,cases:readonly [string,Fixture,Mutation,boolean?][]){
  const p=await when(name);expect(await blocked(p,valid),name+' valid control').toBe(false);
  for(const [label,f,m,want] of cases){try{await probe(p,f,m,want??true);}catch(e){console.error(name,label);throw e;}}
}
function months(startYear:number,startMonth:number,n:number):Row[]{
  return Array.from({length:n},(_,i)=>({period:new Date(Date.UTC(startYear,startMonth-1+i,1)).toISOString().slice(0,7)}));
}
const calendar=()=>rel({start_utc:'2020-01-01T00:00:00.000Z',end_utc:'2051-01-01T00:00:00.000Z',offset_minutes:120});
function deferral(originKey:string):Fixture{
  return {candidate:rel({id:'entry',status:'confirmed',reason_code:'late_expense',posting_date:posting,created_at:at,expense_date:original,period_end:original,original_date:original}),
    ledger_effective_period_locks:rel(...months(2026,1,2) as [Row,...Row[]]),
    ledger_cairo_utc_offsets_v1:calendar(),ad_spend_entries:rel({id:'entry',day:original})};
}
const clockTerm="NOT EXISTS(SELECT 1 FROM ledger_cairo_utc_offsets_v1 c WHERE candidate.created_at>=c.start_utc AND candidate.created_at<c.end_utc AND candidate.posting_date<=date(candidate.created_at,printf('%+d minutes',c.offset_minutes)))";
const lockTerm="EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(candidate.posting_date,1,7))";
for(const [name,key,line] of [['billing_expense_deferral_first_open','expense_date',4],['billing_payroll_deferral_first_open','period_end',10],['billing_ad_spend_deferral_first_open','day',16]] as const){
  it('M57 '+name+' day, 1..120, Cairo, open target, after last closed month (0084) and scope (0057:'+line+')',async()=>{
    const f=deferral(key),p=await when(name),c=(row:Row)=>edit(f,'candidate',row);
    const source=key==='day'?'(SELECT e.day FROM ad_spend_entries e WHERE e.id=candidate.id)':'candidate.'+key;
    const distance="((CAST(substr(candidate.posting_date,1,4) AS INTEGER)-CAST(substr("+source+",1,4) AS INTEGER))*12+CAST(substr(candidate.posting_date,6,2) AS INTEGER)-CAST(substr("+source+",6,2) AS INTEGER))";
    // 0084 (29 Nov 2026): replaces the 0057 contiguous-lock count with "the month after the last closed month".
    const lockCount="substr(candidate.posting_date,1,7) IS NOT (SELECT strftime('%Y-%m',MAX(l.period)||'-01','+1 month') FROM ledger_effective_period_locks l WHERE l.period>=substr("+source+",1,7))";void distance;
    const lower=replaceRows(c({posting_date:'2026-01-01'}),'ledger_effective_period_locks',[]);
    const high=replaceRows(c({posting_date:'2036-02-01',created_at:'2036-02-15T12:00:00.000Z'}),'ledger_effective_period_locks',months(2026,1,121));
    const exact120=replaceRows(c({posting_date:'2036-01-01',created_at:'2036-01-15T12:00:00.000Z'}),'ledger_effective_period_locks',months(2026,1,120));
    const exact1=replaceRows(c({posting_date:'2026-02-01'}),'ledger_effective_period_locks',months(2026,1,1));
    expect(await blocked(p,f)).toBe(false);expect(await blocked(p,exact1)).toBe(false);expect(await blocked(p,exact120)).toBe(false);
    // Since 0084 the after-last-closed clause also rejects a locked target: 'target locked' is checked as blocked only.
    expect(await blocked(p,replaceRows(f,'ledger_effective_period_locks',months(2026,1,3)))).toBe(true);void lockTerm;
    expect(await blocked(p,lower)).toBe(true);expect(await blocked(p,replaceRows(f,'ledger_effective_period_locks',months(2026,1,3)))).toBe(true);expect(await blocked(p,replaceRows(f,'ledger_effective_period_locks',[{period:'2026-02'}])),'reopened original before closed February').toBe(false);
    const cases:[string,Fixture,Mutation,boolean?][]=[
      ['day',c({posting_date:'2026-03-02'}),swap("substr(candidate.posting_date,9,2) IS NOT '01'","0")],
      // 'lower' (distance 0) is now also rejected by the after-last-closed clause: a redundant guard, checked as blocked only.
      ['upper',high,swap('NOT BETWEEN 1 AND 120','NOT BETWEEN 1 AND 121')],
      ['future',c({created_at:'2026-02-27T12:00:00.000Z'}),rm(" AND candidate.posting_date<=date(candidate.created_at,printf('%+d minutes',c.offset_minutes))")],
      ['calendar start',edit(f,'ledger_cairo_utc_offsets_v1',{start_utc:'2026-03-16T00:00:00.000Z'}),rm('candidate.created_at>=c.start_utc AND ')],
      ['calendar end',edit(f,'ledger_cairo_utc_offsets_v1',{end_utc:at}),rm(' AND candidate.created_at<c.end_utc')],
      ['missing coverage',drop(f,'ledger_cairo_utc_offsets_v1'),swap(clockTerm,'0')],
      ['intervening gap',replaceRows(f,'ledger_effective_period_locks',[{period:'2026-01'}]),swap(lockCount,'0')],
      ['nondeferred scope',c({reason_code:null,posting_date:'2026-03-02'}),rm('candidate.reason_code IS NOT NULL AND '),false]
    ];
    if(key!=='day')cases.push(['draft scope',c({status:'draft',posting_date:'2026-03-02'}),rm("candidate.status='confirmed' AND "),false]);
    await guard(name,f,cases);
  },120000);
}
it('M42 0042:20 confirmed date and NULL/non-NULL reason branches',async()=>{
  const f=edit(deferral('expense_date'),'candidate',{posting_date:original,reason_code:null}),c=(x:Row)=>edit(f,'candidate',x);
  await guard('billing_expense_confirm_date',f,[
    ['same day nonnull',c({reason_code:'late_expense'}),rm(' AND candidate.reason_code IS NULL')],
    ['different day same month',c({posting_date:'2026-01-16'}),rm('candidate.posting_date=candidate.expense_date AND ')],
    ['later null',c({posting_date:posting}),rm(' AND candidate.reason_code IS NOT NULL')],
    ['same month nonnull',c({posting_date:'2026-01-16',reason_code:'late_expense'}),rm("substr(candidate.posting_date,1,7)>substr(candidate.expense_date,1,7) AND ")],
    ['draft scope',c({status:'draft',posting_date:posting}),rm("candidate.status='confirmed' AND "),false]
  ]);
});
it('M58 0058:3 receipt scope and immutable created_at',async()=>{
  const f:Fixture={candidate:rel({created_at:at}),previous:rel({id:'invoice',created_at:at}),invoice_issuances:rel({invoice_id:'invoice'})};
  await guard('billing_issued_invoice_created_at_immutable',f,[
    ['changed timestamp',edit(f,'candidate',{created_at:'2026-01-15T12:00:00.000Z'}),swap('candidate.created_at IS NOT previous.created_at','0')],
    ['no-op',f,rm('candidate.created_at IS NOT previous.created_at AND '),false],
    ['unreceipted historical import',drop(edit(f,'candidate',{created_at:'2026-01-15T12:00:00.000Z'}),'invoice_issuances'),rm(' AND EXISTS(SELECT 1 FROM invoice_issuances r WHERE r.invoice_id=previous.id)'),false],
    ['other receipt',edit(edit(f,'candidate',{created_at:'2026-01-15T12:00:00.000Z'}),'invoice_issuances',{invoice_id:'other'}),rm(' AND EXISTS(SELECT 1 FROM invoice_issuances r WHERE r.invoice_id=previous.id)'),false]
  ]);
});
function lineage():Fixture{return {
  candidate:rel({family_id:'target'}),previous:rel({id:'doc',family_id:'source'}),
  families:rel({id:'source',deleted_at:at,merged_into_id:'middle'},{id:'middle',deleted_at:at,merged_into_id:'target'},{id:'target',deleted_at:null,merged_into_id:null},{id:'other',deleted_at:null,merged_into_id:null}),
  payment_posting_deferrals:rel({payment_id:'doc'}),invoice_issuances:empty('invoice_id'),invoice_draft_history:empty('invoice_id'),
  journal_entries:rel({source_type:'invoice',source_id:'doc',posting_kind:'issue',status:'posted'})
};}
for(const [name,line] of [['billing_deferred_payment_family_immutable',4],['billing_posted_legacy_invoice_family_immutable',10]] as const)it('M61 '+name+' (0061:'+line+') canonical lineage and exact scope',async()=>{
  const f=lineage(),p=await when(name),c=(x:Row)=>edit(f,'candidate',x),bad=c({family_id:'other'});
  const cases:[string,Fixture,Mutation,boolean?][]=[
    ['deleted canonical target',edit(f,'families',{deleted_at:at},2),rm(' AND f.deleted_at IS NULL')],
    ['merged target',edit(f,'families',{merged_into_id:'other'},2),rm(' AND f.merged_into_id IS NULL')],
    ['unrelated',bad,swap("NOT EXISTS(\n WITH RECURSIVE ancestors(id) AS", "NOT EXISTS(\n WITH RECURSIVE ancestors(id) AS")], // replaced below with exact ancestry predicate
    ['same family no-op',c({family_id:'source'}),rm('candidate.family_id IS NOT previous.family_id'+(name.includes('payment')?' AND ':'\n AND ')),false],
    ['target identity',edit(f,'families',{id:'wrong'},2),rm('f.id=candidate.family_id AND ')]
  ];
  const ancestor=p.match(/NOT EXISTS\(\s*WITH RECURSIVE ancestors[\s\S]*?SELECT 1 FROM ancestors WHERE id=previous\.family_id\)/)?.[0];
  if(!ancestor)throw Error('missing ancestor predicate');
  cases[2]=['unrelated',bad,swap(ancestor,'0')];
  cases.push(['recursive hop',f,rm(' UNION SELECT f.id FROM families f JOIN ancestors a ON f.merged_into_id=a.id'),false],
    ['wrong ancestor identity',replaceRows(bad,'families',[...bad.families!.rows,{id:'unrelated_child',deleted_at:at,merged_into_id:'other'}]),rm(' WHERE id=previous.family_id')]);
  // "target identity" needs ancestry to the target key with no matching target row.
  if(name.includes('payment'))cases.push(['not deferred',drop(bad,'payment_posting_deferrals'),rm(' AND EXISTS(SELECT 1 FROM payment_posting_deferrals d WHERE d.payment_id=previous.id)'),false],
    ['unrelated deferral',edit(bad,'payment_posting_deferrals',{payment_id:'other'}),rm(' WHERE d.payment_id=previous.id'),false]);
  else{
    cases.push(['receipt-backed',replaceRows(bad,'invoice_issuances',[{invoice_id:'doc'}]),rm('\n AND NOT EXISTS(SELECT 1 FROM invoice_issuances r WHERE r.invoice_id=previous.id)'),false],
      ['managed',replaceRows(bad,'invoice_draft_history',[{invoice_id:'doc'}]),rm('\n AND NOT EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=previous.id)'),false],
      ['unposted',edit(bad,'journal_entries',{status:'draft'}),rm(" AND j.status='posted'"),false],
      ['other source type',edit(bad,'journal_entries',{source_type:'payment'}),rm("j.source_type='invoice' AND "),false],
      ['other source id',edit(bad,'journal_entries',{source_id:'other'}),rm(' AND j.source_id=previous.id'),false],
      ['other posting kind',edit(bad,'journal_entries',{posting_kind:'record'}),rm(" AND j.posting_kind='issue'"),false]);
  }
  // A missing target can be isolated even though it cannot occur through the FK.
  // For the identity mutant another live family remains, so the removed id filter admits it.
  await guard(name,f,cases);
},120000);

// 0059 receipt and active-refund predicates. Each CTE is a read-only representation
// of exact stored facts, including deliberately inconsistent defensive controls.
function refundFixture():Fixture{
  return {candidate:rel({id:'deferral',refund_id:'refund',journal_id:'journal',original_date:original,posting_date:posting,reason_code:'closed_period_late_refund',period_lock_action_id:'lock',created_at:at,created_by:'user:admin',credit_lot_id:null,currency:'USD',amount:100,payment_id:'p'}),
    refunds:rel({id:'refund',credit_lot_id:null,created_at:'2026-01-15T12:00:00.000Z',currency:'USD',amount:100,payment_id:'p'}),
    payments:rel({id:'p',account_id:'cash'}),
    journal_entries:rel({id:'journal',source_type:'refund',source_id:'refund',posting_kind:'refund',status:'posted',currency:'USD',reversal_of:null,posting_date:posting,created_at:at,created_by:'user:admin'}),
    users:rel({id:'admin',active:1,deleted_at:null,role:'admin'}),
    ledger_cairo_utc_offsets_v1:calendar(),ledger_effective_period_locks:rel(...months(2026,1,2) as [Row,...Row[]]),
    period_lock_actions:rel({id:'lock',period:'2026-01',version:1,action:'close'}),period_locks:empty('period'),
    journal_lines:rel({entry_id:'journal',currency:'USD',account_id:'cash',category_version_id:null,reverses_line_id:null,debit:0,credit:100},{entry_id:'journal',currency:'USD',account_id:'returns',category_version_id:'version',reverses_line_id:null,debit:100,credit:0}),
    ledger_accounts:rel({id:'cash',code:'cash',account_type:'asset',is_cash_type:1},{id:'returns',code:'returns',account_type:'contra_revenue',is_cash_type:0}),
    financial_category_history:rel({id:'version',account_id:'returns',category_id:'category'}),
    financial_categories:rel({id:'category',code:'returns',category_type:'contra_revenue'}),
    financial_source_types:rel({code:'refund',active:1}),refund_posting_deferrals:empty('id','refund_id','journal_id')
  };
}
it('M59a 0059:20 duplicate identity / refund / journal replacement predicates',async()=>{
  const f=refundFixture(),cases:[string,Fixture,Mutation][]=[];
  for(const col of ['id','refund_id','journal_id']){
    const duplicate={id:'other',refund_id:'other',journal_id:'other',[col]:f.candidate!.rows[0]![col]!};
    cases.push([col,replaceRows(f,'refund_posting_deferrals',[duplicate]),swap('d.'+col+'=candidate.'+col,'0')]);
  }
  await guard('billing_refund_deferral_no_replace',f,cases);
});
it('M59b 0059:23-26 exact refund source, journal and authorized actor predicates',async()=>{
  const f=refundFixture(),cases:[string,Fixture,Mutation][]=[];
  const add=(table:string,col:string,val:Scalar,anchor:string)=>cases.push([table+'.'+col,edit(f,table,{[col]:val}),rm(anchor)]);
  add('refunds','id','other','r.id=candidate.refund_id AND ');
  // Source identity also participates in journal source_id; set only the refund row id
  // together with the matching journal source_id to isolate the refund-id check.
  cases[0]=['refund id',edit(edit(f,'refunds',{id:'other'}),'journal_entries',{source_id:'other'}),rm('r.id=candidate.refund_id AND ')];
  add('refunds','credit_lot_id','lot',' AND r.credit_lot_id IS NULL');
  add('refunds','created_at','2026-04-01T00:00:00.000Z',' AND r.created_at<=candidate.created_at');
  // A future receipt also changes Cairo day. Match that day to isolate chronology.
  cases[2]=['chronology',edit(edit(f,'refunds',{created_at:'2026-04-01T00:00:00.000Z'}),'candidate',{original_date:'2026-04-01'}),rm(' AND r.created_at<=candidate.created_at')];
  const p=await when('billing_refund_deferral_source');
  const day=p.match(/ AND candidate\.original_date=\(SELECT date\(r\.created_at,[\s\S]*?c\.end_utc\)/)?.[0];if(!day)throw Error('missing original date predicate');
  cases.push(['Cairo original date',edit(f,'candidate',{original_date:'2026-01-16'}),rm(day)],
    ['Cairo interval start',edit(f,'ledger_cairo_utc_offsets_v1',{start_utc:'2026-01-16T00:00:00.000Z'}),rm('r.created_at>=c.start_utc AND ')],
    ['Cairo interval end',edit(f,'ledger_cairo_utc_offsets_v1',{end_utc:'2026-01-15T12:00:00.000Z'}),rm(' AND r.created_at<c.end_utc')]);
  for(const [col,value,anchor] of [['source_type','payment'," AND j.source_type='refund'"],['source_id','other',' AND j.source_id=r.id'],['posting_kind','record'," AND j.posting_kind='refund'"],['status','draft'," AND j.status='posted'"],['currency','EGP',' AND j.currency=r.currency'],['reversal_of','other',' AND j.reversal_of IS NULL'],['posting_date','2026-03-02',' AND j.posting_date=candidate.posting_date'],['created_at','2026-03-14T12:00:00.000Z',' AND j.created_at=candidate.created_at'],['created_by','user:other',' AND j.created_by=candidate.created_by']] as const)add('journal_entries',col,value,anchor);
  // First conjunct of its line has newline/space, not a leading inline AND.
  cases.splice(cases.findIndex(x=>x[0]==='journal_entries.source_type'),1,['source type',edit(f,'journal_entries',{source_type:'payment'}),rm("j.source_type='refund' AND ")]);
  cases.push(['journal id',edit(f,'journal_entries',{id:'other'}),swap('j.id=candidate.journal_id','1')],
    ['actor identity',edit(f,'users',{id:'other'}),swap("'user:'||u.id=candidate.created_by",'1')],
    ['inactive',edit(f,'users',{active:0}),rm('u.active=1 AND ')],
    ['deleted',edit(f,'users',{deleted_at:at}),rm('u.deleted_at IS NULL AND ')],
    ['role',edit(f,'users',{role:'sales'}),swap("u.role IN ('owner','admin')",'1')]);
  await guard('billing_refund_deferral_source',f,cases);
},120000);
it('M59c 0059:29-32 calendar, 1..120, lock identity, target and all intervening months',async()=>{
  const f=refundFixture(),p=await when('billing_refund_deferral_period'),c=(x:Row)=>edit(f,'candidate',x);
  const day="(SELECT date(candidate.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE candidate.created_at>=c.start_utc AND candidate.created_at<c.end_utc)";
  const horizon=replaceRows(c({posting_date:'2036-02-01',created_at:'2036-02-15T12:00:00.000Z'}),'ledger_effective_period_locks',months(2026,1,121));
  const lower=replaceRows(c({posting_date:'2026-01-01'}),'ledger_effective_period_locks',[]);
  const count=p.match(/substr\(candidate\.posting_date,1,7\) IS NOT \(SELECT strftime\('%Y-%m',MAX\(l\.period\)\|\|'-01','\+1 month'\) FROM ledger_effective_period_locks l WHERE l\.period>=substr\(candidate\.original_date,1,7\)\)/)?.[0];if(!count)throw Error('missing after-last-closed clause (0084)');
  expect(await blocked(p,lower)).toBe(true);
  await guard('billing_refund_deferral_period',f,[
    ['calendar absent',drop(f,'ledger_cairo_utc_offsets_v1'),swap(day+' IS NULL','0')],
    ['future',c({created_at:'2026-02-27T12:00:00.000Z'}),swap('candidate.posting_date>'+day,'0')],
    ['calendar start',edit(f,'ledger_cairo_utc_offsets_v1',{start_utc:'2026-03-16T00:00:00.000Z'}),rm('candidate.created_at>=c.start_utc AND ',0)],
    ['calendar end',edit(f,'ledger_cairo_utc_offsets_v1',{end_utc:at}),rm(' AND candidate.created_at<c.end_utc',0)],
    ['121 months',horizon,swap('NOT BETWEEN 1 AND 120','NOT BETWEEN 1 AND 121')],
    ['wrong lock id',c({period_lock_action_id:'other'}),swap("candidate.period_lock_action_id IS NOT (SELECT a.id FROM period_lock_actions a WHERE a.period=substr(candidate.original_date,1,7) ORDER BY a.version DESC LIMIT 1)",'0')],
    ['gap',replaceRows(f,'ledger_effective_period_locks',[{period:'2026-01'}]),swap(count,'0')]
  ]);
  for(const n of [1,120]){const d=new Date(Date.UTC(2026,n,1)).toISOString().slice(0,10),good=replaceRows(c({posting_date:d,created_at:d+'T12:00:00.000Z'}),'ledger_effective_period_locks',months(2026,1,n));expect(await blocked(p,good)).toBe(false);}
  const stale=replaceRows(f,'period_lock_actions',[{id:'old',period:'2026-01',version:1,action:'close'},{id:'lock',period:'2026-01',version:2,action:'close'}]);
  await probe(p,edit(stale,'candidate',{period_lock_action_id:'old'}),swap('ORDER BY a.version DESC','ORDER BY a.version ASC'));
},120000);
function activeRefund():Fixture{
  const f=refundFixture();return replaceRows(edit(f,'candidate',{id:'refund',posting_date:'2026-03-15'}),'journal_entries',[{...f.journal_entries!.rows[0]!,posting_date:'2026-03-15'}]);
}
for(const [name,activeMode] of [['billing_refund_deferral_lines',false],['billing_refund_active_journal',true]] as const)it('M59d '+name+' exact two lines / currency / account / category / amounts (0059:35-37,46-48)',async()=>{
  const f=activeMode?activeRefund():refundFixture(),p=await when(name),cases:[string,Fixture,Mutation][]=[];
  const count=activeMode?"(SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)=2":"(SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=candidate.journal_id)<>2";
  cases.push(['extra line',replaceRows(f,'journal_lines',[...f.journal_lines!.rows,{...f.journal_lines!.rows[0]!,debit:1,credit:0}]),swap(count,activeMode?'1':'0')]);
  for(const [index,side] of [[0,'cash'],[1,'returns']] as const){
    const add=(table:string,i:number,col:string,value:Scalar,anchor:string,occ?:number)=>cases.push([side+' '+col,edit(f,table,{[col]:value},i),rm(anchor,occ)]);
    add('journal_lines',index,'currency','EGP',' AND l.currency='+(activeMode?'candidate.currency':'r.currency'),index);
    add('journal_lines',index,'reverses_line_id','other',' AND l.reverses_line_id IS NULL',index);
    add('journal_lines',index,index===0?'credit':'debit',99,' AND l.'+(index===0?'credit':'debit')+'='+(activeMode?'candidate.amount':'r.amount'));
    add('journal_lines',index,index===0?'debit':'credit',1,' AND l.'+(index===0?'debit':'credit')+'=0');
    if(index===0){
      add('ledger_accounts',0,'is_cash_type',0," AND a.is_cash_type=1");
      add('ledger_accounts',0,'account_type','liability'," AND a.account_type='asset'");
      add('journal_lines',0,'category_version_id','version',' AND l.category_version_id IS NULL');
      // 0106: the cash leg must hit the account the payment names.
      cases.push(['payment account',edit(f,'payments',{account_id:'other'}),swap('((SELECT p.account_id FROM payments p WHERE p.id='+(activeMode?'candidate.payment_id':'r.payment_id')+') IS NULL OR l.account_id=(SELECT p.account_id FROM payments p WHERE p.id='+(activeMode?'candidate.payment_id':'r.payment_id')+'))','1')]);
    }else{
      add('financial_categories',0,'code','other'," AND c.code='returns'");
      // Category/account type equality independently fails if just account type differs.
      add('ledger_accounts',1,'account_type','asset',' AND a.account_type=c.category_type');
      cases.push(['category type',edit(edit(f,'financial_categories',{category_type:'expense'}),'ledger_accounts',{account_type:'expense'},1),rm(" AND c.category_type='contra_revenue'")]);
      add('financial_category_history',0,'account_id','other',' AND h.account_id=l.account_id');
      // Match account to the modified history, leaving the line account mismatch isolated.
      cases[cases.length-1]=['category version account',edit(f,'journal_lines',{account_id:'cash'},1),rm(' AND h.account_id=l.account_id')];
      add('financial_category_history',0,'id','other','h.id=l.category_version_id AND ');
    }
  }
  await guard(name,f,cases);
  // Active receipt is intentionally exempt if source disabled or credit-lot linked.
  if(activeMode){
    await probe(p,edit(drop(f,'journal_entries'),'candidate',{credit_lot_id:'lot'}),rm('candidate.credit_lot_id IS NULL AND '),false);
    await probe(p,edit(drop(f,'journal_entries'),'financial_source_types',{active:0}),rm("EXISTS(SELECT 1 FROM financial_source_types WHERE code='refund' AND active=1) AND "),false);
    await probe(p,edit(drop(f,'journal_entries'),'financial_source_types',{code:'payment'}),rm("EXISTS(SELECT 1 FROM financial_source_types WHERE code='refund' AND active=1) AND "),false);
    const header:[string,Scalar,string][]=[['source_type','payment',"j.source_type='refund' AND "],['source_id','other',' AND j.source_id=candidate.id'],['posting_kind','record'," AND j.posting_kind='refund'"],['status','draft'," AND j.status='posted'"],['currency','EGP',' AND j.currency=candidate.currency'],['reversal_of','other',' AND j.reversal_of IS NULL'],['created_at','2026-03-14T12:00:00.000Z','j.created_at=candidate.created_at AND '],['created_by','user:other',' AND j.created_by=candidate.created_by']];
    for(const [col,val,anchor] of header)await probe(p,edit(f,'journal_entries',{[col]:val}),rm(anchor));
    const day=p.match(/AND j\.posting_date=\(SELECT date\(candidate\.created_at,[\s\S]*?c\.end_utc\)/)?.[0];if(!day)throw Error('missing active Cairo check');
    await probe(p,edit(f,'journal_entries',{posting_date:'2026-03-14'}),rm(day));
    await probe(p,replaceRows(f,'ledger_effective_period_locks',months(2026,1,3)),rm("AND NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(j.posting_date,1,7))"));
  }
},120000);

// CHECK predicates use actual CREATE TABLE text; NULL passes a SQLite CHECK
// but explicit NOT NULL remains independent. The read-only copy never alters D1 schema.
it('M59e 0059:7-12 actual table CHECK predicates and boundary controls',async()=>{
  const ddl=await sql('refund_posting_deferrals','table'),f=refundFixture(),candidate=f.candidate!.rows[0]!;
  const checks:[string,string,Scalar,Mutation][]=[
    ["date(original_date,'+0 days') IS original_date",'original_date','2026-02-30',swap("date(original_date,'+0 days') IS original_date",'1')],
    ["date(posting_date,'+0 days') IS posting_date AND substr(posting_date,9,2)='01' AND substr(posting_date,1,7)>substr(original_date,1,7)",'posting_date','2026-13-01',rm("date(posting_date,'+0 days') IS posting_date AND ")],
    ["date(posting_date,'+0 days') IS posting_date AND substr(posting_date,9,2)='01' AND substr(posting_date,1,7)>substr(original_date,1,7)",'posting_date','2026-03-02',rm(" AND substr(posting_date,9,2)='01'")],
    ["date(posting_date,'+0 days') IS posting_date AND substr(posting_date,9,2)='01' AND substr(posting_date,1,7)>substr(original_date,1,7)",'posting_date','2026-01-01',rm(" AND substr(posting_date,1,7)>substr(original_date,1,7)")],
    ["reason_code='closed_period_late_refund'",'reason_code','other',swap("reason_code='closed_period_late_refund'",'1')],
    ["length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at",'created_at','2026-03-15T12:00:00.000+00:00',swap("strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at",'1')],
    ["created_by GLOB 'user:?*'",'created_by','system:test',swap("created_by GLOB 'user:?*'",'1')]
  ];
  for(const [check,col,bad,m] of checks){
    expect(ddl).toContain('CHECK('+check+')');
    // Canonical strftime equality implies length 24; to isolate its own check,
    // use a malformed timestamp of length 24 rather than a longer ISO offset.
    const value=col==='created_at'?'2026-03-15T99:00:00.000Z':bad;
    const test=(expression:string,row:Row)=>query<{ok:number}>({candidate:rel(row)},'SELECT CASE WHEN ('+expression+') IS FALSE THEN 0 ELSE 1 END AS ok FROM candidate');
    expect(await test(check,candidate)).toEqual([{ok:1}]);
    expect(await test(check,{...candidate,[col]:value})).toEqual([{ok:0}]);
    expect(await test(mutated(check,m),{...candidate,[col]:value})).toEqual([{ok:1}]);
    expect(await test(check,{...candidate,[col]:value})).toEqual([{ok:0}]);
  }
});

function auditFixture():Fixture{
  const proof={payment_id:'p',invoice_id:'i',currency:'USD',amount:100,invoice_status_after:'partial'};
  return {payments:rel({id:'p'}),audit_log:rel({entity:'payments',entity_id:'p',action:'create',after_json:'{}'},{entity:'payment_allocations',entity_id:'a',action:'create',after_json:JSON.stringify(proof)}),
    payment_allocations:rel({id:'a',payment_id:'p',invoice_id:'i',currency:'USD',amount:100,invoice_status_after:'partial',deleted_at:null})};
}
async function issueRows(p:string,f:Fixture){return query<{source_id:string}>(f,'SELECT source_id FROM ('+p+') ORDER BY source_id');}
async function auditProbe(p:string,f:Fixture,m:Mutation,want:boolean){
  const expected=want?[{source_id:'p'}]:[],opposite=want?[]:[{source_id:'p'}];
  expect(await issueRows(p,f),m.anchor+' baseline').toEqual(expected);
  expect(await issueRows(mutated(p,m),f),m.anchor+' mutant').toEqual(opposite);
  expect(await issueRows(p,f),m.anchor+' restored').toEqual(expected);
}
it('M60a 0060:7-14 audit creation scope, counts and exact allocation fields',async()=>{
  const p=await view('ledger_payment_allocation_audit_issues'),f=auditFixture(),a=f.audit_log!.rows;
  expect(await issueRows(p,f)).toEqual([]);
  // Triggering scope is intentionally evidence-based: missing payment create
  // with allocation evidence is still checked; neither evidence means import.
  const bad=edit(f,'payment_allocations',{amount:101});
  const paymentOnly=replaceRows(f,'audit_log',[a[0]!]);
  const allocationOnly=replaceRows(bad,'audit_log',[a[1]!]);
  const scope1="EXISTS(SELECT 1 FROM audit_log a WHERE a.entity='payments' AND a.entity_id=p.id AND a.action='create')";
  const scope2="EXISTS(SELECT 1 FROM audit_log a WHERE a.entity='payment_allocations' AND a.action='create' AND json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$.payment_id')=p.id)";
  await auditProbe(p,paymentOnly,swap(scope1,'0'),true);
  await auditProbe(p,allocationOnly,swap(scope2,'0'),true);
  await auditProbe(p,drop(f,'audit_log'),swap(scope1,'1'),false);
  for(const [col,val] of [['invoice_id','other'],['currency','EGP'],['amount',101],['invoice_status_after','paid']] as const){
    const anchor=" AND l."+col+" IS json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$."+col+"')";
    await auditProbe(p,edit(f,'payment_allocations',{[col]:val}),rm(anchor),true);
  }
  await auditProbe(p,edit(f,'payment_allocations',{id:'other'}),rm('l.id=a.entity_id AND '),true);
  const count=p.match(/\(SELECT COUNT\(\*\) FROM audit_log[\s\S]*?IS NOT \(SELECT COUNT\(\*\) FROM payment_allocations l WHERE l\.payment_id=p\.id AND l\.deleted_at IS NULL\)/)?.[0];
  if(!count)throw Error('missing count comparison');
  await auditProbe(p,replaceRows(f,'payment_allocations',[...f.payment_allocations!.rows,{...f.payment_allocations!.rows[0]!,id:'extra'}]),swap(count,'0'),true);
  await auditProbe(p,replaceRows(f,'payment_allocations',[...f.payment_allocations!.rows,{...f.payment_allocations!.rows[0]!,id:'deleted',deleted_at:at}]),rm(' AND l.deleted_at IS NULL',0),false);
  // Matching-row live/payment filters can be isolated with a second live row
  // satisfying count but not the proof. The forged historical row is CTE-only.
  const originalRow=f.payment_allocations!.rows[0]!;
  await auditProbe(p,replaceRows(f,'payment_allocations',[{...originalRow,deleted_at:at},{...originalRow,id:'extra'}]),rm(' AND l.deleted_at IS NULL',1),true);
  await auditProbe(p,replaceRows(f,'payment_allocations',[{...originalRow,payment_id:'other'},{...originalRow,id:'extra'}]),rm(' AND l.payment_id=p.id'),true);
  const nonCreate=replaceRows(f,'audit_log',[a[0]!,{...a[1]!,action:'update'}]);
  await auditProbe(p,nonCreate,rm(" AND a.action='create'",2),true);
  // malformed snapshots are ignored without a JSON exception; no source facts
  // reconstructed from current allocations.
  expect(await issueRows(p,replaceRows(f,'audit_log',[a[0]!,{...a[1]!,after_json:'not json'}]))).toEqual([{source_id:'p'}]);
  const malformed=replaceRows(f,'audit_log',[a[0]!,{...a[1]!,after_json:'not json'}]);
  await expect(issueRows(mutated(p,swap("CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END","a.after_json",1)),malformed)).rejects.toThrow(/malformed JSON/i);
},120000);

// 0059/0060 final reconciliation projections: run the actual installed CASE/WHEN
// over controlled precomputed facts and lines. Distinct predicates, not an
// end-to-end claim about how the underlying facts/views were produced.
type IssueRow={source_type:string;source_id:string;issue:string};
async function issuesFor(p:string,f:Fixture){return query<IssueRow>(f,'SELECT source_type,source_id,issue FROM ('+p+') ORDER BY source_type,source_id,issue');}
async function issueProbe(p:string,f:Fixture,m:Mutation,want:IssueRow[],after:IssueRow[]=[]){
  expect(await issuesFor(p,f),m.anchor+' baseline').toEqual(want);
  expect(await issuesFor(mutated(p,m),f),m.anchor+' mutant').toEqual(after);
  expect(await issuesFor(p,f),m.anchor+' restored').toEqual(want);
}
function legacyFixture(type:'refund'|'payment'):Fixture{
  const f=refundFixture(),kind=type==='refund'?'refund':'record',source='source';
  const line={entry_id:'journal',source_id:source,currency:'USD',role_code:'cash',is_category:0,debit:0,credit:100,mapping_valid:1,reverses_line_id:null,account_id:'cash'};
  const expected={source_id:source,currency:'USD',role_code:'cash',is_category:0,debit:0,credit:100,account_id:'cash'};
  return {...f,['ledger_legacy_'+type+'_facts']:rel({source_id:source,currency:'USD',valid:1}),
    ['ledger_'+type+'_posting_dates']:rel({source_id:source,valid:1,posting_date:posting,deferral_id:'defer',deferred_journal_id:'journal'}),
    ['ledger_legacy_'+type+'_expected_lines']:rel(expected,{...expected,role_code:'receivable',debit:100,credit:0}),
    ledger_legacy_actual_lines:rel(line,{...line,role_code:'receivable',debit:100,credit:0}),
    ledger_payment_allocation_audit_issues:empty('source_id'),
    journal_entries:rel({id:'journal',source_type:type,source_id:source,posting_kind:kind,status:'posted',currency:'USD',reversal_of:null,posting_date:posting}),
    journal_lines:rel({entry_id:'journal'},{entry_id:'journal'})};
}
for(const type of ['refund','payment'] as const)it('M'+(type==='refund'?'59f':'60b')+' installed '+type+' issue WHEN branches and matching predicates (0059:61-69 / 0060:21-29)',async()=>{
  const p=await view('ledger_legacy_'+type+'_issues'),f=legacyFixture(type),facts='ledger_legacy_'+type+'_facts',dates='ledger_'+type+'_posting_dates',expectedLines='ledger_legacy_'+type+'_expected_lines',kind=type==='refund'?'refund':'record';
  const issue=(issue:string)=>({source_type:type,source_id:'source',issue});
  expect(await issuesFor(p,f)).toEqual([]);
  const dateValid="NOT EXISTS(SELECT 1 FROM "+dates+" x WHERE x.source_id=d.source_id AND x.valid=1)";
  await issueProbe(p,edit(f,facts,{valid:0}),swap('d.valid<>1','0'),[issue('invalid_source')]);
  if(type==='payment')await issueProbe(p,replaceRows(f,'ledger_payment_allocation_audit_issues',[{source_id:'source'}]),swap('EXISTS(SELECT 1 FROM ledger_payment_allocation_audit_issues a WHERE a.source_id=d.source_id)','0'),[issue('invalid_source')]);
  // عقد ٧ ديسمبر ٢٠٢٦ (0192): الشرط اللي بيتلمس هنا هو تاريخ الترحيل، فالكود بقى posting_date_mismatch.
  await issueProbe(p,edit(f,dates,{valid:0}),swap(dateValid,'0'),[issue('invalid_source'),issue('posting_date_mismatch')],[issue('posting_date_mismatch')]);
  const missing="NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='"+type+"' AND j.source_id=d.source_id AND j.posting_kind='"+kind+"' AND j.status='posted')";
  await issueProbe(p,drop(f,'journal_entries'),swap(missing,'0'),[issue('missing')]);
  const mismatch="NOT EXISTS(SELECT 1 FROM "+dates+" x WHERE x.source_id=d.source_id AND x.valid=1 AND x.posting_date=j.posting_date AND (x.deferral_id IS NULL OR x.deferred_journal_id=j.id))";
  await issueProbe(p,edit(f,'journal_entries',{posting_date:'2026-03-02'}),swap(mismatch,'0'),[issue('posting_date_mismatch')]);
  await issueProbe(p,edit(f,'journal_entries',{currency:'EGP'}),swap('j.currency<>d.currency','0'),[issue('journal_currency_mismatch')]);
  await issueProbe(p,edit(f,'journal_entries',{reversal_of:'other'}),swap('j.reversal_of IS NOT NULL','0'),[issue('reversal_entry_mismatch')]);
  await issueProbe(p,edit(f,'journal_entries',{posting_kind:'wrong'}),swap("j.posting_kind<>'"+kind+"'",'0'),[issue('missing'),issue('posting_kind_mismatch')],[issue('missing')]);
  await issueProbe(p,edit(f,dates,{deferred_journal_id:'other'}),rm(' AND (x.deferral_id IS NULL OR x.deferred_journal_id=j.id)'),[issue('posting_date_mismatch')]);
  const noDeferral=edit(f,dates,{deferral_id:null,deferred_journal_id:null});
  await issueProbe(p,noDeferral,rm('x.deferral_id IS NULL OR '),[],[issue('posting_date_mismatch')]);
  const lineCount="(SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM "+expectedLines+" e WHERE e.source_id=d.source_id)";
  await issueProbe(p,replaceRows(f,'journal_lines',[...f.journal_lines!.rows,{entry_id:'journal'}]),swap(lineCount,'0'),[issue('line_count_mismatch')]);
  for(const [col,value,anchor] of [['entry_id','other','l.entry_id=j.id AND '],['currency','EGP',' AND l.currency=e.currency'],['role_code','other',' AND l.role_code=e.role_code'],['is_category',1,' AND l.is_category=e.is_category'],['debit',1,' AND l.debit=e.debit'],['credit',99,' AND l.credit=e.credit'],['mapping_valid',0,' AND l.mapping_valid=1'],['reverses_line_id','other',' AND l.reverses_line_id IS NULL'],['account_id','other',' AND (e.account_id IS NULL OR l.account_id=e.account_id)']] as const)
    await issueProbe(p,edit(f,'ledger_legacy_actual_lines',{[col]:value}),rm(anchor),[issue('line_amount_mismatch')]);
  // Removing the source id/type/status filters must not let decoy journal
  // rows satisfy missing-posting or create false mismatches.
  for(const [col,value,anchor] of [['source_type','other',"j.source_type='"+type+"' AND "],['source_id','other',' AND j.source_id=d.source_id'],['status','draft'," AND j.status='posted'"],['posting_kind','wrong'," AND j.posting_kind='"+kind+"'"]] as const){
    const decoy=edit(f,'journal_entries',{[col]:value}),base=col==='posting_kind'?[issue('missing'),issue('posting_kind_mismatch')]:[issue('missing')];
    await issueProbe(p,decoy,rm(anchor,col==='posting_kind'?undefined:0),base,col==='posting_kind'?[issue('posting_kind_mismatch')]:[]);
  }
},120000);

it('M59g 0059:51-54 posting-date evidence CASE, journal identity and historical lock proof',async()=>{
  const p=await view('ledger_refund_posting_dates'),f=refundFixture(),d={...f.candidate!.rows[0]!};
  const actual:Fixture={...f,refund_posting_deferrals:rel(d)};
  const result=(q:string,x:Fixture)=>query<{valid:number;original_date:string;posting_date:string;deferral_id:string|null;deferred_journal_id:string|null}>(x,'SELECT valid,original_date,posting_date,deferral_id,deferred_journal_id FROM ('+q+')');
  const validity=async(q:string,x:Fixture)=>{const r=await result(q,x);expect(r).toHaveLength(1);return r[0]!.valid;};
  const check=async(x:Fixture,m:Mutation,want=0)=>{
    expect(await validity(p,x),m.anchor+' baseline').toBe(want);expect(await validity(mutated(p,m),x),m.anchor+' mutant').toBe(1-want);expect(await validity(p,x),'restored').toBe(want);
  };
  expect(await result(p,actual)).toEqual([{valid:1,original_date:original,posting_date:posting,deferral_id:'deferral',deferred_journal_id:'journal'}]);
  expect(await result(p,drop(actual,'refund_posting_deferrals'))).toEqual([{valid:1,original_date:original,posting_date:original,deferral_id:null,deferred_journal_id:null}]);
  await check(edit(actual,'refunds',{credit_lot_id:'lot'}),rm('r.credit_lot_id IS NULL AND '));
  await check(edit(actual,'refund_posting_deferrals',{reason_code:'other'}),rm(" AND d.reason_code='closed_period_late_refund'"));
  const date=p.match(/ AND d\.original_date IS \(SELECT date\(r\.created_at,[\s\S]*?c\.end_utc\)/)?.[0];if(!date)throw Error('missing historical Cairo date predicate');
  await check(edit(actual,'refund_posting_deferrals',{original_date:'2026-01-16'}),rm(date));
  for(const [col,val,anchor] of [['id','other','j.id=d.journal_id AND '],['source_type','payment'," AND j.source_type='refund'"],['source_id','other',' AND j.source_id=r.id'],['posting_kind','other'," AND j.posting_kind='refund'"],['status','draft'," AND j.status='posted'"],['posting_date','2026-03-02',' AND j.posting_date=d.posting_date'],['currency','EGP',' AND j.currency=r.currency'],['reversal_of','other',' AND j.reversal_of IS NULL'],['created_at','2026-03-14T12:00:00.000Z',' AND j.created_at=d.created_at'],['created_by','user:other',' AND j.created_by=d.created_by']] as const)
    await check(edit(actual,'journal_entries',{[col]:val}),rm(anchor));
  for(const [col,val,anchor] of [['id','other','a.id=d.period_lock_action_id AND '],['period','2026-02'," AND a.period=substr(d.original_date,1,7)"],['action','reopen'," AND a.action='close'"]] as const)
    await check(edit(actual,'period_lock_actions',{[col]:val}),rm(anchor));
  const raw=replaceRows(edit(actual,'refund_posting_deferrals',{period_lock_action_id:null}),'period_locks',[{period:'2026-01'}]);
  expect(await validity(p,raw)).toBe(1);
  await check(drop(raw,'period_locks'),swap("EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(d.original_date,1,7))",'1'));
  await check(replaceRows(edit(raw,'refund_posting_deferrals',{period_lock_action_id:'wrong'}),'period_lock_actions',[]),rm('d.period_lock_action_id IS NULL AND '));
},120000);

// Actual trigger bodies on a disposable three-column fixture. Unlike the production
// table, this copy only models the identity uniqueness needed for these three guards.
it('M59h 0059:15-21 no-op UPDATE, DELETE and REPLACE on isolated trigger copies',async()=>{
  const table='r3_mutation_refund_deferrals',trigger='r3_mutation_refund_guard';
  const run=(q:string)=>env.DB.prepare(q).run();
  for(const [name,operation,error] of [
    ['billing_refund_deferral_no_update',"UPDATE "+table+" SET id=id",/billing_refund_deferral_immutable/],
    ['billing_refund_deferral_no_delete',"DELETE FROM "+table,/billing_refund_deferral_immutable/],
    ['billing_refund_deferral_no_replace',"INSERT OR REPLACE INTO "+table+" VALUES('d','r','j')",/billing_refund_deferral_conflict/]
  ] as const){
    const ddl=(await sql(name)).replace(name,trigger).replace(/\brefund_posting_deferrals\b/g,table);
    await run('CREATE TABLE '+table+'(id TEXT PRIMARY KEY,refund_id TEXT UNIQUE,journal_id TEXT UNIQUE)');
    try{
      await run("INSERT INTO "+table+" VALUES('d','r','j')");await run(ddl);
      await expect(run(operation)).rejects.toThrow(error);
      expect((await env.DB.prepare('SELECT * FROM '+table).all()).results).toEqual([{id:'d',refund_id:'r',journal_id:'j'}]);
      await run('DROP TRIGGER '+trigger);await run(operation);
      if(name.endsWith('no_delete'))await run("INSERT INTO "+table+" VALUES('d','r','j')");
      await run(ddl);await expect(run(operation)).rejects.toThrow(error);
      expect((await env.DB.prepare('SELECT * FROM '+table).all()).results).toEqual([{id:'d',refund_id:'r',journal_id:'j'}]);
    }finally{await run('DROP TABLE '+table);}
  }
});
it('M60c 0060:7-14 each audit evidence selector ignores decoys independently',async()=>{
  const p=await view('ledger_payment_allocation_audit_issues'),f=auditFixture(),[payment,allocation]=f.audit_log!.rows as [Row,Row];
  const paymentOnly=replaceRows(f,'audit_log',[payment]);
  for(const [col,val,anchor] of [['entity','families',"a.entity='payments' AND "],['entity_id','other','a.entity_id=p.id AND '],['action','update'," AND a.action='create'"]] as const){
    const rows=replaceRows(paymentOnly,'audit_log',[{...payment,[col]:val}]);
    await auditProbe(p,rows,rm(anchor,col==='action'?0:undefined),false);
  }
  const jsonPayment="json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$.payment_id')=p.id";
  for(const [col,val,anchor] of [['entity','families',"a.entity='payment_allocations' AND "],['action','update',"a.action='create' AND "],['after_json',JSON.stringify({...JSON.parse(String(allocation.after_json)),payment_id:'other'}),jsonPayment]] as const){
    const wrong={...allocation,[col]:val};
    // For scope only, a decoy is the sole purported allocation evidence.
    const scope=replaceRows(f,'audit_log',[wrong]);
    const mutation=col==='after_json'?swap(anchor,'1',0):rm(anchor,col==='action'?0:0);
    await auditProbe(p,scope,mutation,false);
    // For count and matching filters, valid original evidence exists plus a decoy.
    const decoy={...wrong,entity_id:'extra'},withDecoy=replaceRows(f,'audit_log',[payment,allocation,decoy]);
    const countMutation=col==='after_json'?swap(anchor,'1',1):rm(anchor,1);
    const matchMutation=col==='after_json'?swap(anchor,'1',2):rm(anchor,2);
    await auditProbe(p,withDecoy,countMutation,false);
    await auditProbe(p,withDecoy,matchMutation,false);
  }
  const invalidJson=replaceRows(f,'audit_log',[payment,allocation,{...allocation,entity_id:'malformed',after_json:'not json'}]);
  expect(await issueRows(p,invalidJson)).toEqual([]);
  // A valid audit row precedes the malformed decoy; count and matching scans
  // must still handle it. The scope EXISTS may short circuit on the payment row.
  const safe="CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END";
  for(const index of [1,2])await expect(issueRows(mutated(p,swap(safe,'a.after_json',index)),invalidJson)).rejects.toThrow(/malformed JSON/i);
  expect(await issueRows(p,invalidJson)).toEqual([]);
},120000);

it('M57/M59i month count range and source/lock correlation decoys (0057:7,13,19; 0059:30,32)',async()=>{
  for(const [name,key] of [['billing_expense_deferral_first_open','expense_date'],['billing_payroll_deferral_first_open','period_end'],['billing_ad_spend_deferral_first_open','day'],['billing_refund_deferral_period','original_date']] as const){
    const f=key==='original_date'?refundFixture():deferral(key),p=await when(name);
    const source=key==='day'?'(SELECT e.day FROM ad_spend_entries e WHERE e.id=candidate.id)':'candidate.'+key;
    const before=replaceRows(f,'ledger_effective_period_locks',[{period:'2025-12'},...f.ledger_effective_period_locks!.rows]);
    const after=replaceRows(f,'ledger_effective_period_locks',[...f.ledger_effective_period_locks!.rows,{period:'2026-04'}]);
    // 0084: a closed month before the original is ignored; a closed month after the target blocks (journal guard 0083 agrees).
    expect(await blocked(p,before)).toBe(false);
    await probe(p,after,swap("substr(candidate.posting_date,1,7) IS NOT (SELECT strftime","0 AND (SELECT strftime"),true);
    if(key==='original_date'){
      const decoy=replaceRows(f,'period_lock_actions',[{id:'decoy',period:'2026-02',version:9,action:'close'},...f.period_lock_actions!.rows]);
      await probe(p,decoy,rm(" WHERE a.period=substr(candidate.original_date,1,7)"),false);
    }
    if(key==='day'){
      const wrong=replaceRows(f,'ad_spend_entries',[{id:'other',day:'2027-04-01'},...f.ad_spend_entries!.rows]);
      // The scalar subquery is repeated in month arithmetic and lock counting.
      // Each individual correlation is checked against a deliberately first decoy.
      const anchor=' WHERE e.id=candidate.id';
      for(let i=0;i<p.split(anchor).length-1;i++)await probe(p,wrong,rm(anchor,i),false);
    }
  }
},120000);
it('M59j 0059:36-37,47-48 line parent and account/category join predicates',async()=>{
  for(const [name,activeMode] of [['billing_refund_deferral_lines',false],['billing_refund_active_journal',true]] as const){
    const f=activeMode?activeRefund():refundFixture(),p=await when(name);
    for(const index of [0,1]){
      const row=f.journal_lines!.rows[index]!,wrong=edit(f,'journal_lines',{entry_id:'other'},index);
      const filler={...row,account_id:'unrelated',category_version_id:null};
      const fixture=replaceRows(wrong,'journal_lines',[...wrong.journal_lines!.rows,filler]);
      await probe(p,fixture,activeMode?rm('l.entry_id=j.id AND ',index):swap('JOIN journal_lines l ON l.entry_id=candidate.journal_id','JOIN journal_lines l ON 1',index));
    }
    // Isolate the account join: the payment names the same wrong account so only a.id=l.account_id fails.
    await probe(p,edit(edit(f,'journal_lines',{account_id:'other'},0),'payments',{account_id:'other'}),swap('a.id=l.account_id','1'));
    await probe(p,edit(f,'financial_category_history',{category_id:'other'}),swap('c.id=h.category_id','1'));
    await probe(p,edit(f,'ledger_accounts',{id:'other'},1),rm('a.id=h.account_id AND '));
    if(!activeMode){
      for(const index of [0,1]){
        const wrong=edit(f,'journal_lines',index===0?{credit:99}:{debit:99},index);
        const extra={...f.refunds!.rows[0]!,id:'other',amount:99};
        const decoy=replaceRows(wrong,'refunds',[...f.refunds!.rows,extra]);
        await probe(p,decoy,rm('r.id=candidate.refund_id AND ',index));
      }
    }else{
      const missing=edit(f,'ledger_cairo_utc_offsets_v1',{start_utc:'2026-03-16T00:00:00.000Z'});
      await probe(p,missing,rm('candidate.created_at>=c.start_utc AND '));
      await probe(p,edit(f,'ledger_cairo_utc_offsets_v1',{end_utc:at}),rm(' AND candidate.created_at<c.end_utc'));
      await probe(p,edit(drop(f,'journal_entries'),'financial_source_types',{active:0}),rm(' AND active=1'),false);
      await probe(p,edit(drop(f,'journal_entries'),'financial_source_types',{code:'payment'}),rm("code='refund' AND "),false);
    }
  }
},120000);
