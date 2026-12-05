// 0140: تحقق الميجريشن نفسه — بيتحقق بإعادة تطبيق نصه على قاعدة مملوءة بمراجع قديمة بصيغة 0139 (INV-%08d)
// وإشعار دائن بلا مرجع (محاكاة الحالة قبل الميجريشن) — لازم يتحولوا مع الحفاظ على قيمة التسلسل والسنة من تاريخ الإصدار.
// ملف مستقل عشان قاعدة معزولة: الترقيم القديم المُحاكى (00001/00002) ميختلطش بأرقام اختبارات الترقيم الحي.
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
const all=async<T>(sql:string,...a:unknown[])=>(await env.DB.prepare(sql).bind(...a).all<T>()).results;
let seq=0,booted=false;
async function apply0140(){
  const migration=env.TEST_MIGRATIONS.find(m=>m.name.startsWith('0140'));
  expect(migration).toBeDefined();
  // بيئة الاختبار بتطبّق كل الميجريشنز عند الإنشاء — إعادة التطبيق بتتخطى ALTER (نفس نمط اختبار 0136)؛
  // DROP/CREATE TRIGGER زوج idempotent ولازم يشتغلوا قبل تحديث الإشعارات (ترخية حارس 0037 جزء من الميجريشن)
  const data=migration!.queries.filter(q=>!/ALTER\s+TABLE/i.test(q));
  await env.DB.batch(data.map(sql=>env.DB.prepare(sql)));
}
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

it('migrates old INV-%08d references to INV/year/seq preserving the sequence value, with audit, unique indexes and a gap view',async()=>{
  if(!booted){booted=true;await resetFamilies();await seedUsdEgpRate(env.DB);}
  await enable('invoice');await enable('journal_reversal');await enable('credit_note');
  // سلسلتان حقيقيتان بخدمات النظام + إشعار دائن مؤكد
  const a=await issue(await family(),'2026-12-03T10:00:00.000Z');
  const b=await issue(await family(),'2026-12-04T10:00:00.000Z');
  const retB=await returnInvoiceToDraft(ctxAt('2026-12-05T09:00:00.000Z'),{draft_id:b.draftId,reason_code:'correction'});
  const n1=await createCreditNote(ctxAt('2026-12-06T10:00:00.000Z'),{invoice_id:a.invoiceId,amount:300,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});
  await confirmCreditNote(ctxAt('2026-12-06T11:00:00.000Z',owner),n1.credit_note_id);
  // محاكاة الحالة قبل الميجريشن: مراجع بصيغة 0139 القديمة، والإشعار بلا مرجع (قبل 0140 مكانتش بتترقّم أصلًا —
  // التأكيد بالكود الجديد رقّمها، فبنصفّر المرجع يدويًا بعد إسقاط الحارس مؤقتًا؛ الميجريشن نفسه بيركّب الحارس المتراخي)
  await run('DROP TRIGGER billing_credit_notes_no_update');
  await run('UPDATE credit_notes SET reference=NULL WHERE id=?1',n1.credit_note_id);
  const oldA='INV-00000001',oldB='INV-00000002';
  await run('UPDATE invoices SET reference=?2 WHERE id=?1',a.invoiceId,oldA);
  await run('UPDATE invoice_drafts SET reference=?2 WHERE id=?1',a.draftId,oldA);
  await run('UPDATE invoices SET reference=?2 WHERE id=?1',b.invoiceId,oldB);
  await run('UPDATE invoice_drafts SET reference=?2 WHERE id=?1',b.draftId,oldB);
  await run('UPDATE invoice_drafts SET reference=?2 WHERE id=?1',retB.draft_id!,oldB);
  // (الإشعار قبل الميجريشن أصلًا بلا عمود مرجع — مفيش ما يُصفّر)
  await apply0140();
  // القيمة التسلسلية محفوظة والسنة من تاريخ الإصدار (كلها 2026 هنا)
  expect(await ref('invoices',a.invoiceId)).toBe('INV/2026/00001');
  expect(await ref('invoice_drafts',a.draftId)).toBe('INV/2026/00001');
  expect(await ref('invoices',b.invoiceId)).toBe('INV/2026/00002');
  expect(await ref('invoice_drafts',retB.draft_id!)).toBe('INV/2026/00002');
  expect(await ref('credit_notes',n1.credit_note_id)).toBe('RINV/2026/00001');
  // الفهارس الفريدة موجودة على (journal, reference) للمؤكدة فقط
  const idxI=await all<{name:string}>("SELECT name FROM pragma_index_list('invoices') WHERE [unique]=1");
  expect(idxI.map(x=>x.name)).toContain('uq_invoices_journal_reference');
  const idxC=await all<{name:string}>("SELECT name FROM pragma_index_list('credit_notes') WHERE [unique]=1");
  expect(idxC.map(x=>x.name)).toContain('uq_credit_notes_journal_reference');
  // عمود journal ممتلئ
  expect((await one<{journal:string}>('SELECT journal FROM invoices WHERE id=?1',a.invoiceId))!.journal).toBe('INV');
  expect((await one<{journal:string}>('SELECT journal FROM credit_notes WHERE id=?1',n1.credit_note_id))!.journal).toBe('RINV');
  // عدّاد الفجوات (max-count) لكل (journal, سنة) من غير عمود مخزن: مفيش حذف ⇒ صفر
  const gaps=await all<{journal:string;number_year:string;gaps:number}>('SELECT journal,number_year,gaps FROM invoice_number_gaps ORDER BY journal');
  expect(gaps).toContainEqual({journal:'INV',number_year:'2026',gaps:0});
  expect(gaps).toContainEqual({journal:'RINV',number_year:'2026',gaps:0});
  // سطر تدقيق لكل سلسلة ولكل إشعار: المراجع القديمة محفوظة في before_json
  const audit=await all<{entity:string;entity_id:string;before_json:string;after_json:string}>("SELECT entity,entity_id,before_json,after_json FROM audit_log WHERE entity IN ('invoice_journal_renumber','credit_note_journal_renumber')");
  const rootB=(await one<{root_id:string}>('SELECT root_id FROM invoice_drafts WHERE id=?1',b.draftId))!.root_id;
  const aB=audit.find(x=>x.entity==='invoice_journal_renumber'&&x.entity_id===rootB);
  expect(aB).toBeDefined();
  const before=JSON.parse(aB!.before_json),after=JSON.parse(aB!.after_json);
  expect(before.invoices[b.invoiceId]).toBe(oldB);
  expect(before.drafts[retB.draft_id!]).toBe(oldB);
  expect(after.reference).toBe('INV/2026/00002');
  const aN=audit.find(x=>x.entity==='credit_note_journal_renumber'&&x.entity_id===n1.credit_note_id);
  expect(aN).toBeDefined();
  expect(JSON.parse(aN!.after_json).reference).toBe('RINV/2026/00001');
  // العداد مزروع من الأعلى في النطاق: أول إصدار بعد الميجريشن = 00003
  const next=await issue(await family(),'2026-12-07T10:00:00.000Z');
  expect(await ref('invoices',next.invoiceId)).toBe('INV/2026/00003');
});
