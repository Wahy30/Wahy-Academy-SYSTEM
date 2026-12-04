// 0139: الترقيم التسلسلي الموحّد لكل سلسلة — نفس الرقم لكل فواتير السلسلة ومسوداتها المتوارثة، ترتيب حسب أول فاتورة مؤكدة،
// والعداد مزروع (أول إصدار بعد الميجريشن = max+1). بيانات وهمية بالكامل. الميجريشن بيتحقق بإعادة تطبيق نصه على قاعدة مملوءة.
// السلاسل بتتبني بالخدمات الحقيقية (حراس 0035/0036 بتمنع تزوير التأكيد)، والمراجع القديمة بصيغة 0137 بتتكتب بعدها محاكاةً للحالة قبل الميجريشن.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft,returnInvoiceToDraft } from '../src/modules/billing/invoice-lifecycle';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';

const admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'};
const ctxAt=(at:string,p:Principal=admin):Ctx=>{const now=new Date(at);return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:('user:'+(p as {userId:string}).userId) as never,now:()=>now})};};
const run=(sql:string,...a:unknown[])=>env.DB.prepare(sql).bind(...a).run();
const one=<T>(sql:string,...a:unknown[])=>env.DB.prepare(sql).bind(...a).first<T>();
const all=async<T>(sql:string,...a:unknown[])=>(await env.DB.prepare(sql).bind(...a).all<T>()).results;
let seq=0,booted=false;
async function apply0139(){
  const migration=env.TEST_MIGRATIONS.find(m=>m.name.startsWith('0139'));
  expect(migration).toBeDefined();
  await env.DB.batch(migration!.queries.map(sql=>env.DB.prepare(sql)));
}
// 0140: بعد ترقيم 0139 بيتحوّل الترقيم لصيغة أودو INV/{سنة القاهرة}/{seq} — السلسلة بتحافظ على ترتيبها، والعداد بيزرع من نفس السنة
async function apply0140(){
  const migration=env.TEST_MIGRATIONS.find(m=>m.name.startsWith('0140'));
  expect(migration).toBeDefined();
  // بيئة الاختبار بتطبّق كل الميجريشنز عند الإنشاء — إعادة التطبيق بتتخطى DDL (نفس نمط اختبار 0136)، والباقي idempotent
  const data=migration!.queries.filter(q=>!/(ALTER\s+TABLE|DROP\s+TRIGGER|CREATE\s+TRIGGER)/i.test(q));
  await env.DB.batch(data.map(sql=>env.DB.prepare(sql)));
}
const ref=async(t:string,id:string)=>(await one<{reference:string|null}>('SELECT reference FROM '+t+' WHERE id=?1',id))!.reference;
// نفس استعلام MAX في invoice-issuance.ts حرفيًا بعد 0140 — لو اتغير هناك لازم يتغير هنا
const nextNumber=async()=>(await one<{m:number|null}>("SELECT MAX(CAST(SUBSTR(reference,10) AS INTEGER)) AS m FROM (SELECT reference FROM invoices WHERE reference LIKE 'INV/2026/%' UNION ALL SELECT reference FROM invoice_drafts WHERE reference LIKE 'INV/2026/%')"))!.m??0;

async function enable(code:string){const s=await one<{active:number;updated_at:string}>('SELECT active,updated_at FROM financial_source_types WHERE code=?1',code);if(s&&s.active===0)await setFinancialSourceActive(ctxAt('2026-01-01T00:00:00.000Z',owner),{source_type:code,active:true,expected_updated_at:s.updated_at});}
async function family(){return (await createCard('+121255507'+String(10+(seq++)))).family.id;}
async function fixture(f:string){
  const t=ulid(),c=ulid(),s=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake T','male',600,?2,?2)",t,'2026-01-01T00:00:00.000Z');
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)",c,f,'2026-01-01T00:00:00.000Z');
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",s,c,f,t,'2026-01-01T00:00:00.000Z');
  return {family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency:'USD',discount:{mode:'amount',value:100},lines:[{subscription_id:s,currency:'USD',amount:1000,discount:{mode:'amount',value:0}}]};
}
const issue=async(f:string,at:string)=>{const b=await fixture(f),d=await createInvoiceDraft(ctxAt(at),b as never),inv=await confirmInvoiceDraft(ctxAt(at),{draft_id:d.draft_id});return {draftId:d.draft_id,invoiceId:inv.invoice_id};};
const setRefs=async(pairs:[string,string,string][])=>{for(const [t,id,r] of pairs)await run('UPDATE '+t+' SET reference=?2 WHERE id=?1',id,r);};
const drv=(id:string)=>'INV-'+id.slice(-8); // صيغة 0137 المشتقة

it('renumbers every chain sequentially by first confirmed invoice, keeps chain members equal, and seeds the counter',async()=>{
  if(!booted){booted=true;await resetFamilies();}
  await enable('invoice');await enable('journal_reversal');
  // كل سلسلة بعيلة منفصلة (الفترة الواحدة ممنوع تتأكد مرتين لنفس العيلة)
  const fC=await family(),fA=await family(),fB=await family(),fN=await family();
  // سلسلة C يتيمة (فاتورة قديمة raw من غير drafts ولا إيصال إصدار) — الأقدم: لازم تاخد INV-00000001
  const invC=ulid();
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,created_by,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open','2026-01-05T10:00:00.000Z','user:u_admin','2026-01-05T10:00:00.000Z')",invC,fC);
  // سلسلة A: اتأكدت 01-10 ورجعت لمسودة 01-11 — والمسودة البديلة لسه حية من غير تأكيد، بتوارث
  const a=await issue(fA,'2026-01-10T10:00:00.000Z');
  const retA=await returnInvoiceToDraft(ctxAt('2026-01-11T09:00:00.000Z'),{draft_id:a.draftId,reason_code:'correction'});
  // سلسلة B: اتأكدت 01-15 ورجعت 01-16، والبديلة اتأكدت 01-17 — فاتورتين في سلسلة واحدة
  const b=await issue(fB,'2026-01-15T10:00:00.000Z');
  const retB=await returnInvoiceToDraft(ctxAt('2026-01-16T09:00:00.000Z'),{draft_id:b.draftId,reason_code:'correction'});
  const b2=await confirmInvoiceDraft(ctxAt('2026-01-17T10:00:00.000Z'),{draft_id:retB.draft_id!});
  // مسودة جديدة تمامًا (جذر لوحدها من غير تأكيد) — بتفضل NULL
  const dNew=await createInvoiceDraft(ctxAt('2026-01-20T10:00:00.000Z'),await fixture(fN) as never);
  // محاكاة الحالة قبل الميجريشن: كل المراجع بصيغة 0137 المشتقة
  await setRefs([
    ['invoices',invC,drv(invC)],
    ['invoices',a.invoiceId,drv(a.invoiceId)],['invoice_drafts',a.draftId,drv(a.invoiceId)],['invoice_drafts',retA.draft_id!,drv(a.invoiceId)],
    ['invoices',b.invoiceId,drv(b.invoiceId)],['invoices',b2.invoice_id,drv(b.invoiceId)],['invoice_drafts',b.draftId,drv(b.invoiceId)],['invoice_drafts',retB.draft_id!,drv(b.invoiceId)],
  ]);
  await apply0139();
  await apply0140();
  // الترتيب حسب أول فاتورة مؤكدة: C (01-05) ثم A (01-10) ثم B (01-15) — والأرقام اتحوّلت لصيغة أودو (كلها سنة 2026 بالقاهرة)
  expect(await ref('invoices',invC)).toBe('INV/2026/00001');
  expect(await ref('invoices',a.invoiceId)).toBe('INV/2026/00002');
  expect(await ref('invoice_drafts',a.draftId)).toBe('INV/2026/00002');
  expect(await ref('invoice_drafts',retA.draft_id!)).toBe('INV/2026/00002'); // المسودة البديلة الحية ورثت
  expect(await ref('invoices',b.invoiceId)).toBe('INV/2026/00003');
  expect(await ref('invoices',b2.invoice_id)).toBe('INV/2026/00003'); // نفس السلسلة نفس الرقم
  expect(await ref('invoice_drafts',b.draftId)).toBe('INV/2026/00003');
  expect(await ref('invoice_drafts',retB.draft_id!)).toBe('INV/2026/00003');
  expect(await ref('invoice_drafts',dNew.draft_id)).toBeNull(); // الجديدة تمامًا بتفضل NULL
  // التكرار داخل السلسلة مقصود — لكن كل سلسلة رقم مختلف: 3 سلاسل = 3 أرقام بالظبط، وكلها بالصيغة الجديدة
  const refs=await all<{reference:string}>('SELECT reference FROM invoices');
  expect(refs.length).toBe(4);
  expect(new Set(refs.map(r=>r.reference)).size).toBe(3);
  for(const r of refs)expect(r.reference).toMatch(/^INV\/2026\/\d{5}$/);
  // العداد مزروع: MAX=3
  expect(await nextNumber()).toBe(3);
  // سطر تدقيق لكل سلسلة بالمراجع القديمة والجديدة
  const audit=await all<{entity_id:string;actor:string;action:string;before_json:string;after_json:string}>("SELECT entity_id,actor,action,before_json,after_json FROM audit_log WHERE entity='invoice_reference_renumber' ORDER BY entity_id");
  expect(audit.length).toBe(3);
  const rootB=(await one<{root_id:string}>('SELECT root_id FROM invoice_drafts WHERE id=?1',b.draftId))!.root_id;
  const aB=audit.find(x=>x.entity_id===rootB)!;
  expect(aB.actor).toBe('migration:0139');expect(aB.action).toBe('create');
  const before=JSON.parse(aB.before_json),after=JSON.parse(aB.after_json);
  expect(before.invoices[b.invoiceId]).toBe(drv(b.invoiceId)); // المراجع القديمة محفوظة (بيانات التراجع اليدوي)
  expect(before.invoices[b2.invoice_id]).toBe(drv(b.invoiceId));
  expect(before.drafts[retB.draft_id!]).toBe(drv(b.invoiceId));
  expect(after.reference).toBe('INV-00000003');
  // إصدار حقيقي بعد الميجريشنين: الخدمة نفسها بتاخد الرقم التالي على صيغة 0140
  const next=await issue(await family(),'2026-01-25T10:00:00.000Z');
  expect(await ref('invoices',next.invoiceId)).toBe('INV/2026/00004');
});
