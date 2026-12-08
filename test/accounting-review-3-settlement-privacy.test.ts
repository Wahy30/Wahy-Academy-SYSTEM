// Review 3 follow-up, fictional D1 data only. No production or policy changes.
// Money logic reviewed by ChatGPT only, not an independent human review.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,ctx,admin,owner,active,invoice,receipt,close,reopen,snapshot,stmt,run,rows,jan,mar,ulid,issues } from './support/accounting-review-2';
import { createCard,req } from './support/families-harness';
import { record } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { readPeriodCloseChecklist } from '../src/modules/billing/ledger-close-checklist';
import { readPeriodState } from '../src/modules/billing/ledger-periods';
import { redactAudit } from '../src/worker/audit-redaction';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
const at=jan.toISOString(),timeout=120000;
beforeAll(async()=>{await resetFamilies();await active('invoice','payment','payment_reversal');},timeout);
const family=async(phone:string)=>(await createCard(phone)).family.id;
// قرار ٧ ديسمبر ٢٠٢٦: البند بينتمي لفترة المستند (invoice_date) مش لفترة الترحيل — مستند الفاتورة هنا يناير.
const checklist=()=>readPeriodCloseChecklist(ctx(owner),{period:'2026-01',limit:100,after:null});
const settlement=(i:string)=>stmt('SELECT i.status,i.total,COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0) AS allocated FROM invoices i WHERE i.id=?1',i).first();

// R3-08 acceptance (0038_credit_settlement.sql:333-339; ledger-periods.ts:28-29):
// a fully settled invoice must be paid. Test-only drift to partial AND open independently
// produces invalid_source, disables the checklist and blocks both close paths atomically.
// Restore the correct synthetic status, and demonstrate a successful close.
it('R3-08 paid to partial or open drift is detected and blocks service and raw period close',async()=>{
  const f=await family('+12025550181'),i=(await invoice(f,'USD',false)).id;
  const p=await record(ctx(admin,env.DB,jan),{...receipt(f,i,1000),paid_at:at});
  expect(await settlement(i)).toEqual({status:'paid',total:1000,allocated:1000});expect(await issues()).toEqual([]);
  expect(await checklist()).toMatchObject({ready:true,can_close:true,issue_count:0});
  const pristine=await snapshot();
  for(const status of ['partial','open'] as const){
    await run('UPDATE invoices SET status=?2 WHERE id=?1',i,status);
    // كتابة برّه الـtx مبتلمسش updated_at ولا change_seq، فالبصمة مش بتتحرك — التست لازم يعيد الحساب بنفسه.
    await recomputeAll(env.DB);
    try{
      expect(await settlement(i)).toEqual({status,total:1000,allocated:1000});
      expect(await sourceIssues(env.DB,'invoice',i)).toContain('invalid_source');
      expect(await issues()).toEqual(expect.arrayContaining([expect.objectContaining({source_type:'invoice',source_id:i,issue:'invalid_source'})]));
      expect(await checklist()).toMatchObject({ready:false,can_close:false});
      const before=await snapshot();
      await expect(close('2026-01')).rejects.toMatchObject({code:'conflict',message:'ledger reconciliation required before close'});
      await expect(run("INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by) VALUES(?1,'2026-01',1,'close',?2,'user:u_owner')",ulid(),mar.toISOString())).rejects.toThrow(/ledger_reconciliation_conflict/);
      expect(await snapshot()).toEqual(before);expect(await readPeriodState(ctx(owner),'2026-01')).toMatchObject({locked:false,version:0});
    }finally{await run("UPDATE invoices SET status='paid' WHERE id=?1",i);}
    expect(await snapshot()).toEqual(pristine);expect(await issues()).toEqual([]);expect(await sourceIssues(env.DB,'payment',p.payment_id)).toEqual([]);
  }
  expect(await close('2026-03')).toMatchObject({locked:true,version:1});
  // 29 Nov 2026 closed-month rule: later tests post in January, which a closed March would block; reopen to isolate them.
  expect(await reopen('2026-03')).toMatchObject({locked:false,version:2});
},timeout);

// R3-09 acceptance (0038_credit_settlement.sql:333-355,407-415; 0060:5-17):
// a real, sealed reversal removes effective settlement, not the original allocation evidence.
// Authorized family erasure and separate default-field audit redaction must preserve original
// payment/allocation, reversal/receipt, journal and credit facts; reconciliation remains clean.
// Both supported reversal modes are tested, without attempting a new action on an erased card.
for(const mode of ['cash_correction','to_credit'] as const)it('R3-09 '+mode+' evidence and reconciliation survive family erasure',async()=>{
  const f=await family(mode==='cash_correction'?'+12025550182':'+12025550183'),i=(await invoice(f)).id;
  const p=await record(ctx(admin,env.DB,jan),{...receipt(f,i,1000),paid_at:at});
  expect(await settlement(i)).toEqual({status:'paid',total:1000,allocated:1000});expect(await issues()).toEqual([]);
  const r=await reversePayment(ctx(owner,env.DB,jan),{payment_id:p.payment_id,currency:'USD',mode,reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:crypto.randomUUID()});
  expect(await settlement(i)).toEqual({status:'open',total:1000,allocated:0});expect(await issues()).toEqual([]);
  const a=await stmt('SELECT id,amount,invoice_status_after FROM payment_allocations WHERE payment_id=?1',p.payment_id).first<{id:string;amount:number;invoice_status_after:string}>();
  if(!a)throw Error('missing allocation fixture');
  expect(a).toMatchObject({amount:1000,invoice_status_after:'paid'});
  const ar=await stmt('SELECT id,allocation_id,amount,currency FROM payment_allocation_reversals WHERE reversal_id=?1',r.payment_reversal_id).first<{id:string;allocation_id:string;amount:number;currency:string}>();
  if(!ar)throw Error('missing allocation reversal fixture');
  expect(ar).toMatchObject({allocation_id:a.id,amount:1000,currency:'USD'});
  expect(await stmt('SELECT id FROM payment_reversal_receipts WHERE id=?1',r.payment_reversal_id).first()).toEqual({id:r.payment_reversal_id});
  expect(r.credit_lot_id===null).toBe(mode==='cash_correction');
  const targets=[{entity:'payment_allocations',entityId:a.id},{entity:'payment_reversals',entityId:r.payment_reversal_id},{entity:'payment_allocation_reversals',entityId:ar.id},{entity:'payment_reversal_receipts',entityId:r.payment_reversal_id}];
  const proof=()=>Promise.all(targets.map(t=>stmt('SELECT id,actor,action,at,before_json,after_json FROM audit_log WHERE entity=?1 AND entity_id=?2 ORDER BY id',t.entity,t.entityId).all().then(x=>x.results)));
  const originalProof=await proof();expect(originalProof.every(x=>x.length===1)).toBe(true);
  expect(JSON.parse(String(originalProof[0]![0]!.after_json))).toMatchObject({payment_id:p.payment_id,invoice_id:i,amount:1000,currency:'USD',invoice_status_after:'paid'});
  expect(JSON.parse(String(originalProof[2]![0]!.after_json))).toMatchObject({reversal_id:r.payment_reversal_id,allocation_id:a.id,amount:1000,currency:'USD'});
  const facts=()=>Promise.all(['invoices','invoice_lines','invoice_issuances','invoice_drafts','invoice_draft_history','payments','payment_allocations','payment_reversals','payment_allocation_reversals','payment_reversal_receipts','credit_ledger','journal_entries','journal_lines'].map(rows));
  const original=await facts(),card=await stmt('SELECT updated_at FROM families WHERE id=?1',f).first<{updated_at:string}>();if(!card)throw Error('missing family fixture');
  const erased=await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:card.updated_at});expect(erased.status).toBe(200);
  expect(await stmt('SELECT parent_name,email,anonymized_at FROM families WHERE id=?1',f).first()).toMatchObject({parent_name:null,email:null,anonymized_at:expect.any(String)});
  expect(await proof()).toEqual(originalProof);expect(await facts()).toEqual(original);expect(await issues()).toEqual([]);
  // This is a separate infrastructure regression, not a new family-erasure targeting policy.
  await redactAudit(env.DB,{targets,reason:'erasure_request',actor:'user:u_admin',userId:'u_admin',now:mar});
  expect(await proof()).toEqual(originalProof);expect(await facts()).toEqual(original);expect(await settlement(i)).toEqual({status:'open',total:1000,allocated:0});
  expect(await stmt('SELECT source_id FROM ledger_payment_allocation_audit_issues WHERE source_id=?1',p.payment_id).first()).toBeNull();
  expect(await stmt('SELECT source_id FROM ledger_payment_reversal_issues WHERE source_id=?1',r.payment_reversal_id).first()).toBeNull();expect(await issues()).toEqual([]);
},timeout);
