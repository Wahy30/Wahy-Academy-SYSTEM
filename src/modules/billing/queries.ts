import { PAYMENT_WITHOUT_JOURNAL_WARNING } from './payment-journal-alert';
import { CURRENCIES,type Currency } from '../../contracts/types';
import { conflict } from './validation';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL } from '../families/queries';
import type { ApiErrorReason } from '../../contracts/api';
export const LIVE_FAMILY_SQL=CANONICAL_FAMILY_SQL+' AND anonymized_at IS NULL';
/** شرط «الأسرة الحيّة» كان كود واحد لحالتين مختلفتين (مدمجة / بياناتها اتحذفت) — بقى شرطين بكودين (قرار الأب ٩ ديسمبر ٢٠٢٦).
 *  الشرط الواحد مكانش بيفرّق بينهم، فالفرق بقى في الشرطين نفسهم مش في النص. */
export const FAMILY_LIVE_GUARDS = [
  ['SELECT 1 FROM families WHERE id = ?1 AND merged_into_id IS NULL', 'family_merged'],
  ['SELECT 1 FROM families WHERE id = ?1 AND deleted_at IS NULL AND anonymized_at IS NULL', 'family_anonymized'],
] as const;
// قرار الأب ٩ ديسمبر ٢٠٢٦: مفيش كود تالت للأسرة. أسرة اتعملها حذف ناعم من غير مسح بيانات بتاخد family_anonymized،
// لأن الفعل اللي على الموظف واحد في الحالتين (يراجع قايمة الأسر أو يكلّم المسؤول)، والفرق تفصيلة داخلية مش رسالة على الشاشة.
export function assertFamilyLive(tx: { assert(sql: string, params: readonly unknown[], code?: ApiErrorReason): unknown }, familyId: string): void {
  for (const [sql, code] of FAMILY_LIVE_GUARDS) tx.assert(sql, [familyId], code);
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Historical recorded payment, not outstanding balance; a refund does not reopen acquisition cadence.
export const NO_RECORDED_PAYMENT_SQL=`SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM payments WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND kind='payment' AND deleted_at IS NULL)`;
// cash = فلوس حقيقية بس (صافي بعد العكوس)؛ allocated = cash + إشعارات دائنة + أرصدة مطبّقة.
// قرار المنسق 7 ديسمبر 2026: الحالة بتتشتق من الاتنين منفصلين، مش من allocated لوحده.
// قرار 7 ديسمبر 2026 (عيب 00239): «إشعار دائن» و«رصيد مطبّق» حاجتين مختلفتين — كل واحدة بعمودها، ومفيش تسمية بتخلطهم.
export const CREDIT_NOTE_SQL=`COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)`;
export const CREDIT_APPLIED_SQL=`COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0)`;
export interface InvoiceRow{id:string;family_id:string;currency:Currency;total:number;status:string;allocated:number;cash:number;reference:string|null}
export interface PaymentRow{id:string;family_id:string;amount:number;currency:Currency;request_hash:string;deleted_at:string|null;reference?:string|null;created_by?:string}
// invoice_reference: رقم الفاتورة المقروء بدل المعرّف الداخلي (أحمد 1:11 ص).
export interface AllocationView{invoice_id:string;amount:number;status:'partial'|'paid';invoice_reference?:string|null}
export interface PaymentView{payment_id:string;reference:string|null;amount:number;currency:Currency;allocations:AllocationView[];ledger_warning?:string}
// Settlement includes confirmed credit-note debt reductions (cash receipts remain separate).
/**
 * تعبير واحد للعكس المكتمل (صف عكس + إيصال) — مراجعة جيميناي v3: نفس التعبير كان مكرر في خمس ملفات،
 * وأي تعديل كان لازم يتعمل خمس مرات. `alias` هو الاسم المستعار لجدول payments في الاستعلام.
 */
/** `idExpr` هو تعبير معرّف الدفعة: 'p.id' أو 'a.payment_id'. */
export const paymentReversedSql = (idExpr: string) => `EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=${idExpr})`;
export const paymentNotReversedSql = (idExpr: string) => `NOT ${paymentReversedSql(idExpr)}`;
const CASH=`COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND ${paymentNotReversedSql('a.payment_id')}),0)`;
/**
 * مفاتيح حالة التسوية اللي الشاشة بتفلتر بيها — الخمسة بتوع اللجنة + «ملغاة».
 * «ملغاة» مش حالة تسوية (الملغاة مالهاش تسوية)، بس القايمة بتعرضها، فمن غير عدّادها
 * `sum(counts)` مايساويش `total` (طلب المنسق 4:08 م: مجموع العدّادات = إجمالي القايمة بالظبط).
 */
export const SETTLEMENT_FILTER_KEYS=['unsettled','partially_settled','settled_in_full','settled_by_credit','mixed_settlement','void'] as const;
/** فلتر حالة المستند (قرار أحمد 7 ديسمبر 2026): تابين في المنيو بيفلتروا فعلاً — «صادرة» = مش ملغاة، و«ملغاة» = الملغاة بس. */
export const DOCUMENT_FILTER_KEYS=['issued','void'] as const;
export type DocumentFilterKey=typeof DOCUMENT_FILTER_KEYS[number];
export type SettlementFilterKey=typeof SETTLEMENT_FILTER_KEYS[number];
export const INVOICE_ALLOCATED_SQL=`(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND ${paymentNotReversedSql('a.payment_id')}),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0))`;
const ALLOCATED = INVOICE_ALLOCATED_SQL;
/**
 * نفس تصنيف `invoiceState` (invoice-state.ts) مكتوب في SQL — بنفس ترتيب الشروط بالحرف.
 * ليه؟ الفلتر والعدّادات لازم يتحسبوا في نفس الاستعلام على نفس الصفوف، و`invoiceState` JS مش بيتنادى من SQL.
 * التطابق بين الاتنين مقفول بتست جدولي (`test/billing-settlement-filter.test.ts`) بيمشي على كل الحدود:
 * التست بينادي الدالة دي بأعمدة جدول مؤقت ويقارن كل صف بـ`invoiceStateOf`.
 */
export const settlementCaseSql=(cash:string=CASH,allocated:string=ALLOCATED,total='i.total',status='i.status')=>`CASE
 WHEN ${status}='void' THEN 'void'
 WHEN ${cash}>=${total} THEN 'settled_in_full'
 WHEN ${cash}=0 AND ${allocated}=0 THEN 'unsettled'
 WHEN ${cash}=0 AND ${total}-${allocated}=0 THEN 'settled_by_credit'
 WHEN ${cash}>0 AND (${allocated}-${cash})>0 AND ${total}-${allocated}<=0 THEN 'mixed_settlement'
 ELSE 'partially_settled' END`;
export const SETTLEMENT_CASE_SQL=settlementCaseSql();

export async function invoiceRows(db:D1Database,ids:string[]){
  return (await db.prepare(`SELECT i.id,i.family_id,i.currency,i.total,i.status,i.reference,${CASH} AS cash,${ALLOCATED} AS allocated FROM invoices i WHERE i.deleted_at IS NULL AND i.id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(ids)).all<InvoiceRow>()).results;
}
// Check the actual balance and family/status at commit time, not only a possibly same-millisecond timestamp.
export const ASSERT_INVOICE=`SELECT 1 FROM invoices i WHERE i.id=?1 AND i.family_id=?2 AND i.currency=?3 AND i.total=?4 AND i.status=?5 AND i.deleted_at IS NULL AND ${ALLOCATED}=?6`;
export async function byKey(db:D1Database,hash:string){
  return db.prepare('SELECT id,family_id,reference,amount,currency,request_hash,deleted_at,created_by FROM payments WHERE idempotency_key_hash=?1').bind(hash).first<PaymentRow>();
}
export async function paymentView(db:D1Database,p:PaymentRow):Promise<PaymentView>{
  // رقم الفاتورة المقروء بيتبعت بس لما يكون موجود: فاتورة من غير رقم مسجّل بتظهر «غير متاح» في الشاشة،
  // والقايمة مابتتغيرش شكلها لصفوف قديمة (كل الفواتير الصادرة عندها رقم من 0137/0139).
  const allocations=(await db.prepare('SELECT a.invoice_id,a.amount,a.invoice_status_after AS status,i.reference AS invoice_reference FROM payment_allocations a LEFT JOIN invoices i ON i.id=a.invoice_id WHERE a.payment_id=?1 AND a.deleted_at IS NULL ORDER BY a.invoice_id LIMIT 51').bind(p.id).all<AllocationView>()).results.map(({invoice_reference,...a})=>invoice_reference?{...a,invoice_reference}:a);
  const posted=await db.prepare("SELECT 1 FROM journal_entries WHERE source_type='payment' AND source_id=?1 AND status='posted' LIMIT 1").bind(p.id).first();
  return {payment_id:p.id,reference:p.reference??null,amount:p.amount,currency:p.currency,allocations,...(posted?{}:{ledger_warning:PAYMENT_WITHOUT_JOURNAL_WARNING})};
}
const CHAIN_ROOT_COL=(alias:string)=>`(SELECT dd.root_id FROM invoice_drafts dd JOIN invoice_draft_history hh ON hh.draft_id=dd.id AND hh.status='confirmed' WHERE hh.invoice_id=${alias}.id)`;
// الفلتر المشترك بين القايمة والعدّ: نفس الشرط بالحرف، عشان «1-80 / الإجمالي» يتحسب على نفس الفلاتر بالظبط.
// بحث نصي على السيرفر (q): رقم الفاتورة أو اسم الأسرة المسجّل وقت الإصدار. بيدخل في نفس الفلتر
// عشان العدّاد والندّافة يتحسبوا على نفس الشرط (عيب QA 5 ديسمبر: البحث كان بيفلتر الصفوف محليًا).
const likePattern=(v:string)=>'%'+v.replace(/[%_\\]/g,' ')+'%';
function listFilter(kind:'invoices'|'payments',family:string|null,status:string|null,ref:string|null,offset:number,review:string|null=null,q:string|null=null,cur:string|null=null,settlement:string|null=null,document:string|null=null){
  const binds:string[]=[];
  let sql='i.deleted_at IS NULL';
  if(q!==null&&q!==''){binds.push(likePattern(q));sql+=' AND (i.reference LIKE ?'+(offset+binds.length)+(kind==='invoices'?" OR i.family_name_snapshot LIKE ?"+(offset+binds.length):'')+')';}
  if(family!==null){binds.push(family);sql+=' AND i.family_id=?'+(offset+binds.length);}
  if(status!==null){binds.push(status);sql+=' AND i.status=?'+(offset+binds.length);}
  // فلتر العملة (عيب 7 ديسمبر: الشاشة كانت بتبعته والسيرفر بيرفضه كله بـfield_unknown).
  if(cur!==null){binds.push(cur);sql+=' AND i.currency=?'+(offset+binds.length);}
  if(ref!==null){binds.push(ref);sql+=' AND i.reference=?'+(offset+binds.length);}
  // فلتر «مراجعة مطلوبة» (QA المحاسب 5 ديسمبر): الفواتير الصادرة اللي لسه من غير علامة «تمت المراجعة». الملغاة مستثناة.
  if(review==='required')sql+=" AND i.status<>'void' AND NOT EXISTS(SELECT 1 FROM invoice_reviews rv WHERE rv.invoice_id=i.id)";
  // أحمد 6:54 م: الأصلية الملغاة بالرجوع لمسودة ما تظهرش في القايمة كعنصر منفصل — بس بشرط وجود حامل حي للسلسلة (مسودة بديلة مفتوحة أو فاتورة معاد إصدارها)، وإلا بتفضل ظاهرة عشان مفيش صف يختفي من غير طريق. الأصلية توصلها من شاشة المسودة ومن سجل التغييرات.
  // فلتر «ملغاة» صريح بيعرض الأصلية الملغاة كمان (بعلامة في الشاشة)، عشان مفيش فاتورة تختفي من غير طريق.
  const hideReturned=kind==='invoices'&&status!=='void'?" AND (i.status<>'void' OR NOT EXISTS(SELECT 1 FROM invoice_draft_history hr JOIN invoice_drafts dr ON dr.id=hr.draft_id WHERE hr.status='returned' AND dr.root_id="+CHAIN_ROOT_COL('i')+") OR (NOT EXISTS(SELECT 1 FROM invoice_drafts dl JOIN invoice_draft_state sl ON sl.draft_id=dl.id AND sl.status='draft' WHERE dl.root_id="+CHAIN_ROOT_COL('i')+") AND NOT EXISTS(SELECT 1 FROM invoice_draft_history cl JOIN invoice_drafts dcl ON dcl.id=cl.draft_id JOIN invoices i2 ON i2.id=cl.invoice_id AND i2.status<>'void' AND i2.deleted_at IS NULL WHERE cl.status='confirmed' AND cl.invoice_id<>i.id AND dcl.root_id="+CHAIN_ROOT_COL('i')+")))":'';
  if(kind==='invoices'&&status!=='void')sql+=hideReturned;
  // فلتر حالة التسوية (طلب المنسق 4:08 م): نفس التعبير اللي العدّادات بتتحسب بيه، فالشريحة والقايمة رقم واحد.
  if(kind==='invoices'&&settlement!==null){binds.push(settlement);sql+=' AND ('+SETTLEMENT_CASE_SQL+')=?'+(offset+binds.length);}
  // فلتر حالة المستند: «صادرة» = مش ملغاة، «ملغاة» = الملغاة. نفس تعبير التسوية، فالتاب والقايمة والعدّاد رقم واحد.
  if(kind==='invoices'&&document!==null)sql+=document==='issued'?" AND ("+SETTLEMENT_CASE_SQL+")<>'void'":" AND ("+SETTLEMENT_CASE_SQL+")='void'";
  return {sql,binds};
}
/**
 * فلتر تاريخ على **وقت القبض** (قايمة الدفعات بس). from/to تواريخ القاهرة، والحد الأعلى مفتوح
 * (to+1 يوم 00:00 القاهرة) عشان آخر يوم الشهر يبقى جوّه. بارامترات مرقّمة بتبدأ من startIndex
 * عشان ماتتعارضش مع ?1/?2 (cursor/limit) — SQLite بيدّي `?` المجهول رقم ٢ لو ?2 لسه ماتشافش.
 */
export const paymentPaidAtRange = (fromIso:string|null,toExclusiveIso:string|null,startIndex:number) => {
  let sql=''; const binds:string[]=[]; let i=startIndex;
  if(fromIso!==null){binds.push(fromIso);sql+=' AND i.paid_at>=?'+(i++);}
  if(toExclusiveIso!==null){binds.push(toExclusiveIso);sql+=' AND i.paid_at<?'+(i++);}
  return {sql,binds};
};

/** عدّ الصفوف على نفس فلاتر القايمة (من غير cursor/limit) — للندّافة «1-80 / الإجمالي». */
/**
 * عدّادات حالات التسوية على **نفس فلتر القايمة** (نفس `listFilter` بالحرف، بما فيه قاعدة إخفاء الأصلية الملغاة).
 * بتتحسب بـ`SETTLEMENT_CASE_SQL` — نفس التعبير اللي فلتر الشريحة بيستخدم — فالشريحة والقايمة والإجمالي
 * كلهم من استعلام واحد ومن نفس الصفوف، ومجموع العدّادات = إجمالي القايمة بحكم البناء.
 * التطابق مع `invoiceState` (اللي العرض بيقراها) مقفول بتست جدولي.
 */
export async function settlementCounts(db:D1Database,family:string|null,status:string|null=null,ref:string|null=null,review:string|null=null,q:string|null=null,cur:string|null=null){
  // من غير فلتر التسوية نفسه: كل شريحة بتعرض عدّادها هي، مش عدّاد الشريحة المختارة.
  const f=listFilter('invoices',family,status,ref,0,review,q,cur);
  const rows=(await db.prepare(`SELECT ${SETTLEMENT_CASE_SQL} AS k,COUNT(*) AS n FROM invoices i WHERE ${f.sql} GROUP BY k`).bind(...f.binds).all<{k:string|null;n:number}>()).results;
  const counts:Record<string,number>={};
  // «مفيش عدّاد لحالة صفر» (طلب المنسق): الحالات اللي مش موجودة مش بتتبعت أصلًا.
  for(const r of rows)if(r.k&&Number(r.n)>0)counts[r.k]=Number(r.n);
  return counts;
}
export async function countRows(db:D1Database,kind:'invoices'|'payments',family:string|null,status:string|null=null,ref:string|null=null,review:string|null=null,q:string|null=null,cur:string|null=null,fromIso:string|null=null,toExclusiveIso:string|null=null,settlement:string|null=null,document:string|null=null){
  const f=listFilter(kind,family,status,ref,0,review,q,cur,settlement,document),range=kind==='payments'?paymentPaidAtRange(fromIso,toExclusiveIso,1+f.binds.length):{sql:'',binds:[] as string[]};
  const row=await db.prepare('SELECT COUNT(*) AS n FROM '+kind+' i WHERE '+f.sql+range.sql).bind(...f.binds,...range.binds).first<{n:number}>();
  return Number(row?.n??0);
}
/** الفواتير «المستقبلية»: فترتها بعد شهر ترحيل قيد الإصدار — نفس قاعدة كشف الحساب (قرار 5 ديسمبر).
 *  الإجمالي لكل عملة على نفس فلاتر القايمة، عشان السطر يطابق اللي المستخدم شايفه مش الصفحة المحمّلة. */
export async function futureInvoiceTotals(db:D1Database,family:string|null,status:string|null=null,ref:string|null=null,review:string|null=null,q:string|null=null){
  const f=listFilter('invoices',family,status,ref,0,review,q);
  const rows=await db.prepare(`SELECT i.currency AS currency,COUNT(*) AS n,COALESCE(SUM(i.total),0) AS total FROM invoices i WHERE ${f.sql}
    AND i.status<>'void' AND substr(i.period_start,1,7)>(SELECT substr(MIN(j.posting_date),1,7) FROM journal_entries j
      WHERE j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted')
    GROUP BY i.currency`).bind(...f.binds).all<{currency:string;n:number;total:number}>();
  return rows.results.map(r=>({currency:r.currency,count:Number(r.n),total:Number(r.total)}));
}
export async function listRows(db:D1Database,kind:'invoices'|'payments',family:string|null,cursor:string,limit:number,status:string|null=null,ref:string|null=null,review:string|null=null,q:string|null=null,cur:string|null=null,fromIso:string|null=null,toExclusiveIso:string|null=null,settlement:string|null=null,document:string|null=null){
  // Invoices carry the settled amount (same ALLOCATED as the payment guards) so screens can show what is still due.
  // FIN-47: القايمة بترجع النقدي والمسدد منفصلين. قبل كده كانت بترجع المسدد باسم paid_amount، فأي عميل جديد كان هياخد ٧٠
  // لمكان ٣٠ في نفس الفاتورة اللي صورة الفاتورة بتقول عليها ٣٠ نقدي.
  // أول فاتورة مؤكدة في السلسلة: لما تختلف عن الصف نفسه يبقى الصف ده بديل معاد إصدارها والشاشة بتوصّل منه للأصلية الملغاة (0137).
  const ORIGIN=kind==='invoices'?",(SELECT c2.invoice_id FROM invoice_draft_history c2 JOIN invoice_drafts d2 ON d2.id=c2.draft_id WHERE c2.status='confirmed' AND d2.root_id="+CHAIN_ROOT_COL('i')+" ORDER BY c2.created_at ASC,c2.id ASC LIMIT 1) AS origin_invoice_id":'';
  // QA: الأصلية الملغاة اللي اترجعت لمسودة بتظهر في فلتر «ملغاة» بعلامة «اترجعت لمسودة — بديلتها رقم كذا»، فبنحتاج مرجع البديلة وهل فيه إرجاع أصلًا.
  const WAS_RETURNED=kind==='invoices'?",(SELECT 1 FROM invoice_draft_history hr2 JOIN invoice_drafts dr2 ON dr2.id=hr2.draft_id WHERE hr2.status='returned' AND dr2.root_id="+CHAIN_ROOT_COL('i')+" LIMIT 1) AS was_returned":'';
  const REPLACEMENT=kind==='invoices'?",(SELECT i3.reference FROM invoice_draft_history cr3 JOIN invoice_drafts dr3 ON dr3.id=cr3.draft_id JOIN invoices i3 ON i3.id=cr3.invoice_id AND i3.status<>'void' AND i3.deleted_at IS NULL WHERE cr3.status='confirmed' AND cr3.invoice_id<>i.id AND dr3.root_id="+CHAIN_ROOT_COL('i')+" ORDER BY cr3.created_at DESC,cr3.id DESC LIMIT 1) AS replacement_reference":'';
  // لقطة اسم الأسرة وقت الإصدار: القايمة بتعرضها زي المستند بالظبط (عيب QA 5 ديسمبر)، مش الاسم الحالي.
const cols=kind==='invoices'?`i.id,i.family_id,i.reference,i.period_start,i.period_end,i.due_date,i.invoice_date,i.currency,i.subtotal,i.discount_total,i.total,i.status,${CASH} AS cash,${ALLOCATED} AS allocated,${CREDIT_NOTE_SQL} AS credit_note_amount,${CREDIT_APPLIED_SQL} AS credit_applied_amount,i.family_name_snapshot,i.family_name_state_snapshot`+ORIGIN+WAS_RETURNED+REPLACEMENT:`i.id,i.family_id,i.reference,i.kind,i.amount,i.currency,i.paid_at,i.external_ref,${paymentReversedSql('i.id')} AS reversed,
  (SELECT r.mode FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=i.id ORDER BY s.created_at DESC LIMIT 1) AS reversal_mode,
  (SELECT s.created_at FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=i.id ORDER BY s.created_at DESC LIMIT 1) AS reversal_date,
  (SELECT r.amount FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=i.id ORDER BY s.created_at DESC LIMIT 1) AS reversal_amount,
  (SELECT d.posting_date FROM payment_posting_deferrals d WHERE d.payment_id=i.id) AS deferred_posting_date,
  (SELECT d.original_date FROM payment_posting_deferrals d WHERE d.payment_id=i.id) AS deferred_original_date,
  -- قرار المنسق ٧ ديسمبر ٢٠٢٦: السبب المخزّن + هل التأجيل مستنده قفل حقيقي. الشاشة مكانتش بتقرا الاتنين،
  -- وكانت بتكتب «استلام بعد إقفال الفترة» لأي صف تأجيل حتى لو مفيش شهر مقفول.
  (SELECT d.reason_code FROM payment_posting_deferrals d WHERE d.payment_id=i.id) AS deferred_reason_code,
  (SELECT x.valid FROM ledger_payment_posting_dates x WHERE x.source_id=i.id) AS deferred_evidence_valid,
  (NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.payment_id=i.id AND a.deleted_at IS NULL)) AS unallocated`;
  // Newest first: ULID order tracks creation order, so a fresh invoice or payment lands on page 1, not the last page.
  // 0140 (أحمد 12:48 ص): البحث برقم الفاتورة المخزّن — الشاشات بتقبل الرقم أو المعرّف الداخلي، والمعرّف مايتعرضش للموظف.
  const f=listFilter(kind,family,status,ref,2,review,q,cur,settlement,document);
  const range=kind==='payments'?paymentPaidAtRange(fromIso,toExclusiveIso,3+f.binds.length):{sql:'',binds:[] as string[]};
  const sql=kind==='invoices'
    ?'SELECT '+cols+' FROM invoices i WHERE (?1=\'\' OR (COALESCE(i.invoice_date,\'\'),i.id)<((SELECT COALESCE(c.invoice_date,\'\') FROM invoices c WHERE c.id=?1),?1)) AND '+f.sql+' ORDER BY COALESCE(i.invoice_date,\'\') DESC,i.id DESC LIMIT ?2'
    :'SELECT '+cols+' FROM '+kind+' i WHERE (?1=\'\' OR i.id<?1) AND '+f.sql+range.sql+' ORDER BY i.id DESC LIMIT ?2';
  return (await db.prepare(sql).bind(cursor,limit,...f.binds,...range.binds).all<{id:string}>()).results;
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Until the integrator approves the historical cutover, do not introduce API spend into the legacy store for a currency already represented in Billing.
export const NO_META_BILLING_ACCOUNT="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ad_spend_accounts WHERE platform='meta' AND currency=?1)";
export async function hasMetaBillingAccount(db:D1Database,currency:string){return !(await db.prepare(NO_META_BILLING_ACCOUNT).bind(currency).first());}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// reviewed by ChatGPT and Gemini only, not an independent human review
const TASK_PAYMENT_FROM = `FROM payments p WHERE p.id=?1 AND p.kind='payment' AND p.deleted_at IS NULL AND ${paymentNotReversedSql('p.id')}`;
export const ASSERT_TASK_PAYMENT = `SELECT 1 ${TASK_PAYMENT_FROM} AND p.family_id=?2 AND p.amount=?3 AND p.currency=?4 AND p.created_at=?5`;
export async function taskPayment(db:D1Database,id:string):Promise<(PaymentRow & {created_at:string})|null>{
  return db.prepare(`SELECT p.id,p.family_id,p.amount,p.currency,p.request_hash,p.deleted_at,p.created_at ${TASK_PAYMENT_FROM}`).bind(id).first<PaymentRow & {created_at:string}>();
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Money logic reviewed by ChatGPT and Gemini only, not an independent human review.
export interface MonthlyRevenueRow{currency:Currency;gross_received:number;refunded:number;refunded_from_credit:number;reversed_cash:number;reversed_to_credit:number;net:number}
// Net revenue = cash received - refunds - sealed payment reversals (cash_correction and to_credit), each counted in its own Cairo month. to_credit is also deducted (it becomes a family credit, not earned revenue) and is shown on its own line. A cash refund paid out of reversal credit (refunds.credit_lot_id points at a payment_reversal lot) is NOT deducted again — the money already left revenue when the payment moved to credit — it shows on its own refunded_from_credit line instead. Legacy refund-kind payments stay unsupported.
export async function monthlyRevenueRows(db:D1Database,from:string,to:string):Promise<MonthlyRevenueRow[]>{
  try{
    const {results}=await db.prepare(`
      SELECT currency,CAST(SUM(gross_received) AS TEXT) AS gross_received,CAST(SUM(refunded) AS TEXT) AS refunded,CAST(SUM(refunded_from_credit) AS TEXT) AS refunded_from_credit,CAST(SUM(reversed_cash) AS TEXT) AS reversed_cash,CAST(SUM(reversed_credit) AS TEXT) AS reversed_credit,MAX(legacy) AS legacy
      FROM (
        SELECT currency,amount AS gross_received,0 AS refunded,0 AS refunded_from_credit,0 AS reversed_cash,0 AS reversed_credit,0 AS legacy FROM payments WHERE kind='payment' AND deleted_at IS NULL AND paid_at>=?1 AND paid_at<?2
        UNION ALL
        SELECT f.currency,0,CASE WHEN EXISTS(SELECT 1 FROM credit_balance_lots l WHERE l.id=f.credit_lot_id AND l.source_type='payment_reversal') THEN 0 ELSE f.amount END,CASE WHEN EXISTS(SELECT 1 FROM credit_balance_lots l WHERE l.id=f.credit_lot_id AND l.source_type='payment_reversal') THEN f.amount ELSE 0 END,0,0,0 FROM refunds f WHERE f.created_at>=?1 AND f.created_at<?2
        UNION ALL
        SELECT f.currency,0,CASE WHEN EXISTS(SELECT 1 FROM credit_balance_lots l WHERE l.id=f.credit_lot_id AND l.source_type='payment_reversal') THEN 0 ELSE -f.amount END,CASE WHEN EXISTS(SELECT 1 FROM credit_balance_lots l WHERE l.id=f.credit_lot_id AND l.source_type='payment_reversal') THEN -f.amount ELSE 0 END,0,0,0 FROM refunds f JOIN refund_cancellation_receipts rc ON rc.refund_id=f.id WHERE rc.completed_at>=?1 AND rc.completed_at<?2 AND (f.credit_lot_id IS NULL OR EXISTS(SELECT 1 FROM credit_lot_restores z WHERE z.refund_id=f.id))
        UNION ALL
        SELECT currency,0,0,0,0,0,1 FROM payments WHERE kind='refund' AND deleted_at IS NULL AND ((paid_at>=?1 AND paid_at<?2) OR (created_at>=?1 AND created_at<?2))
        UNION ALL
        SELECT r.currency,0,0,0,CASE WHEN r.mode='cash_correction' THEN r.amount ELSE 0 END,CASE WHEN r.mode='to_credit' THEN r.amount ELSE 0 END,0 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE s.created_at>=?1 AND s.created_at<?2
      ) GROUP BY currency`).bind(from,to).all<{currency:Currency;gross_received:string;refunded:string;refunded_from_credit:string;reversed_cash:string;reversed_credit:string;legacy:number}>();
    if(results.some(r=>!CURRENCIES.includes(r.currency)||r.legacy!==0))return conflict('monthly revenue contains unsupported financial facts');
    return CURRENCIES.map(currency=>{
      const r=results.find(v=>v.currency===currency);
      if(!r)return {currency,gross_received:0,refunded:0,refunded_from_credit:0,reversed_cash:0,reversed_to_credit:0,net:0};
      const parts=[r.gross_received,r.refunded,r.refunded_from_credit,r.reversed_cash,r.reversed_credit];
      const [gross_received,refunded,refunded_from_credit,reversed_cash,reversed_to_credit]=parts.map(Number) as [number,number,number,number,number];
      if(parts.some(v=>!/^-?\d+$/.test(v))||![gross_received,refunded,refunded_from_credit,reversed_cash,reversed_to_credit].every(Number.isSafeInteger))return conflict('monthly revenue amount outside safe integer range');
      return {currency,gross_received,refunded,refunded_from_credit,reversed_cash,reversed_to_credit,net:gross_received-refunded-reversed_cash-reversed_to_credit};
    });
  }catch(e){if(/integer overflow/i.test(String(e)))return conflict('monthly revenue amount outside safe integer range');throw e;}
}

/** للمساعد (billing.read كامل بس): الفواتير المفتوحة اللي عدّى ميعادها، مجمعة بالعملة. */
export async function overdueSummaryForAssistant(db: D1Database, today: string) {
  const { results } = await db.prepare(`SELECT i.currency AS currency, COUNT(*) AS n, CAST(SUM(MAX(i.total-${ALLOCATED},0)) AS TEXT) AS total FROM invoices i WHERE i.deleted_at IS NULL AND i.status IN ('open','partial') AND i.due_date < ?1 GROUP BY i.currency`).bind(today).all<{ currency: string; n: number; total: string }>();
  return results;
}

/** نقدي مدفوع (تخصيصات دفعات غير معكوسة) وإشعارات دائنة ورصيد أسرة مطبق، ومجموعهم المسدد، لفاتورة واحدة؛ قراءة بس. */
export async function invoiceSettlement(db:D1Database,id:string){
  // المكوّنات منفصلة (FIN-47): «مدفوع نقدًا» غير «رصيد الأسرة» غير «إشعار دائن». جمعهم في رقم واحد بيخلي الصورة تطبع
  // «مسدد من الرصيد» لفاتورة اتخصمت بإشعار دائن، وده غلط.
  const r=await db.prepare(`SELECT COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND ${paymentNotReversedSql('a.payment_id')}),0) AS cash,COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0) AS creditNote,COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0) AS creditApplied,${ALLOCATED} AS allocated FROM invoices i WHERE i.id=?1 AND i.deleted_at IS NULL`).bind(id).first<{cash:number;creditNote:number;creditApplied:number;allocated:number}>();
  return r&&[r.cash,r.creditNote,r.creditApplied,r.allocated].every(Number.isSafeInteger)?r:null;
}
