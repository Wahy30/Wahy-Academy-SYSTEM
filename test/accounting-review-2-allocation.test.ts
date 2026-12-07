// R2-05: A06 policy probe, real local D1 writes only. No guard disabled.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,ctx,active,invoice,receipt,close,snapshot,stmt,journal,issues } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
let v:ReturnType<typeof receipt>,r:Awaited<ReturnType<typeof record>>,i1:string,i2:string;
beforeAll(async()=>{
 await resetFamilies();await active('invoice','payment');const a=await invoice(),b=await invoice(a.f,'USD',true,'2026-02-01','2026-03-01');i1=a.id;i2=b.id;
 await close('2026-01');v={...receipt(a.f,i1,300),allocations:[{invoice_id:i1,amount:100},{invoice_id:i2,amount:200}]};r=await record(ctx(),v);
 expect(await journal('payment',r.payment_id)).toMatchObject({posting_date:'2026-02-01'});expect(await record(ctx(),v)).toEqual(r);expect(await issues()).toEqual([]);
},120000);
it('R2-05 A06: compensated allocation drift must not silently change exact replay',async()=>{
 const before=await snapshot(),proof=await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',r.payment_id).first();
 try{await env.DB.batch([stmt('UPDATE payment_allocations SET amount=120 WHERE payment_id=?1 AND invoice_id=?2',r.payment_id,i1),stmt('UPDATE payment_allocations SET amount=180 WHERE payment_id=?1 AND invoice_id=?2',r.payment_id,i2)]);}
 catch(e){if(!/billing_(allocation|credit|payment_deferral)_immutable/.test(String(e)))throw e;expect(await snapshot()).toEqual(before);return;}
 expect(await stmt('SELECT SUM(amount) AS amount FROM payment_allocations WHERE payment_id=?1',r.payment_id).first()).toEqual({amount:300});
 expect(await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',r.payment_id).first()).toEqual(proof);
 // التعديل ده برّه الـtx (زي سكربت أو مايجريشن)، فالجدول المشتق مبيتحرّكش لوحده: القراءة مبقتش بتعيد
 // الحساب (قرار الأب ٧ ديسمبر ٢٠٢٦)، فالإعادة بقت فعل صريح أو cron. هنا بنعملها بالظبط زي الفعل الصريح.
 await recomputeAll(env.DB);
 const detected=await sourceIssues(env.DB,'payment',r.payment_id),all=await issues();
 expect(detected).toContain('invalid_source');expect(all).toContainEqual({source_type:'payment',source_id:r.payment_id,issue:'invalid_source',document_ref:'PAY/2026/00001',document_day:'2026-01-31',journal_posting_date:'2026-02-01'});
 // Detection is not enough if exact replay still returns the altered allocation facts.
 const after=await snapshot();let replay:Awaited<ReturnType<typeof record>>|null=null;
 try{replay=await record(ctx(),v);}catch(e){expect(e).toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(after);return;}
 expect(await snapshot()).toEqual(after);expect(replay,'A06: changed allocation replay must reject').toBeNull();
},120000);
