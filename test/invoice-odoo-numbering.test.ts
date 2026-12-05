// 0140: ترقيم بشكل أودو {journal}/{year}/{seq} — INV/2026/00001 للفواتير وRINV/2026/00001 للإشعارات الدائنة.
// التسلسل لكل (journal, سنة تاريخ الإصدار بتوقيت القاهرة) وبيتصفّر كل سنة؛ الرقم بيتاخد عند الإصدار بس، المسودات بلا رقم،
// الرجوع لمسودة بيحافظ على الرقم، وإعادة الإصدار في سنة مختلفة عن سنة الرقم ممنوعة برسالة واضحة. بيانات وهمية بالكامل.
// الميجريشن بيتحقق بإعادة تطبيق نصه على قاعدة مملوءة بمراجع قديمة بصيغة 0139 (INV-%08d) — لازم تتحول مع الحفاظ على قيمة التسلسل.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft,returnInvoiceToDraft } from '../src/modules/billing/invoice-lifecycle';
import { createCreditNote,confirmCreditNote } from '../src/modules/billing/credit-notes';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';

const admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'};
const ctxAt=(at:string,p:Principal=admin):Ctx=>{const now=new Date(at);return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:('user:'+(p as {userId:string}).userId) as never,now:()=>now})};};
const run=(sql:string,...a:unknown[])=>env.DB.prepare(sql).bind(...a).run();
const one=<T>(sql:string,...a:unknown[])=>env.DB.prepare(sql).bind(...a).first<T>();
let seq=0,booted=false;
const ref=async(t:string,id:string)=>(await one<{reference:string|null}>('SELECT reference FROM '+t+' WHERE id=?1',id))!.reference;

async function enable(code:string){const s=await one<{active:number;updated_at:string}>('SELECT active,updated_at FROM financial_source_types WHERE code=?1',code);if(s&&s.active===0)await setFinancialSourceActive(ctxAt('2026-01-01T00:00:00.000Z',owner),{source_type:code,active:true,expected_updated_at:s.updated_at});}
async function family(){return (await createCard('+121255508'+String(10+(seq++)))).family.id;}
async function fixture(f:string){
  const t=ulid(),c=ulid(),s=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake T','male',600,?2,?2)",t,'2026-01-01T00:00:00.000Z');
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)",c,f,'2026-01-01T00:00:00.000Z');
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",s,c,f,t,'2026-01-01T00:00:00.000Z');
  return {family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency:'USD',discount:{mode:'amount',value:100},lines:[{subscription_id:s,currency:'USD',amount:1000,discount:{mode:'amount',value:0}}]};
}
const issue=async(f:string,at:string)=>{const b=await fixture(f),d=await createInvoiceDraft(ctxAt(at),b as never),inv=await confirmInvoiceDraft(ctxAt(at),{draft_id:d.draft_id});return {draftId:d.draft_id,invoiceId:inv.invoice_id};};

it('issues INV/year/seq per Cairo year with annual reset, gives a reissue a new number, and keeps the number on the original invoice',async()=>{
  if(!booted){booted=true;await resetFamilies();await seedUsdEgpRate(env.DB);}
  await enable('invoice');await enable('journal_reversal');
  // إصداران في نفس يوم القاهرة: تسلسل متتابع بالصيغة الجديدة
  const a=await issue(await family(),'2026-12-03T10:00:00.000Z');
  expect(await ref('invoices',a.invoiceId)).toBe('INV/2026/00001');
  const b=await issue(await family(),'2026-12-03T11:00:00.000Z');
  expect(await ref('invoices',b.invoiceId)).toBe('INV/2026/00002');
  // ليلة رأس السنة بتوقيت القاهرة: 31 ديسمبر 22:30 UTC = 1 يناير 00:30 القاهرة → السنة الجديدة والتسلسل بيتصفّر
  const c=await issue(await family(),'2026-12-31T22:30:00.000Z');
  expect(await ref('invoices',c.invoiceId)).toBe('INV/2027/00001');
  // قرار محاسبي 4 Dec 2026: الرجوع لمسودة مبيورّثش الرقم — البديلة بلا رقم، والإصدار بيدّيها الرقم التالي من المسلسل.
  const retA=await returnInvoiceToDraft(ctxAt('2026-12-04T09:00:00.000Z'),{draft_id:a.draftId,reason_code:'correction'});
  expect(await ref('invoice_drafts',retA.draft_id!)).toBeNull();
  const a2=await confirmInvoiceDraft(ctxAt('2026-12-04T10:00:00.000Z'),{draft_id:retA.draft_id!});
  expect(await ref('invoices',a2.invoice_id)).toBe('INV/2026/00003'); // الرقم التالي، مش رقم الأصل
  expect(await ref('invoices',a.invoiceId)).toBe('INV/2026/00001');   // الأصل محفوظ برقمه كمرجع للنسخة الملغاة
  // إعادة إصدار تانية بتتأكد في سنة مختلفة: مفيش تعارض — الرقم من سنة الإصدار نفسها
  const retA2=await returnInvoiceToDraft(ctxAt('2026-12-05T09:00:00.000Z'),{draft_id:retA.draft_id!,reason_code:'correction'});
  expect(await ref('invoice_drafts',retA2.draft_id!)).toBeNull();
  const a3=await confirmInvoiceDraft(ctxAt('2027-01-02T10:00:00.000Z'),{draft_id:retA2.draft_id!});
  expect(await ref('invoices',a3.invoice_id)).toBe('INV/2027/00002');
  // المسلسل ما اتهدرش: الإصدار الجديد التالي في 2026 = 00004 (الأعلى + 1، مش الأحدث تاريخًا)
  const d=await issue(await family(),'2026-12-05T12:00:00.000Z');
  expect(await ref('invoices',d.invoiceId)).toBe('INV/2026/00004');
  // مفيش رقمين مستندين مختلفين بنفس الرقم في أي حالة
  const dupes=await env.DB.prepare("SELECT reference,COUNT(*) AS n FROM invoices WHERE reference IS NOT NULL GROUP BY reference HAVING COUNT(*)>1").all();
  expect(dupes.results).toEqual([]);
});

it('numbers confirmed credit notes on an independent RINV/year/seq sequence with its own annual reset',async()=>{
  if(!booted){booted=true;await resetFamilies();}
  await enable('invoice');await enable('journal_reversal');await enable('credit_note');
  const f1=await family(),inv1=await issue(f1,'2026-12-03T10:00:00.000Z');
  const f2=await family(),inv2=await issue(f2,'2026-12-31T22:30:00.000Z'); // القاهرة 2027
  // إشعار دائن في 2026 (مسودة بلا رقم، الرقم عند التأكيد)
  const n1=await createCreditNote(ctxAt('2026-12-06T10:00:00.000Z'),{invoice_id:inv1.invoiceId,amount:300,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});
  expect(await ref('credit_notes',n1.credit_note_id)).toBeNull();
  await confirmCreditNote(ctxAt('2026-12-06T11:00:00.000Z',owner),n1.credit_note_id);
  expect(await ref('credit_notes',n1.credit_note_id)).toBe('RINV/2026/00001');
  // إشعار تاني في نفس السنة
  const n2=await createCreditNote(ctxAt('2026-12-06T12:00:00.000Z'),{invoice_id:inv1.invoiceId,amount:100,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});
  await confirmCreditNote(ctxAt('2026-12-06T13:00:00.000Z',owner),n2.credit_note_id);
  expect(await ref('credit_notes',n2.credit_note_id)).toBe('RINV/2026/00002');
  // إشعار في 2027: تسلسل مستقل بيتصفّر — من غير ما يتأثر بتسلسل الفواتير ولا العكس
  const n3=await createCreditNote(ctxAt('2027-01-03T10:00:00.000Z'),{invoice_id:inv2.invoiceId,amount:50,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});
  await confirmCreditNote(ctxAt('2027-01-03T11:00:00.000Z',owner),n3.credit_note_id);
  expect(await ref('credit_notes',n3.credit_note_id)).toBe('RINV/2027/00001');
});

