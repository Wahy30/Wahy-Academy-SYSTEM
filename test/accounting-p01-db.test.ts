// P01 DML probes: immutable financial facts, fixed labels, internal references and deterministic legacy suppression.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { resetFamilies } from './support/families-harness';
const at='2026-01-15T12:00:00.000Z',day='2026-01-14',guard='billing_expense_labels_allowed';
const stmt=(s:string,...a:unknown[])=>env.DB.prepare(s).bind(...a);
const run=(s:string,...a:unknown[])=>stmt(s,...a).run();
const snap=()=>Promise.all(['expenses','expense_history','journal_entries','journal_lines','audit_log','events'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
const doc=(id:string)=>stmt("INSERT INTO expenses(id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,'user:u_admin')",id,crypto.randomUUID().replace(/-/g,'').repeat(2),at);
function row(id:string,v:number,status:'draft'|'cancelled',payee:string,description:string,receipt:string|null,amount=100){
 return stmt("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,receipt_ref,reason_code,created_at,created_by) VALUES(?1,?2,?3,?4,'software','USD',?5,?6,?7,?8,?9,?10,?11,'user:u_admin')",ulid(),id,v,status,amount,day,payee,description,receipt,status==='cancelled'?'correction':null,at);
}
async function historical(id:string){
 const db=env.DB,saved=await stmt("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1",guard).first<{sql:string}>();if(!saved?.sql)throw Error('missing P01 fixture guard');
 try{await db.batch([db.prepare('DROP TRIGGER '+guard),doc(id),row(id,1,'draft','Fake Person','fictional.person@example.test','2025550199'),db.prepare(saved.sql)]);}
 finally{if(!await stmt("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?1",guard).first())await run(saved.sql);}
}
it('P01 DB rejects unapproved labels and external receipt refs; only deterministic historical suppression may accompany transitions',async()=>{
 await resetFamilies();const id=ulid();
 for(const [payee,desc,receipt] of [['Fake Person','software_subscription',null],['software_provider','fictional.person@example.test',null],['software_provider','software_subscription','2025550199'],['software_provider','software_subscription','receipt_'+ulid()],['legacy_payee','legacy_description',null]] as const){
  const before=await snap();await expect(env.DB.batch([doc(id),row(id,1,'draft',payee,desc,receipt)])).rejects.toThrow(/billing_expense_conflict/);expect(await snap()).toEqual(before);
 }
 await env.DB.batch([doc(id),row(id,1,'draft','software_provider','software_subscription','receipt_'+id)]);
 const stable=await snap();await expect(row(id,2,'cancelled','software_provider','hosting_service','receipt_'+id).run()).rejects.toThrow(/billing_expense_conflict/);expect(await snap()).toEqual(stable);
 await row(id,2,'cancelled','software_provider','software_subscription','receipt_'+id).run();
 const old=ulid();await historical(old);const prior=await stmt('SELECT * FROM expense_history WHERE expense_id=?1 AND version=1',old).first();
 for(const [payee,description,receipt,amount] of [['Fake Person','fictional.person@example.test','2025550199',100],['software_provider','software_subscription',null,100],['legacy_payee','legacy_description',null,101]] as const){
  const before=await snap();await expect(row(old,2,'cancelled',payee,description,receipt,amount).run()).rejects.toThrow(/billing_expense_conflict/);expect(await snap()).toEqual(before);
 }
 await row(old,2,'cancelled','legacy_payee','legacy_description',null).run();
 expect(await stmt('SELECT * FROM expense_history WHERE expense_id=?1 AND version=1',old).first()).toEqual(prior);
 expect(await stmt('SELECT amount,currency,payee_label,description,receipt_ref FROM expense_history WHERE expense_id=?1 AND version=2',old).first()).toEqual({amount:100,currency:'USD',payee_label:'legacy_payee',description:'legacy_description',receipt_ref:null});
},120000);
