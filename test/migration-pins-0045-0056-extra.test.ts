// Follow-up to mig-pins-1: four isolated, fictional installed-constraint probes.
// Preserve existing tests and actual migration DDL; only disposable tables are written.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
type Scalar=string|number|null;
type Row=Record<string,Scalar>;
const prefix='mp2_',at='2026-03-15T12:00:00.000Z';
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
async function installed(name:string,type='trigger'){
 const row=await stmt('SELECT sql FROM sqlite_master WHERE name=?1 AND type=?2',name,type).first<{sql:string}>();
 if(!row?.sql)throw Error('missing installed '+type+' '+name);return row.sql;
}
const rename=(sql:string,map:Record<string,string>)=>Object.entries(map).reduce((s,[a,b])=>s.replace(new RegExp('\\b'+a+'\\b','g'),b),sql);
async function insert(table:string,row:Row){
 const keys=Object.keys(row);await run('INSERT INTO '+table+'('+keys.join(',')+') VALUES('+keys.map((_,i)=>'?'+(i+1)).join(',')+')',...keys.map(k=>row[k]));
}
async function snapshot(table:string){return (await stmt('SELECT * FROM '+table+' ORDER BY rowid').all()).results;}
async function reject(table:string,row:Row,error:RegExp){
 const before=await snapshot(table);
 await expect(insert(table,row),JSON.stringify(row)).rejects.toThrow(error);
 expect(await snapshot(table)).toEqual(before);
}
async function withTrigger(source:string,trigger:string,columns:string,fn:(table:string,ddl:string)=>Promise<void>){
 const table=prefix+source,ddl=await installed(trigger);
 await run('CREATE TABLE '+table+' ('+columns+')');
 try{await run(rename(ddl,{[source]:table,[trigger]:prefix+trigger}));await fn(table,ddl);}
 finally{await run('DROP TABLE '+table);}
}
// Expected allowlists are independent of the installed SQL. Exercise every
// additional string literal in that SQL as a rejected candidate, so even an
// unspecified extra allowlist literal cannot escape a finite fixed denylist.
function deniedReasons(ddl:string,allowed:readonly (string|null)[]){
 const literals=Array.from(ddl.matchAll(/'((?:[^']|'')*)'/g),m=>m[1]!.replace(/''/g,"'"));
 return [...new Set(['extra_reason','extra','other','demo_unknown','incorrect_calculation','late_expense','late_salary','late_ad_spend','late_restatement','platform_credit','platform_restatement',...literals])].filter(v=>!allowed.includes(v));
}
it('MP2-01 0054 cancelled expense rejects any extra reason',async()=>{
 const allowed=['correction','duplicate','expense_cancelled','retired_category'],err=/billing_expense_conflict/;
 await withTrigger('expense_history','billing_expense_reason_allowed','status TEXT,reason_code TEXT',async(table,ddl)=>{
  for(const reason_code of allowed)await insert(table,{status:'cancelled',reason_code});
  expect(await snapshot(table)).toEqual(allowed.map(reason_code=>({status:'cancelled',reason_code})));
  for(const reason_code of [...deniedReasons(ddl,allowed),null])await reject(table,{status:'cancelled',reason_code},err);
 });
});
it('MP2-02 0054 ad spend posting rejects any extra reason',async()=>{
 const allowed=[null,'late_restatement','late_ad_spend'],err=/billing_ad_spend_conflict/;
 await withTrigger('ad_spend_postings','billing_ad_spend_posting_reason_allowed','reason_code TEXT',async(table,ddl)=>{
  for(const reason_code of allowed)await insert(table,{reason_code});
  expect(await snapshot(table)).toEqual(allowed.map(reason_code=>({reason_code})));
  for(const reason_code of deniedReasons(ddl,allowed))await reject(table,{reason_code},err);
 });
});
it('MP2-03 0055 receipt-bound expense IDs accept exactly 26, reject 25/27; history suppresses invalid receipt references',async()=>{
 const id26='01ARZ3NDEKTSV4RRFFQ69G5FAV',ids=[id26.slice(0,-1),id26,id26+'A'],err=/billing_expense_conflict/;
 expect(ids.map(id=>id.length)).toEqual([25,26,27]);
 const columns='expense_id TEXT,version INTEGER,status TEXT,category_code TEXT,currency TEXT,amount INTEGER,expense_date TEXT,payee_label TEXT,description TEXT,receipt_ref TEXT';
 const draft=(expense_id:string)=>({expense_id,version:1,status:'draft',category_code:'demo_ops',currency:'USD',amount:100,expense_date:'2026-01-15',payee_label:'software_provider',description:'hosting_service',receipt_ref:'receipt_'+expense_id});
 // All IDs use the same valid alphabet/first digit and a matching reference;
 // only length differs. With no receipt, the length subcondition is not active.
 await withTrigger('expense_history','billing_expense_labels_allowed',columns,async table=>{
  await insert(table,draft(id26));
  expect(await snapshot(table)).toEqual([draft(id26)]);
  for(const id of [ids[0]!,ids[2]!])await reject(table,draft(id),err);
 });
 // Test the second length predicate independently on historical draft rows.
 // A legacy invalid-length receipt must be suppressed, not preserved.
 await withTrigger('expense_history','billing_expense_history_facts',columns,async table=>{
  for(const id of ids){
   const prior=draft(id),next={...prior,version:2,status:'cancelled'};
   await insert(table,prior);
   if(id===id26){await reject(table,{...next,receipt_ref:null},err);await insert(table,next);}
   else{await reject(table,next,err);await insert(table,{...next,receipt_ref:null});}
  }
  expect(await snapshot(table)).toEqual(ids.flatMap(id=>[draft(id),{...draft(id),version:2,status:'cancelled',receipt_ref:id===id26?'receipt_'+id:null}]));
 });
});
it('MP2-04 0053 UNIQUE payment_id independently rejects duplicate evidence',async()=>{
 const source='payment_posting_deferrals',table=prefix+source,parents=['payments','journal_entries','period_lock_actions'] as const;
 const map:Record<string,string>={[source]:table,...Object.fromEntries(parents.map(p=>[p,prefix+p]))},created:string[]=[];
 try{
  for(const parent of parents){await run('CREATE TABLE '+map[parent]+' (id TEXT PRIMARY KEY)');created.push(map[parent]!);}
  // Preserve all installed CHECK/PK/UNIQUE/FK declarations; no triggers copied,
  // because no_replace would otherwise mask loss of this UNIQUE constraint.
  await run(rename(await installed(source,'table'),map));created.push(table);
  for(const id of ['demo_payment_1','demo_payment_2'])await insert(map.payments!,{id});
  for(const id of ['demo_journal_1','demo_journal_2'])await insert(map.journal_entries!,{id});
  await insert(map.period_lock_actions!,{id:'demo_lock'});
  const first={id:'demo_deferral_1',payment_id:'demo_payment_1',journal_id:'demo_journal_1',original_date:'2026-01-15',posting_date:'2026-02-01',reason_code:'closed_period_late_receipt',period_lock_action_id:'demo_lock',created_at:at,created_by:'user:demo_admin'};
  await insert(table,first);
  const second={...first,id:'demo_deferral_2',journal_id:'demo_journal_2'};
  await reject(table,second,/UNIQUE constraint failed: mp2_payment_posting_deferrals\.payment_id/i);
  const valid={...second,payment_id:'demo_payment_2'};
  await insert(table,valid);expect(await snapshot(table)).toEqual([first,valid]);
 }finally{for(const t of created.reverse())await run('DROP TABLE '+t);}
});
