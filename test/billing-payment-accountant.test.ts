// بوابة كتابة الدفعة (قرار ٧ ديسمبر ٢٠٢٦): المحاسب بيسجّل الدفعة والدفتر شغال — قبل كده كان بياخد 403 من ledgerAuth
// اللي بتشترط owner/admin. المبيعات لسه ممنوعة. بيانات محلية وهمية على D1.
import { beforeAll,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { expect,resetFamilies,ctx,active,invoice,receipt,stmt } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { record } from '../src/modules/billing/service';
const accountant:Principal={kind:'user',userId:'u_accountant',role:'accountant'};
const sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
const timeout=120000;
beforeAll(async()=>{await resetFamilies();},timeout);
it('المحاسب بيسجّل الدفعة بقيد مرحّل، والمبيعات بتترفض',async()=>{
  await active('invoice','payment');
  const f=(await createCard('+12025550197')).family.id,i=(await invoice(f,'USD')).id;
  const p=await record(ctx(accountant),receipt(f,i,100));
  expect(await stmt("SELECT status FROM journal_entries WHERE source_type='payment' AND source_id=?1",p.payment_id).first()).toMatchObject({status:'posted'});
  await expect(record(ctx(sales),receipt(f,i,100))).rejects.toMatchObject({code:'forbidden',reasonCode:'not_permitted'});
},timeout);
