// Review 3 / R3-06: البند المزدوج — بند مستنده في شهر وقيده اترحّل في شهر تاني كان بيسمح بإقفال شهر المستند.
// بيانات محلية وهمية على D1. الشكل زي test/accounting-a19-db.test.ts:٤٧: الدفعة بتتسجل والمصدر متوقف (فمفيش قيد)،
// وبعدها بيتحقن سطر جورنال خام بتاريخ الترحيل — ده العيب نفسه، والـissue بتتولد من recomputeAll الحقيقي.
// الملف منفصل عن accounting-review-3-invariants لأن القيود المسجّلة immutable ومينفعش تتحذف بعد التست.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,ctx,active,invoice,receipt,stmt,run,jan,ulid,owner,snapshot } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { record } from '../src/modules/billing/service';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
import { stageJournal } from '../src/modules/billing/ledger-posting';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { readPeriodCloseChecklist } from '../src/modules/billing/ledger-close-checklist';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
const at=jan.toISOString(),timeout=120000;
beforeAll(async()=>{await resetFamilies();},timeout);
const family=async(phone:string)=>(await createCard(phone)).family.id;
const sqlText=import.meta.glob('../migrations/01[89]*_*.sql',{query:'?raw',import:'default',eager:true}) as Record<string,string>;
const sqlOf=(name:string)=>{const k=Object.keys(sqlText).find(x=>x.endsWith('/'+name));return sqlText[k!];};
// شرط الـWHEN أعمق من حد SQLite في استعلام عادي (Expression tree too large)، فالتست بيشغّل التريجر نفسه:
// بيطبّق حارسات 0185 زي ما كانت، وبعدين حارسات 0190، وبيحاول يقفل نفس الشهر في الحالتين.
const applyGuards=async(name:string)=>{
  const parts=sqlOf(name).split(/\n(?=CREATE TRIGGER |DROP TRIGGER )/).map(x=>x.replace(/^--.*$/gm,'').trim()).filter(x=>x&&!x.startsWith('--'));
  await env.DB.batch(parts.map(x=>env.DB.prepare(x.replace(/;\s*$/,''))));
};
// R3-06: العيب اللي ظهر على الستيدج — بند مستنده في شهر وقيده اترحّل 2026-12-01 — كان بيسمح بإقفال شهر المستند.
// الشكل زي test/accounting-a19-db.test.ts:٤٧: الدفعة بتتسجل والمصدر متوقف (فمفيش قيد)، وبعدها بيتحقن سطر جورنال
// خام بتاريخ الترحيل. ده العيب نفسه، والـissue بتتولد من recomputeAll الحقيقي — مش صف مزروع في الجدول.
it('R3-06 البند المزدوج: الحارس القديم بيقفل سبتمبر وفيه بند مستنده سبتمبر، والجديد بيرفض',async()=>{
  await active('invoice','payment');
  const f=await family('+12025550198'),i=(await invoice(f,'USD',false,'2026-09-01','2026-10-01')).id;
  const s1=await stmt("SELECT updated_at FROM financial_source_types WHERE code='payment'").first<{updated_at:string}>();
  await setFinancialSourceActive(ctx(owner),{source_type:'payment',active:false,expected_updated_at:s1!.updated_at});
  const late=new Date('2026-12-07T12:00:00.000Z');
  const p=await record(ctx(owner,env.DB,late),{...receipt(f,i,100),paid_at:'2026-09-15T12:00:00.000Z'});
  const s2=await stmt("SELECT updated_at FROM financial_source_types WHERE code='payment'").first<{updated_at:string}>();
  await setFinancialSourceActive(ctx(owner),{source_type:'payment',active:true,expected_updated_at:s2!.updated_at});
  const c=ctx(owner,env.DB,late);
  await stageJournal(c,{source_type:'payment',source_id:p.payment_id,posting_kind:'record',posting_date:'2026-12-01',currency:'USD',reversal_of:null,lines:[{account_id:'la_cash',category_version_id:null,currency:'USD',debit:100,credit:0,reverses_line_id:null},{account_id:'la_receivable',category_version_id:null,currency:'USD',debit:0,credit:100,reverses_line_id:null}]});
  await c.tx.commit();
  // عقد ٧ ديسمبر ٢٠٢٦ (0192): الفرق هنا تاريخ ترحيل بس، فالكود بقى posting_date_mismatch.
  expect(await sourceIssues(env.DB,'payment',p.payment_id)).toEqual(['posting_date_mismatch']);
  await recomputeAll(env.DB);
  expect(await stmt("SELECT period_key,posting_period_key,issue,accepted FROM reconciliation_issues WHERE source_type='payment' AND source_id=?1",p.payment_id).first())
    .toMatchObject({period_key:'2026-09',posting_period_key:'2026-12',issue:'posting_date_mismatch',accepted:0});
  // الشاشة والـ٤٠٩ من نفس الـpredicate: نفس الصف الحقيقي، نفس الحكم.
  const sep=await readPeriodCloseChecklist(ctx(owner),{period:'2026-09',limit:100,after:null});
  expect(sep).toMatchObject({can_close:false,ready:false,period_issue_count:1});
  // شهرين مختلفين = قايمتين مختلفتين (قرار الأب ٧ ديسمبر ٢٠٢٦): البند مستنده سبتمبر، فشهر ٢٠٢٦-٠٨ مش شايفه.
  const aug=await readPeriodCloseChecklist(ctx(owner),{period:'2026-08',limit:100,after:null});
  expect(aug.issues).toEqual([]);
  // عيب الستيدج (٧ ديسمبر ٢٠٢٦): ديسمبر `period_issue_count=8` والقايمة فاضية. السبب إن فلتر القايمة كان بيبدّل
  // أول `?1` بس (String.replace بتحوّل أول مطابقة)، ففرع `posting_period_key` كان بيقارن بـ`after.source_type`.
  // دلوقتي العدّاد والقايمة من نفس العمود بنفس الشرط: البند بيظهر في شهر ترحيل قيده كمان.
  const dec=await readPeriodCloseChecklist(ctx(owner),{period:'2026-12',limit:100,after:null});
  expect(dec.period_issue_count).toBe(1);
  expect(dec.issues.map(x=>x.source_id)).toEqual([p.payment_id]);
  // قرار ٧ ديسمبر ٢٠٢٦: الشاشة بتعرض مرجع المستند المقروء (PAY/YYYY/NNNNN) مش المعرّف الداخلي الخام.
  const payRef=(await stmt('SELECT reference FROM payments WHERE id=?1',p.payment_id).first<{reference:string|null}>())?.reference??null;
  expect(payRef).toMatch(/^PAY\//);
  expect(dec.issues.map(x=>x.document_ref)).toEqual([payRef]);
  // الشرط العام: عدّاد الشهر = طول قايمة الشهر، في كل شهر.
  for(const c of [sep,dec,aug]) expect(c.period_issue_count).toBe(c.issues.length);
  await expect(changePeriodLock(ctx(owner),{period:'2026-09',action:'close',expected_version:0,expected_locked:false}))
    .rejects.toMatchObject({code:'conflict',reasonCode:'period_has_open_issues'});
  // محاولة الإقفال نفسها اللي التريجر بيحرسها (INSERT في period_lock_actions) — مش خدمة changePeriodLock،
  // لأن الشاشة بتمنع الإقفال قبل الداتابيز بعد ما العدّاد بقى يعد الفترتين (٢/٣).
  const closeAttempt=(period:string)=>run("INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by,issue_count) VALUES(?1,?2,1,'close',?3,'user:u_owner',0)",ulid(),period,at);
  // الإقفال مش بيتحذف (ledger_immutable)، فبنرجّع الفترة بإجراء reopen النسخة اللي بعده.
  const undoClose=(period:string)=>run("INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by,issue_count) VALUES(?1,?2,2,'reopen',?3,'user:u_owner',0)",ulid(),period,at);
  // (١) بحارسات 0190: محاولة إقفال سبتمبر بتترفض، ومفيش كتابة.
  let before=await snapshot();
  await expect(closeAttempt('2026-09')).rejects.toBeTruthy();
  expect(await snapshot()).toEqual(before);
  // (٢) نرجّع حارسات 0185 زي ما كانت: نفس المحاولة بتعدي — ده العيب نفسه.
  await applyGuards('0185_period_scoped_close_guard.sql');
  await closeAttempt('2026-09');
  await undoClose('2026-09');
  // (٣) نرجّع 0190.
  await applyGuards('0190_period_guard_both_periods.sql');
  // (٤) ديسمبر: بيترفض في الحالتين — مصلحناش حاجة كانت شغالة.
  before=await snapshot();
  await expect(closeAttempt('2026-12')).rejects.toBeTruthy();
  expect(await snapshot()).toEqual(before);
  await applyGuards('0185_period_scoped_close_guard.sql');
  await expect(closeAttempt('2026-12')).rejects.toBeTruthy();
  await applyGuards('0190_period_guard_both_periods.sql');
  // (٥) شهر نضيف (٢٠٢٦-٠٨): بيعدي في الحالتين، وبنرجّع الحالة بعده.
  await closeAttempt('2026-08');
  await undoClose('2026-08');
  // مفيش تنظيف: القيود المسجّلة immutable، والملف ده ليه قاعدة بياناته لوحده.
},timeout);
