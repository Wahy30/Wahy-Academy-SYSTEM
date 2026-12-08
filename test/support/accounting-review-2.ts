// Isolated fictional accounting-review-2 fixtures. No production data or production code changes.
import { env } from 'cloudflare:test';
import { expect } from 'vitest';
import type { Principal } from '../../src/contracts/api';
import type { Currency } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { def } from '../../src/modules/billing/module';
import { type Ctx } from '../../src/modules/billing/service';
import { createInvoiceDraft } from '../../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../../src/modules/billing/invoice-lifecycle';
import { issueInvoice } from '../../src/modules/billing/invoice-issuance';
import { setFinancialSourceActive } from '../../src/modules/billing/ledger-catalog';
import { backfillLedgerSource,reconcileLedger } from '../../src/modules/billing/ledger-reconciliation';
import { recomputeAll } from '../../src/modules/billing/reconciliation-issues-store';
import { changePeriodLock } from '../../src/modules/billing/ledger-periods';
import { ulid } from '../../src/shared/ulid';
import { createCard,resetFamilies } from './families-harness';
export {env,expect,ulid,resetFamilies};
export const jan=new Date('2026-01-15T12:00:00.000Z'),mar=new Date('2026-03-10T12:00:00.000Z'),apr=new Date('2026-03-31T22:30:00.000Z'),late='2026-01-31T21:30:00.000Z';
export const admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'},owner2:Principal={kind:'user',userId:'u_owner2',role:'owner'};
export function ctx(p:Principal=admin,db=env.DB,now=mar):Ctx{return {db,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};}
export const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
export const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
export const rows=async(table:string)=>(await stmt('SELECT * FROM '+table+' ORDER BY id').all()).results;
export const snapshot=()=>Promise.all(['invoices','invoice_issuances','invoice_lines','invoice_drafts','invoice_draft_history','payments','payment_allocations','payment_posting_deferrals','refund_approvals','refunds','refund_posting_deferrals','credit_notes','credit_note_history','credit_ledger','expense_history','expenses','expense_payments','payroll_history','payroll_documents','payroll_payments','ad_spend_postings','ad_spend_entries','journal_entries','journal_lines','period_lock_actions','audit_log','events'].map(rows));
export async function active(...types:string[]){for(const source_type of types){const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source '+source_type);if(!s.active)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});}}
export async function teacher(){const id=ulid();await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake review teacher','male',600,?2,?2)",id,jan.toISOString());return id;}
export async function invoice(f?:string,currency:Currency='USD',managed=true,start='2026-01-01',end='2026-02-01',postLegacy=true){
 const family_id=f??(await createCard('+12025550196')).family.id,t=await teacher(),child=ulid(),sub=ulid(),at=jan.toISOString();
 await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake review child',?3,?3)",child,family_id,at);
 await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,?5,'2026-01-01','Africa/Cairo',?6,?6)",sub,child,family_id,t,currency,at);
 const header={family_id,period_start:start,period_end:end,due_date:start,currency},c=()=>ctx(admin,env.DB,jan),discount={mode:'amount',value:0};
 let id:string;
 if(managed){const d=await createInvoiceDraft(c(),{...header,discount,lines:[{subscription_id:sub,currency,amount:1000,discount}]});id=(await confirmInvoiceDraft(c(),{draft_id:d.draft_id})).invoice_id;}
 else{const d=await issueInvoice(c(),{...header,subtotal:1000,discount_total:0,total:1000,idempotency_key:crypto.randomUUID(),lines:[{subscription_id:sub,currency,amount:1000,discount_amount:0}]});id=d.invoice_id;if(postLegacy)await backfillLedgerSource(c(),{source_type:'invoice',source_id:id});}
 return {f:family_id,id};
}
export const receipt=(f:string,id:string,amount=100,currency:Currency='USD')=>({family_id:f,amount,currency,paid_at:late,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:id,amount}]});
export const close=(period:string,now=mar)=>changePeriodLock(ctx(owner,env.DB,now),{period,action:'close',expected_version:0,expected_locked:false});
export const reopen=(period:string)=>changePeriodLock(ctx(owner),{period,action:'reopen',expected_version:1,expected_locked:true});
/** قرار الأب ٧ ديسمبر ٢٠٢٦: القراءة مبقتش بتعيد الحساب. الفيكستشر بيكتب برّه المعاملة (SQL مباشر)،
 *  فالهيلبر بيعمل الفعل الصريح قبل القراءة — نفس اللي بيعمله الـcron والمالك. */
export const issues=async()=>{await recomputeAll(env.DB);return (await reconcileLedger(ctx(owner),{limit:100,after:null})).issues;};
export async function journal(type:string,id:string){const j=await stmt("SELECT id,posting_date,currency,status FROM journal_entries WHERE source_type=?1 AND source_id=?2",type,id).first<{id:string;posting_date:string;currency:Currency;status:string}>();if(!j)throw Error('missing journal '+type);return j;}
export async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
export function competingBatch(winner:()=>Promise<void>){const db=env.DB,proxy=Object.create(db) as D1Database;proxy.prepare=db.prepare.bind(db);proxy.batch=async <R=unknown>(statements:D1PreparedStatement[]):Promise<D1Result<R>[]>=>{await winner();return db.batch<R>(statements);};return proxy;}
export async function refundGate(){await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),'finance.refunds_enabled','true',mar.toISOString());}
