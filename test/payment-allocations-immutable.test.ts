// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional local D1. Use existing billing fixture and normal recording service.
import { it } from 'vitest';
import { env,expect,resetFamilies,ctx,admin,jan,invoice,receipt,stmt } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';

it('0064 keeps recorded allocations append-only and preserves exact payment replay',async()=>{
  await resetFamilies();
  const {f,id}=await invoice(undefined,'USD',false,'2026-01-01','2026-02-01',false);
  const input={...receipt(f,id,100),paid_at:jan.toISOString()}, payment=await record(ctx(admin,env.DB,jan),input);
  const row=()=>stmt('SELECT * FROM payment_allocations WHERE payment_id=?1',payment.payment_id).first<{id:string;amount:number;invoice_id:string}>();
  const before=(await row())!;
  expect(before).toMatchObject({amount:100,invoice_id:id});
  await expect(stmt('UPDATE payment_allocations SET amount=101 WHERE id=?1',before.id).run()).rejects.toThrow(/billing_allocation_immutable/);
  await expect(stmt('DELETE FROM payment_allocations WHERE id=?1',before.id).run()).rejects.toThrow(/billing_allocation_immutable/);
  await expect(stmt('INSERT OR REPLACE INTO payment_allocations SELECT * FROM payment_allocations WHERE id=?1',before.id).run()).rejects.toThrow(/billing_allocation_immutable/);
  expect(await row()).toEqual(before);
  expect(await record(ctx(admin,env.DB,jan),input)).toEqual(payment);
  const second=await record(ctx(admin,env.DB,jan),{...receipt(f,id,50),paid_at:jan.toISOString()});
  expect(second.payment_id).not.toBe(payment.payment_id);expect(await row()).toEqual(before);
},120000);
