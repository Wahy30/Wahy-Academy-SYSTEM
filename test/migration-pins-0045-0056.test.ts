// 0045–0056 follow-up to R3-17/R3-19 and the direct accounting tests.
// Existing inventory: docs/ACCOUNTING-CONSTRAINT-COVERAGE.md, rows 0045–0056.
// 0045 known-source trigger; 0046 dependency insert/finalize; 0047/0048 allocation
// immutability; 0049 draft date; 0050 cap; 0051 six Cairo date triggers; 0052
// money/no-replace; 0053 five CHECKs, PK + two UNIQUEs, nine triggers; 0054 four
// reasons; 0055 two metadata triggers; 0056 attribution: already covered at the
// named-constraint level. R3-17k/R3-19 intentionally remove REFERENCES: the three
// 0053 FKs need independent enforcement pins. Add remaining explicit operand gaps
// from the inventory, not a claim of exhaustive SQL edit coverage.
// Installed DDL/trigger copies on disposable fictional tables; no real table or
// trigger is modified, no financial service is called, and no live data is used.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
type Scalar=string|number|null;
type Row=Record<string,Scalar>;
const at='2026-03-15T12:00:00.000Z',actor='user:demo_admin';
const run=(s:string,...a:unknown[])=>env.DB.prepare(s).bind(...a).run();
const first=(s:string,...a:unknown[])=>env.DB.prepare(s).bind(...a).first();
async function installed(name:string,type='trigger'){
 const row=await env.DB.prepare('SELECT sql FROM sqlite_master WHERE name=?1 AND type=?2').bind(name,type).first<{sql:string}>();
 if(!row?.sql)throw Error('missing installed '+type+' '+name);return row.sql;
}
const names=(s:string,map:Record<string,string>)=>Object.entries(map).reduce((v,[a,b])=>v.replace(new RegExp('\\b'+a+'\\b','g'),b),s);
const prefix='mp4556_';
async function insert(table:string,row:Row){
 const keys=Object.keys(row);await run('INSERT INTO '+table+'('+keys.join(',')+') VALUES('+keys.map((_,i)=>'?'+(i+1)).join(',')+')',...keys.map(k=>row[k]));
}
async function count(table:string){return (await env.DB.prepare('SELECT COUNT(*) AS n FROM '+table).first<{n:number}>())!.n;}
async function probe(table:string,row:Row,allowed:boolean,error:RegExp){
 const before=await count(table);
 if(allowed){await insert(table,row);expect(await count(table)).toBe(before+1);}
 else{await expect(insert(table,row),JSON.stringify(row)).rejects.toThrow(error);expect(await count(table)).toBe(before);}
}
async function disposable(schema:Record<string,string>,fn:(map:Record<string,string>)=>Promise<void>){
 const map=Object.fromEntries(Object.keys(schema).map(k=>[k,prefix+k])),created:string[]=[];
 try{for(const [k,ddl] of Object.entries(schema)){await run('CREATE TABLE '+map[k]+' ('+ddl+')');created.push(map[k]!);}await fn(map);}
 finally{for(const t of created.reverse())await run('DROP TABLE '+t);}
}
async function attach(trigger:string,map:Record<string,string>){await run(names(await installed(trigger),{...map,[trigger]:prefix+trigger}));}
const conflict=(kind:string)=>new RegExp('billing_'+kind+'_conflict');

// Keep the actual full 0053 table CHECK/PK/UNIQUE/FK declarations; remap only
// parent/child identifiers. No triggers here: they otherwise mask orphan errors.
for(const [column,parent] of [['payment_id','payments'],['journal_id','journal_entries'],['period_lock_action_id','period_lock_actions']] as const){
 it('MP-FK '+column+' 0053 REFERENCES '+parent+'(id) rejects orphan and accepts valid parent',async()=>{
  await disposable({payments:'id TEXT PRIMARY KEY',journal_entries:'id TEXT PRIMARY KEY',period_lock_actions:'id TEXT PRIMARY KEY'},async map=>{
   const source='payment_posting_deferrals',table=prefix+source,ddl=names(await installed(source,'table'),{...map,[source]:table});
   await run(ddl);
   try{
    const good={id:'demo_deferral',payment_id:'demo_payment',journal_id:'demo_journal',original_date:'2026-01-15',posting_date:'2026-02-01',reason_code:'closed_period_late_receipt',period_lock_action_id:'demo_lock',created_at:at,created_by:actor};
    await insert(map.payments!,{id:good.payment_id});await insert(map.journal_entries!,{id:good.journal_id});await insert(map.period_lock_actions!,{id:good.period_lock_action_id});
    await probe(table,{...good,[column]:'demo_missing'},false,/FOREIGN KEY constraint failed/i);
    await probe(table,good,true,/FOREIGN KEY constraint failed/i);
    await expect(run('DELETE FROM '+map[parent]+' WHERE id=?1',good[column])).rejects.toThrow(/FOREIGN KEY constraint failed/i);
    expect(await first('SELECT * FROM '+table)).toEqual(good);
    if(column==='period_lock_action_id'){
     // Nullable lock-action FK supports original legacy period-lock evidence.
     await run('UPDATE '+table+' SET period_lock_action_id=NULL WHERE id=?1',good.id);
     expect(await first('SELECT period_lock_action_id FROM '+table)).toEqual({period_lock_action_id:null});
    }
   }finally{await run('DROP TABLE '+table);}
  });
 });
}

it('MP-45 0045 ledger_journal_known_source_once pins each known source literal',async()=>{
 await disposable({journal_entries:'id TEXT PRIMARY KEY,source_type TEXT,source_id TEXT,posting_kind TEXT'},async m=>{
  await attach('ledger_journal_known_source_once',m);const t=m.journal_entries!;
  const known=['invoice','payment','refund','credit_note','credit_application','payment_reversal','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','journal_reversal'];
  for(const source_type of known){
   const row={id:source_type+'_1',source_type,source_id:'demo_same',posting_kind:'first'};
   await probe(t,row,true,/ledger_duplicate/);
   await probe(t,{...row,id:source_type+'_2',posting_kind:'different'},false,/ledger_duplicate/);
   await probe(t,{...row,id:source_type+'_3',source_id:'demo_other'},true,/ledger_duplicate/);
  }
  // Custom source retains tuple semantics; the 0045 trigger itself does not block it.
  const custom={id:'custom_1',source_type:'demo_custom',source_id:'demo_same',posting_kind:'first'};
  await probe(t,custom,true,/ledger_duplicate/);await probe(t,{...custom,id:'custom_2',posting_kind:'different'},true,/ledger_duplicate/);
 });
});

it('MP-50 0050 billing_issuance_discount_cap pins exact settings selectors and integral numeric boundaries',async()=>{
 await disposable({invoice_issuances:'invoice_id TEXT,created_by TEXT',invoices:'id TEXT,created_by TEXT,deleted_at TEXT,subtotal INTEGER,discount_total INTEGER',users:'id TEXT,role TEXT,active INTEGER,deleted_at TEXT',settings:'key TEXT,value_json TEXT,deleted_at TEXT'},async m=>{
  await attach('billing_issuance_discount_cap',m);const t=m.invoice_issuances!,err=/billing_issuance_conflict/;
  const candidate={invoice_id:'demo_i',created_by:actor},standard='finance.invoice_discount_cap_bps',owner='finance.invoice_discount_owner_cap_bps';
  await insert(m.invoices!,{id:candidate.invoice_id,created_by:actor,deleted_at:null,subtotal:10009,discount_total:2001});
  await insert(m.users!,{id:'demo_admin',role:'admin',active:1,deleted_at:null});
  // Near-key decoys must not be mistaken for either live policy key.
  await insert(m.settings!,{key:standard+'_decoy',value_json:'0',deleted_at:null});
  await insert(m.settings!,{key:owner+'_decoy',value_json:'false',deleted_at:null});
  await probe(t,candidate,true,err);
  await insert(m.settings!,{key:standard,value_json:'2000.0',deleted_at:null});
  await probe(t,candidate,true,err); // integral JSON real allowed
  const set=(key:string,value:string)=>run('UPDATE '+m.settings+' SET value_json=?2 WHERE key=?1',key,value);
  const discount=(n:number)=>run('UPDATE '+m.invoices+' SET discount_total=?1',n);
  await discount(2002);await probe(t,candidate,false,err);
  await set(standard,'0');await discount(0);await probe(t,candidate,true,err);
  await discount(1);await probe(t,candidate,false,err);
  await set(standard,'10000');await discount(10008);await probe(t,candidate,true,err);
  await set(standard,'9999');await probe(t,candidate,false,err);
  await set(standard,'2000.5');await discount(0);await probe(t,candidate,false,err);
  await set(standard,'2000');await insert(m.settings!,{key:owner,value_json:'10000.0',deleted_at:null});
  await run("UPDATE "+m.users+" SET role='owner'");await discount(10008);await probe(t,candidate,true,err);
  await set(owner,'9999');await probe(t,candidate,false,err);
  await set(owner,'0');await discount(0);await probe(t,candidate,true,err);await discount(1);await probe(t,candidate,false,err);
  await set(owner,'10000');await set(standard,'false');await probe(t,candidate,false,err); // invalid unused cap
 });
});

it('MP-53-period 0053 billing_payment_deferral_period independently rejects 121 months, permits 1 and 120',async()=>{
 await disposable({payment_posting_deferrals:'id TEXT,original_date TEXT,posting_date TEXT,created_at TEXT,period_lock_action_id TEXT',period_lock_actions:'id TEXT,period TEXT,version INTEGER',ledger_effective_period_locks:'period TEXT PRIMARY KEY'},async m=>{
  await attach('billing_payment_deferral_period',m);
  const t=m.payment_posting_deferrals!,locks=m.ledger_effective_period_locks!,err=/billing_payment_deferral_conflict/;
  // Actual 0049 calendar retained. Every prior month is locked; target is open,
  // latest original action matches, and posting date is not in the future.
  const month=(n:number)=>String(2026+Math.floor(n/12))+'-'+String(n%12+1).padStart(2,'0');
  const candidate={id:'demo_d',original_date:'2026-01-15',posting_date:'2026-02-01',created_at:'2036-03-15T12:00:00.000Z',period_lock_action_id:'demo_lock'};
  await insert(m.period_lock_actions!,{id:'demo_lock',period:'2026-01',version:1});
  await insert(locks,{period:month(0)});await probe(t,candidate,true,err);
  for(let start=1;start<120;start+=20)await env.DB.batch(Array.from({length:Math.min(20,120-start)},(_,i)=>env.DB.prepare('INSERT INTO '+locks+'(period) VALUES(?1)').bind(month(start+i))));
  await probe(t,{...candidate,id:'demo_120',posting_date:month(120)+'-01'},true,err);
  await insert(locks,{period:month(120)});
  await probe(t,{...candidate,id:'demo_121',posting_date:month(121)+'-01'},false,err);
  // Zero distance with all other period conditions neutral: lower bound is
  // independently enforced by 0053 posting_date CHECK in R3-19c as well.
  await run('DELETE FROM '+locks);
  await probe(t,{...candidate,id:'demo_0',posting_date:'2026-01-01'},false,err);
 });
});

it('MP-53-lines 0053 billing_payment_deferral_lines rejects decoy matching accounts and other-journal lines',async()=>{
 await disposable({payment_posting_deferrals:'payment_id TEXT,journal_id TEXT',payments:'id TEXT,currency TEXT,amount INTEGER',journal_lines:'id TEXT,entry_id TEXT,account_id TEXT,currency TEXT,category_version_id TEXT,reverses_line_id TEXT,debit INTEGER,credit INTEGER',ledger_accounts:'id TEXT,code TEXT,account_type TEXT'},async m=>{
  await attach('billing_payment_deferral_lines',m);
  const t=m.payment_posting_deferrals!,err=/billing_payment_deferral_conflict/,candidate={payment_id:'p',journal_id:'j'};
  await insert(m.payments!,{id:'p',currency:'USD',amount:100});
  for(const [id,code] of [['cash','cash'],['recv','receivable'],['other','other']])await insert(m.ledger_accounts!,{id:id!,code:code!,account_type:'asset'});
  const cash={id:'c',entry_id:'j',account_id:'cash',currency:'USD',category_version_id:null,reverses_line_id:null,debit:100,credit:0},recv={...cash,id:'r',account_id:'recv',debit:0,credit:100};
  await insert(m.journal_lines!,cash);await insert(m.journal_lines!,recv);await probe(t,candidate,true,err);
  for(const [line,validAccount] of [[cash,'cash'],[recv,'recv']] as const){
   // Both lines remain in j, so the line-count guard cannot mask a bad join.
   // Matching account row and matching line on a different journal both exist.
   await run('UPDATE '+m.journal_lines+" SET account_id='other' WHERE id=?1",line.id);
   await insert(m.journal_lines!,{...line,id:'decoy',entry_id:'another_journal'});
   await probe(t,candidate,false,err);
   await run("DELETE FROM "+m.journal_lines+" WHERE id='decoy'");
   await run('UPDATE '+m.journal_lines+' SET account_id=?2 WHERE id=?1',line.id,validAccount);
   await probe(t,candidate,true,err);
  }
 });
});

for(const [kind,extra,late] of [['expense','expense_cancelled','late_expense'],['payroll','incorrect_calculation','late_salary']] as const){
 it('MP-54 '+kind+' reason_allowed pins all allowed literals and operation-specific exclusions',async()=>{
  const source=kind+'_history',err=conflict(kind);
  await disposable({[source]:'status TEXT,reason_code TEXT'},async m=>{
   await attach('billing_'+kind+'_reason_allowed',m);const t=m[source]!;
   const allow:Record<string,Scalar[]>={draft:[null],cancelled:['correction','duplicate',extra,'retired_category'],voided:['correction','duplicate',extra],confirmed:[null,late]};
   const universe:Scalar[]=[null,'correction','duplicate','expense_cancelled','incorrect_calculation','retired_category','late_expense','late_salary','late_ad_spend','demo_unknown'];
   for(const [status,allowed] of Object.entries(allow))for(const reason_code of universe)await probe(t,{status,reason_code},allowed.includes(reason_code),err);
  });
 });
}

it('MP-54-ad 0054 billing_ad_spend_entry_reason_allowed pins manual adjustment reason literals',async()=>{
 await disposable({ad_spend_entries:'kind TEXT,source TEXT,reason_code TEXT'},async m=>{
  await attach('billing_ad_spend_entry_reason_allowed',m);
  const t=m.ad_spend_entries!,err=/billing_ad_spend_conflict/,reasons=[null,'correction','recording_error','platform_credit','platform_restatement','demo_unknown'];
  for(const source of ['manual','api'])for(const kind of ['base','adjustment'])for(const reason_code of reasons){
   const allowed=kind==='base'?reason_code===null:source==='manual'?['correction','recording_error','platform_credit'].some(r=>r===reason_code):reason_code==='platform_restatement';
   await probe(t,{kind,source,reason_code},allowed,err);
  }
 });
});

const payees=['software_provider','advertising_platform','marketing_provider','training_provider','telecom_provider','financial_provider','government_entity','operational_supplier','charity_organization'];
const descriptions=['software_subscription','hosting_service','advertising_cost','content_production','design_service','training_cost','communication_cost','transaction_fees','tax_payment','equipment_purchase','operational_service','charitable_expense'];
const expenseFields='expense_id TEXT,version INTEGER,status TEXT,category_code TEXT,currency TEXT,amount INTEGER,expense_date TEXT,payee_label TEXT,description TEXT,receipt_ref TEXT';
const expenseId='01ARZ3NDEKTSV4RRFFQ69G5FAV';
const expense={expense_id:expenseId,version:1,status:'draft',category_code:'demo_ops',currency:'USD',amount:100,expense_date:'2026-01-15',payee_label:'software_provider',description:'hosting_service',receipt_ref:'receipt_'+expenseId};
it('MP-55-labels 0055 billing_expense_labels_allowed accepts every controlled label independently',async()=>{
 await disposable({expense_history:expenseFields},async m=>{
  await attach('billing_expense_labels_allowed',m);const t=m.expense_history!,err=/billing_expense_conflict/;
  for(const payee_label of payees)await probe(t,{...expense,payee_label},true,err);
  for(const description of descriptions)await probe(t,{...expense,description},true,err);
  await probe(t,{...expense,payee_label:'demo_unknown'},false,err);await probe(t,{...expense,description:'demo_unknown'},false,err);
  await probe(t,{...expense,receipt_ref:null},true,err);
 });
});
it('MP-55-history 0055 billing_expense_history_facts preserves each controlled historical label, suppresses only unknown metadata',async()=>{
 await disposable({expense_history:expenseFields},async m=>{
  await attach('billing_expense_history_facts',m);const t=m.expense_history!,err=/billing_expense_conflict/;
  const pair=async(patch:Row,wrong:Row)=>{
   await run('DELETE FROM '+t);const prior={...expense,...patch},next={...prior,version:2,status:'cancelled'};
   await insert(t,prior);await probe(t,{...next,...wrong},false,err);await probe(t,next,true,err);
  };
  for(const payee_label of payees)await pair({payee_label},{payee_label:'legacy_payee'});
  for(const description of descriptions)await pair({description},{description:'legacy_description'});
  await run('DELETE FROM '+t);
  await insert(t,{...expense,payee_label:'demo_old',description:'demo_old',receipt_ref:'demo_old'});
  const suppressed={...expense,version:2,status:'cancelled',payee_label:'legacy_payee',description:'legacy_description',receipt_ref:null};
  await probe(t,{...suppressed,payee_label:'demo_old'},false,err);await probe(t,{...suppressed,description:'demo_old'},false,err);await probe(t,{...suppressed,receipt_ref:'demo_old'},false,err);
  await probe(t,suppressed,true,err);
 });
});
