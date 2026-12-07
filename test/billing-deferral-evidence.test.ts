// دليل الترحيل المؤجل (حكم اللجنة ٧ ديسمبر ٢٠٢٦، أغلبية ٢/٣): شرط الأدلة في view `ledger_payment_posting_dates`
// بقى نفس قاعدة trigger 0084، ومحسوب على حالة وقت الترحيل. الحالات: سليم / (أ) مفيش action على شهر المستند /
// (ب) آخر action reopen مع شهر لاحق مقفول / (ج) reopen بدون أي شهر مقفول لاحق (مفيش deferral أصلًا، فمفيش بند) /
// (د) reopen في نفس مللي ثانية الترحيل — الترتيب المركّب (created_at, version) بيحسمها بنتيجة ثابتة مكتوبة في التست.
// بيانات محلية وهمية على D1؛ المسار كله منتج (record) — مفيش كتابة مباشرة على جداول الترحيل.
import { beforeAll,it,expect } from 'vitest';
import { env,resetFamilies,ctx,active,invoice,receipt,owner } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { record } from '../src/modules/billing/service';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
const at=new Date('2026-12-07T12:00:00.000Z'),timeout=120000;
const lock=(p:string,a:'close'|'reopen',v:number)=>changePeriodLock(ctx(owner),{period:p,action:a,expected_version:v,expected_locked:a==='reopen',...(a==='reopen'?{reason:'تصحيح قيد'}:{})});
const deferral=(id:string)=>env.DB.prepare('SELECT original_date,posting_date,period_lock_action_id FROM payment_posting_deferrals WHERE payment_id=?1').bind(id).first<{original_date:string;posting_date:string;period_lock_action_id:string|null}>();
beforeAll(async()=>{await resetFamilies();},timeout);
it('الترحيل المؤجل: سليم و(أ) و(ب) صفر بنود، (ج) مفيش deferral فمفيش بند، (د) reopen في نفس المللي ثانية بيبطّل الدليل',async()=>{
  await active('invoice','payment');
  const mk=async(ph:string,s:string,e:string)=>{const f=(await createCard(ph)).family.id;return {f,i:(await invoice(f,'USD',false,s,e)).id};};
  // الفواتير قبل أي قفل: إنشاء الفاتورة نفسها بيترحّل قيدها، فمينفعش يتعمل وشهر لاحق مقفول.
  const ok=await mk('+12025550180','2026-02-01','2026-03-01'),a=await mk('+12025550181','2026-04-01','2026-05-01'),
        b=await mk('+12025550183','2026-06-01','2026-07-01'),c=await mk('+12025550184','2026-08-01','2026-09-01'),
        e=await mk('+12025550185','2026-10-01','2026-11-01');
  // سليم: شهر المستند نفسه مقفول → آخر action عليه = close
  await lock('2026-02','close',0);
  const pok=await record(ctx(owner,env.DB,at),{...receipt(ok.f,ok.i,100),paid_at:'2026-02-15T12:00:00.000Z'});
  expect(await deferral(pok.payment_id)).toMatchObject({original_date:'2026-02-15',posting_date:'2026-03-01'});
  expect(await sourceIssues(env.DB,'payment',pok.payment_id)).toEqual([]);
  // (أ) مفيش أي action على شهر المستند + شهر لاحق مقفول
  await lock('2026-05','close',0);
  const pa=await record(ctx(owner,env.DB,at),{...receipt(a.f,a.i,100),paid_at:'2026-04-15T12:00:00.000Z'});
  expect(await deferral(pa.payment_id)).toMatchObject({original_date:'2026-04-15',posting_date:'2026-06-01',period_lock_action_id:null});
  expect(await sourceIssues(env.DB,'payment',pa.payment_id)).toEqual([]);
  // (ب) آخر action على شهر المستند = reopen، وفيه شهر لاحق مقفول
  await lock('2026-06','close',0);await lock('2026-06','reopen',1);await lock('2026-07','close',0);
  const pb=await record(ctx(owner,env.DB,at),{...receipt(b.f,b.i,100),paid_at:'2026-06-15T12:00:00.000Z'});
  expect(await deferral(pb.payment_id)).toMatchObject({original_date:'2026-06-15',posting_date:'2026-08-01'});
  expect(await sourceIssues(env.DB,'payment',pb.payment_id)).toEqual([]);
  // (ج) reopen بدون أي شهر مقفول لاحق: مفيش قفل، فمفيش deferral ومفيش بند — يعني reopen لوحده مش دليل ترحيل.
  await lock('2026-08','close',0);await lock('2026-08','reopen',1);
  const pc=await record(ctx(owner,env.DB,at),{...receipt(c.f,c.i,100),paid_at:'2026-08-15T12:00:00.000Z'});
  expect(await deferral(pc.payment_id)).toBeNull();
  expect(await sourceIssues(env.DB,'payment',pc.payment_id)).toEqual([]);
  // (د) الحالة الملتبسة: reopen في **نفس** مللي ثانية الترحيل. الترتيب المركّب (created_at, version) بيحسمها حتميًا:
  // الـreopen (نفس created_at، version أعلى) هو آخر action على شهر المستند وقت الترحيل، فالـaction اللي الترحيل
  // بيشاور عليه مش الأخير → الترحيل مش معتمد → البندين بيظهروا. النتيجة دي مقصودة ومكتوبة، مش متروكة للصدفة.
  const d=e;
  await lock('2026-10','close',0);await lock('2026-11','close',0);
  const pd=await record(ctx(owner,env.DB,at),{...receipt(d.f,d.i,100),paid_at:'2026-10-15T12:00:00.000Z'});
  expect(await deferral(pd.payment_id)).toMatchObject({original_date:'2026-10-15',posting_date:'2026-12-01'});
  await changePeriodLock(ctx(owner,env.DB,at),{period:'2026-10',action:'reopen',expected_version:1,expected_locked:true,reason:'تصحيح قيد'});
  // عقد ٧ ديسمبر ٢٠٢٦ (0192): الفرق تاريخ ترحيل بس ← posting_date_mismatch بدل amount_mismatch العام.
  expect(await sourceIssues(env.DB,'payment',pd.payment_id)).toEqual(['invalid_source','posting_date_mismatch']);
},timeout);
