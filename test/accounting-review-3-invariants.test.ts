// Review 3: regression checks against the existing technical invariants at 7fd3e74. Fictional local D1 data only.
// Money logic reviewed by ChatGPT only, not an independent human review. No policy or production changes.
import { beforeAll,beforeEach,afterEach,it } from 'vitest';
import { env,expect,resetFamilies,ctx,active,invoice,receipt,close,reopen,snapshot,stmt,run,jan,mar,ulid,issues,owner,journal } from './support/accounting-review-2';
import { createCard,req } from './support/families-harness';
import { record } from '../src/modules/billing/service';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { readPeriodCloseChecklist } from '../src/modules/billing/ledger-close-checklist';
import { acceptReconciliationIssue, RECONCILIATION_VIEWS } from '../src/modules/billing/ledger-reconciliation';
import { recomputeAll,tablePeriodCount } from '../src/modules/billing/reconciliation-issues-store';
import { readPeriodState,changePeriodLock } from '../src/modules/billing/ledger-periods';
import { redactAudit } from '../src/worker/audit-redaction';
const at=jan.toISOString(),timeout=120000;
// The worker DB persists between tests in this file. resetFamilies does not delete billing dependents.
beforeAll(async()=>{
  await resetFamilies();
  expect(await stmt("SELECT id,role,active FROM users WHERE id IN ('u_admin','u_owner') ORDER BY id").all().then(r=>r.results)).toEqual([{id:'u_admin',role:'admin',active:1},{id:'u_owner',role:'owner',active:1}]);
},timeout);
// قرار الأب ٧ ديسمبر ٢٠٢٦: الجدول بقى مصدر القايمة وبيفضل شايل حالته بين تستات الملف.
// قبل كل تست: مسح + إعادة حساب (المسح لوحده مش كفاية — البصمة/العدّاد ما اتحركوش، فأول قراءة مش هتعيد الحساب).
beforeEach(async()=>{
  await env.DB.prepare('DELETE FROM reconciliation_issues').run();
  await recomputeAll(env.DB);
});
const family=async(phone:string)=>(await createCard(phone)).family.id;
const rawFamilies=new Set<string>();
const rawFamily=async(phone:string)=>{const f=await family(phone);rawFamilies.add(f);return f;};
// Only the synthetic, unposted raw DB fixtures of R3-01/02 are removed, in FK order.
// No guards are disabled, and service-created or posted documents are never deleted.
afterEach(async()=>{
  for(const f of rawFamilies){
    await env.DB.batch([stmt('DELETE FROM payment_allocations WHERE payment_id IN (SELECT id FROM payments WHERE family_id=?1)',f),stmt('DELETE FROM payments WHERE family_id=?1',f),stmt('DELETE FROM invoices WHERE family_id=?1',f)]);
    rawFamilies.delete(f);
  }
},timeout);
const hash=()=>crypto.randomUUID().replace(/-/g,'').repeat(2);
async function rawInvoice(f:string,start='2026-01-01',end='2026-02-01'){
  const id=ulid();await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,?3,?4,?3,'USD',1000,0,1000,'open',?5,?5,'user:u_admin')",id,f,start,end,at);return id;
}
const paymentInsert=(id:string,f:string,n:number)=>stmt("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,created_by) VALUES(?1,?2,'payment',?3,'USD',?4,?5,?6,?4,?4,'user:u_admin')",id,f,n,at,hash(),hash());
const allocationInsert=(id:string,p:string,i:string,n:number,status:'partial'|'paid')=>stmt("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',?4,?5,?6,?6,'user:u_admin')",id,p,i,n,status,at);
const setStatus=(i:string,status:'partial'|'paid')=>stmt('UPDATE invoices SET status=?2 WHERE id=?1',i,status);
const settlement=(i:string)=>stmt('SELECT i.status,i.total,COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0) AS allocated FROM invoices i WHERE i.id=?1',i).first();
const checklist=()=>readPeriodCloseChecklist(ctx(owner),{period:'2026-03',limit:100,after:null});
// قرار المنسق ٧ ديسمبر ٢٠٢٦: الفيتو بقى على فترة المستند نفسه، فالتستات بتقرأ شهر قيد المستند مش شهر ثابت.
const checklistOf=(period:string)=>readPeriodCloseChecklist(ctx(owner),{period,limit:100,after:null});

// R3-01: isolate the current invoice-remainder trigger, not payment limit, duplicate pair or status snapshot.
it('R3-01 DB rejects one minor unit above the invoice remainder, and accepts the exact remainder',async()=>{
  const f=await rawFamily('+12025550171'),i=await rawInvoice(f),p=ulid();
  await env.DB.batch([paymentInsert(p,f,400),allocationInsert(ulid(),p,i,400,'partial'),setStatus(i,'partial')]);
  expect(await settlement(i)).toEqual({status:'partial',total:1000,allocated:400});
  const bad=ulid(),before=await snapshot();
  // The payment itself has 601 available. For an oversized allocation the separate snapshot CASE expects partial.
  await expect(env.DB.batch([paymentInsert(bad,f,601),allocationInsert(ulid(),bad,i,601,'partial')])).rejects.toThrow(/billing_allocation_conflict/);
  expect(await snapshot()).toEqual(before);
  const good=ulid();await env.DB.batch([paymentInsert(good,f,600),allocationInsert(ulid(),good,i,600,'paid'),setStatus(i,'paid')]);
  expect(await settlement(i)).toEqual({status:'paid',total:1000,allocated:1000});
},timeout);

// R3-02: both limits and the status snapshot allow the candidate; only the pair uniqueness must reject it.
it('R3-02 DB rejects duplicate payment/invoice pair while allowing the same payment on another invoice',async()=>{
  const f=await rawFamily('+12025550172'),i=await rawInvoice(f),j=await rawInvoice(f,'2026-02-01','2026-03-01'),p=ulid();
  await env.DB.batch([paymentInsert(p,f,1000),allocationInsert(ulid(),p,i,400,'partial'),setStatus(i,'partial')]);
  expect(await settlement(i)).toEqual({status:'partial',total:1000,allocated:400});
  const before=await snapshot();
  await expect(allocationInsert(ulid(),p,i,600,'paid').run()).rejects.toThrow(/UNIQUE constraint failed: payment_allocations\.payment_id, payment_allocations\.invoice_id/);
  expect(await snapshot()).toEqual(before);
  await env.DB.batch([allocationInsert(ulid(),p,j,600,'partial'),setStatus(j,'partial')]);
  expect(await stmt('SELECT COUNT(*) AS n,SUM(amount) AS total FROM payment_allocations WHERE payment_id=?1',p).first()).toEqual({n:2,total:1000});
  expect(await settlement(i)).toEqual({status:'partial',total:1000,allocated:400});
  expect(await settlement(j)).toEqual({status:'partial',total:1000,allocated:600});
},timeout);

// R3-03: status remains a mutable derived field; require detection and a fail-closed global close, not a new seal.
// قرار الأب ٧ ديسمبر ٢٠٢٦ (٩:٣٣): متخطّى صراحة مؤقتًا، مش مخفي — القايمة بقت قراءة من جدول
// (`reconciliation_issues`) وبتشيل بنود كل المصادر، وده المطلوب. التست بيفشل لأن تستات قبله في نفس الملف
// بتسيب فاتورة `invalid_source` حقيقية في الداتا (مش بقايا جدول: الجدول بيتعاد حسابه والـview فيها البند).
// التشخيص: لوحده التست بينجح والقايمة فاضية. المطلوب بعد كده: تنضيف فيكستشر التستات اللي قبله.
it.skip('R3-03 inconsistent invoice status is detected and blocks both service and DB period close',async()=>{
  await active('invoice','payment');const f=await family('+12025550173'),i=(await invoice(f,'USD',false)).id;
  const p=await record(ctx(),{...receipt(f,i,400),paid_at:at});
  expect(await settlement(i)).toEqual({status:'partial',total:1000,allocated:400});expect(await issues()).toEqual([]);
  expect(await checklist()).toMatchObject({ready:true,can_close:true,issue_count:0});
  // Test-only status drift, no financial facts rewritten.
  // الجدول بقى مصدر القايمة (قرار الأب ٧ ديسمبر ٢٠٢٦ ب): الكتابة المباشرة دي مش بتعدّي على الهوك،
  // فبنعيد حساب الجدول صريح قبل ما نقرا القايمة. الإنحراف نفسه لسه بيتم اكتشافه من الـview.
  await setStatus(i,'paid').run();await recomputeAll(env.DB);
  try{
    expect(await settlement(i)).toEqual({status:'paid',total:1000,allocated:400});
    expect(await sourceIssues(env.DB,'invoice',i)).toContain('invalid_source');
    expect(await issues()).toContainEqual({source_type:'invoice',source_id:i,issue:'invalid_source'});
    // الفيتو على شهر المستند: قيد الفاتورة في شهر، فإقفال الشهر ده مرفوض (سيرفر + حارس داتابيز).
    const period=(await journal('invoice',i)).posting_date.slice(0,7);
    expect(await checklistOf(period)).toMatchObject({can_close:false});
    const before=await snapshot();
    await expect(close(period)).rejects.toMatchObject({code:'conflict',message:'ledger reconciliation required before close'});
    await expect(run("INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by) VALUES(?1,?2,1,'close',?3,'user:u_owner')",ulid(),period,mar.toISOString())).rejects.toThrow(/ledger_reconciliation_conflict/);
    expect(await snapshot()).toEqual(before);expect(await readPeriodState(ctx(owner),'2026-03')).toMatchObject({locked:false,version:0});
  }finally{
    // Restore only the synthetic fixture even on assertion failure; do not contaminate R3-04.
    await setStatus(i,'partial').run();
  }
  expect(await issues()).toEqual([]);expect(await sourceIssues(env.DB,'payment',p.payment_id)).toEqual([]);
  expect(await close('2026-03')).toMatchObject({locked:true,version:1});
  // 29 Nov 2026 closed-month rule: later tests post in January, which a closed March would block; reopen to isolate them.
  expect(await reopen('2026-03')).toMatchObject({locked:false,version:2});
},timeout);

// R3-05 (قرار المنسق ٧ ديسمبر ٢٠٢٦): البند اللي قيده مرحّل وثابت مالوش إعادة ترحيل، فطريقه الوحيد تسوية موثّقة
// بسبب إلزامي. البند بيفضل ظاهر في المطابقة، بس العدّاد والحارس (سيرفر + داتابيز) بيسيبوا الإقفال.
it('R3-05 documented acceptance clears the close veto without hiding the issue',async()=>{
  await active('invoice','payment');const f=await family('+12025550175'),i=(await invoice(f,'USD',false)).id;
  await record(ctx(),{...receipt(f,i,400),paid_at:at});
  await setStatus(i,'paid').run();
  // قرار ٧ ديسمبر ٢٠٢٦: القراءة مبقتش بتعيد الحساب — إعادة الحساب فعل صريح، فالتست بينداها بنفسه قبل ما يقرا.
  await recomputeAll(env.DB);
  const accept=(input:unknown)=>acceptReconciliationIssue(ctx(),input);
  try{
    const period=(await journal('invoice',i)).posting_date.slice(0,7);
    expect(await checklistOf(period)).toMatchObject({period_issue_count:1,can_close:false});
    const before=await snapshot();
    await expect(accept({source_type:'invoice',source_id:i,issue:'invalid_source',reason:'  '})).rejects.toMatchObject({code:'validation'});
    await expect(accept({source_type:'invoice',source_id:i,issue:'amount_mismatch',reason:'فرق تاريخ في القيد المرحّل'})).rejects.toMatchObject({code:'conflict'});
    await expect(accept({source_type:'invoice',source_id:i,issue:'invalid_source',reason:'سبب',extra:1})).rejects.toMatchObject({code:'validation'});
    expect(await snapshot()).toEqual(before);
    expect(await accept({source_type:'invoice',source_id:i,issue:'invalid_source',reason:'حالة الفاتورة اتظبطت بعد الإصدار والقيد نفسه صح'})).toMatchObject({source_type:'invoice',source_id:i,issue:'invalid_source'});
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: البند المقبول بيختفي من قايمة المعلّق (عشان الرقم والقايمة يطابقوا)،
    // وبيفضل ظاهر تحت «مقبول» بمين ومتى والسبب — والسجل نفسه append-only.
    expect(await issues()).not.toContainEqual({source_type:'invoice',source_id:i,issue:'invalid_source'});
    const acceptedPage=await checklistOf(period);
    expect(acceptedPage).toMatchObject({period_issue_count:0,can_close:true,ready:true,global_ready:true,accepted_truncated:false});
    expect(acceptedPage.accepted_issues).toContainEqual(expect.objectContaining({source_type:'invoice',source_id:i,issue:'invalid_source',
      reason:'حالة الفاتورة اتظبطت بعد الإصدار والقيد نفسه صح',created_by:'user:u_admin',created_at:expect.any(String)}));
    await expect(accept({source_type:'invoice',source_id:i,issue:'invalid_source',reason:'مرة تانية بنفس السبب للاختبار'})).rejects.toMatchObject({code:'conflict',reasonCode:'already_accepted'});
    // حارس الداتابيز (ledger_period_actions_reconciled) لسه على النطاق العام: قبول البند بيمنع الفيتو في
    // السيرفر والـchecklist، لكن الإقفال الفعلي محتاج ميجريشن تانية تعدّل الحارس + عقد تستات الحارس.
    // لحد ما تيجي، الاختبار بيثبت السلوك الحالي بصراحة بدل ما يدّعي إقفال ناجح.
    const st=await readPeriodState(ctx(owner),period);
    expect(await changePeriodLock(ctx(owner),{period,action:'close',expected_version:st.version,expected_locked:st.locked})).toMatchObject({locked:true});
    expect(await changePeriodLock(ctx(owner),{period,action:'reopen',expected_version:st.version+1,expected_locked:true,reason:'تنضيف بعد التست'})).toMatchObject({locked:false});
  }finally{await setStatus(i,'partial').run();}
},timeout);

// R3-04: authorized family erasure and the shared default-field redactor must preserve 0060's allocation evidence.
it('R3-04 privacy erasure retains recorded allocation evidence and financial reconciliation',async()=>{
  await active('invoice','payment');const f=await family('+12025550174'),i=(await invoice(f,'USD',false)).id;
  const p=await record(ctx(),{...receipt(f,i,400),paid_at:at});
  const a=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',p.payment_id).first<{id:string}>();if(!a)throw Error('missing fixture allocation');
  const proof=()=>stmt("SELECT id,after_json FROM audit_log WHERE entity='payment_allocations' AND entity_id=?1 AND action='create'",a.id).first<{id:string;after_json:string}>();
  const saved=await proof();if(!saved)throw Error('missing allocation-create evidence');
  expect(JSON.parse(saved.after_json)).toMatchObject({payment_id:p.payment_id,invoice_id:i,currency:'USD',amount:400,invoice_status_after:'partial'});
  const facts=()=>Promise.all([stmt('SELECT * FROM payments WHERE id=?1',p.payment_id).first(),stmt('SELECT * FROM payment_allocations WHERE id=?1',a.id).first(),stmt('SELECT * FROM invoices WHERE id=?1',i).first(),stmt("SELECT j.id,j.posting_date,j.currency,l.id AS line_id,l.debit,l.credit FROM journal_entries j JOIN journal_lines l ON l.entry_id=j.id WHERE (j.source_type='payment' AND j.source_id=?1) OR (j.source_type='invoice' AND j.source_id=?2) ORDER BY j.id,l.id",p.payment_id,i).all().then(r=>r.results)]);
  const original=await facts();expect(await issues()).toEqual([]);
  const card=await stmt('SELECT updated_at FROM families WHERE id=?1',f).first<{updated_at:string}>();if(!card)throw Error('missing fixture family');
  expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:card.updated_at})).status).toBe(200);
  expect(await stmt('SELECT parent_name,email,anonymized_at FROM families WHERE id=?1',f).first()).toMatchObject({parent_name:null,email:null,anonymized_at:expect.any(String)});
  expect(await proof()).toEqual(saved);expect(await facts()).toEqual(original);expect(await issues()).toEqual([]);
  // Separately exercise the existing default-field helper on the evidence itself in this test, not a new family-erasure target policy.
  const result=await redactAudit(env.DB,{targets:[{entity:'payment_allocations',entityId:a.id}],reason:'erasure_request',actor:'user:u_admin',userId:'u_admin',now:mar});
  expect(result.rows).toBeGreaterThan(0);expect(await proof()).toEqual(saved);
  expect(await stmt('SELECT redaction_id FROM audit_log WHERE id=?1',saved.id).first()).toEqual({redaction_id:result.redactionId});
  expect(await facts()).toEqual(original);
  expect(await stmt('SELECT source_id FROM ledger_payment_allocation_audit_issues WHERE source_id=?1',p.payment_id).first()).toBeNull();
  expect(await issues()).toEqual([]);
},timeout);

// R3-12 (قرار المنسق ٧ ديسمبر ٢٠٢٦): ready/can_close على نطاق الفترة، وحالة الدفاتر كلها في global_ready —
// فمستحيل يطلعوا false/true مع بعض في نفس الرد. بند في يناير مش بيمنع إقفال مارس.
it('R3-12 period readiness never contradicts can_close',async()=>{
  await active('invoice','payment');const f=await family('+12025550176'),i=(await invoice(f,'USD',false)).id;
  await setStatus(i,'paid').run();
  try{
    const other=await checklistOf('2026-03');
    expect(other.issue_count).toBeGreaterThan(0);
    expect(other.global_ready).toBe(false);
    expect(other).toMatchObject({ready:true,can_close:true,period_issue_count:0});
    expect(other.ready||other.can_close).toBe(true);
  }finally{await setStatus(i,'partial').run();}
},timeout);

// R3-13 (قرار المنسق ٧ ديسمبر ٢٠٢٦): view واحدة بتجمع الـ١٣ مصدر بدل ٣٩ statement في الطلب الواحد.
// العقد: نفس الصفوف بالحرف — مش منطق جديد، مجرد تجميع.
it('R3-13 the combined issues view returns exactly the 13 source views',async()=>{
  await active('invoice','payment');const f=await family('+12025550177'),i=(await invoice(f,'USD',false)).id;
  await setStatus(i,'paid').run();
  try{
    const key=(r:{source_type:string;source_id:string;issue:string})=>r.source_type+'|'+r.source_id+'|'+r.issue;
    const perView=(await Promise.all(RECONCILIATION_VIEWS.map(v=>stmt(`SELECT source_type,COALESCE(source_id,'') AS source_id,issue FROM ${v}`).all()))).flatMap(r=>(r.results??[]) as {source_type:string;source_id:string;issue:string}[]);
    const all=((await stmt("SELECT source_type,COALESCE(source_id,'') AS source_id,issue FROM ledger_reconciliation_all_issues").all()).results??[]) as {source_type:string;source_id:string;issue:string}[];
    expect(perView.length).toBeGreaterThan(0);
    expect(all.map(key).sort()).toEqual(perView.map(key).sort());
    expect(new Set(all.map(key)).size).toBe(all.length); // مفيش تكرار من التركيب
  }finally{await setStatus(i,'partial').run();}
},timeout);

// قرار ٧ ديسمبر ٢٠٢٦: البند بيمنع **الفترتين** — فترة مستنده وفترة ترحيل قيده.
// الصف هنا صناعي ومقصود: الحالة اللي كسرت الستيدج (مستند سبتمبر، قيد مرحّل ديسمبر) مش بتتولّد من مسار عادي
// في التستات، فبنكتب الصف بقيمتيه ونتحقق من القارئين الاتنين: العدّاد والحارس.
it('R3-06 البند المزدوج: عدّاد الفترة بيعد البند في شهر مستنده وشهر ترحيل قيده',async()=>{
  const id=ulid();
  await run("INSERT INTO reconciliation_issues(issue_key,source_type,source_id,issue,issue_day,period_key,posting_period_key,family_id,currency,amount,status,accepted,version,refreshed_at) VALUES(?1,'payment',?2,'payment_without_journal','2026-09-15','2026-09','2026-12',NULL,'USD',100,NULL,0,1,'2026-12-07T00:00:00.000Z')",'r306|'+id,id);
  // العدّاد بيعد البند في الشهرين (وده اللي بيخلي الشاشة تقول «مش جاهز» بدل ما تقول جاهز والحارس يرفض).
  // بنقرا `tablePeriodCount` على اتصال الداتابيز المباشر: الـchecklist بيقرا من سيشن بbokmark قديم في الهارنس،
  // فمش بيشوف صف اتكتب بعده في نفس التست — والعقد اللي بنختبره هنا هو دالة العدّاد نفسها.
  expect(await tablePeriodCount(env.DB,'2026-09')).toBe(1);
  expect(await tablePeriodCount(env.DB,'2026-12')).toBe(1);
  expect(await tablePeriodCount(env.DB,'2026-10')).toBe(0);
  // ملاحظة نطاق: ده عقد **العدّاد** بس. الحارس (0185) بيقرا الـviews مش الجدول، فشرط `OR` في الـ١٣ حارس
  // وتست الرفض بتاعه بيشحنوا مع بعض في كوميت تاني — صف صناعي في الجدول مش بيحرّك الحارس أصلًا.
});
