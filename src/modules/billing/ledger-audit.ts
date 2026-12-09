// M25 (master plan): owner-only read of the existing audit log for ledger source switches, month lock/reopen and account catalog changes.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { effectiveScope } from '../../contracts/effective-grants';
import type { Ctx } from './service';
import { fields,ledgerReadAuth } from './ledger-common';
import { invalid, isId } from './validation';
import { addDays, CAIRO_TZ, isIsoDate, zonedToUtc } from '../../shared/time';
// أحداث الفاتورة (رِلي المنسق 7:13 م): void/return_to_draft/reissue — بتتبع رؤية الفاتورة نفسها مش بوابة المالك (قرار المنسق، أحمد يقدر يعكسه).
// invoice_drafts اتشالت من السجل خالص (رِلي المنسق 7:23 م): سطر reissue بيقول إن المسودة البديلة اتعملت وبأي مرجع، وسطر إنشاء المسودة مكرر. وأحداث update/merge على الفواتير محاسبة داخلية بتتخفى من الشاشة دي (مش بتمسح من الجدول).
// P10 (QA 5 ديسمبر): أحداث المسودات (حفظ/إلغاء/استبدال) بقت جزء من السجل، مش مخفية.
// P10-تكملة (QA المرحلة 2، 5 ديسمبر): الدفعات وتخصيصها وتطبيق الرصيد كانت مش ظاهرة في السجل خالص — الكيانات بقت مسموحة.
// حذف تعليق من الشاتر (QA 5 ديسمبر): الصف بيتكتب في audit_log جوّه نفس الترانزاكشن، فلازم يبان في السجل.
// صفوف الإنشاء (كل تغيير نظام بيكتب صف) مستثناة عشان الخط الزمني مايتكررش مرتين.
// QA المحاسب (7 ديسمبر 2026): عكس الدفعة كان بيتكتب في audit_log ومش ظاهر في السجل خالص — الكيان بقى مسموح.
// قرار أحمد 7 ديسمبر 2026 (8:41 م): قبول بند المطابقة كان بيتكتب في audit_log ومش ظاهر في السجل خالص —
// الكيانين بقوا مسموحين (عيب أ عند جيميناي: ٥٠٠ حدث في السجل ومفيش ولا حدث قبول).
const ENTITIES=['financial_source_types','period_lock_actions','ledger_accounts','invoices','invoice_notes','invoice_drafts','invoice_draft_history','payments','payment_allocations','payment_reversals','credit_applications','credit_notes','credit_note_history','entity_messages','ledger_reconciliation_acceptances','ledger_reconciliation_acceptance_codes'] as const;
const ENTITY_SET=new Set<string>(ENTITIES);
interface Row{id:string;at:string;actor:string;actor_name:string|null;entity:string;action:string;source_code:string|null;account_code:string|null;invoice_ref:string|null;before_json:string|null;after_json:string|null;reason:string|null}
const parse=(t:string|null)=>{if(t===null)return null;try{const v=JSON.parse(t);return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;}catch{return null;}};
/** فلتر سجل المراجعة (٩ ديسمبر ٢٠٢٦، عيب QA R-49: السجل كان بيتقرأ بالعين): نوع الحدث، المستخدم، الفترة بتواريخ القاهرة، وبحث نصي.
 *  كله على نفس المسار — مفيش مسار قراءة جديد للفلترة. الفلترة على السيرفر، فالعدّ والترقيم بيتقاسوا على نفس الشرط. */
export interface AuditQuery{limit:number;after:string|null;entity:string|null;entityId:string|null;actor:string|null;/** ISO (بداية اليوم بتوقيت القاهرة) */from:string|null;/** ISO (بداية اليوم اللي بعد «إلى») */to:string|null;q:string|null}
// Date.parse('2026-02-30') بيرجع تاريخ صحيح (٢ مارس) — فحص اليوم لازم يكون بالتقويم مش بـ Date.parse.
const isDay=(s:unknown):s is string=>isIsoDate(s);
/** Newest first. The cursor is the last row's "<at>|<id>"; rows are never changed or hidden — one fold: a replacement draft's create row is told by the reissue line itself (رِلي المنسق 7:22 م), so it is not repeated. */
export async function readLedgerAudit(ctx:Ctx,input:unknown){
  await ledgerReadAuth(ctx);
  const v=fields(input,['limit','after','entity','entity_id','actor','from','to','q']);
  const limit=v.limit,after=v.after,entity=v.entity,entityId=v.entity_id,actor=v.actor,fromRaw=v.from,toRaw=v.to,qRaw=v.q;
  if(typeof limit!=='number'||!Number.isSafeInteger(limit)||limit<1||limit>100)return invalid('invalid audit limit');
  if(after!==null&&(typeof after!=='string'||after.length>80||!/^[0-9TZ:.\-]+\|[A-Za-z0-9_\-]+$/.test(after)))return invalid('invalid audit cursor');
  // فلتر الكيان (قرار أحمد 1:40 ص): نفس المسار بيرجع أحداث فاتورة واحدة لشاتر صفحة الفاتورة، مفيش مسار جديد.
  // ٩ ديسمبر ٢٠٢٦: النوع لوحده بقى فلتر كمان — الشاشة بتختار «نوع الحدث» من غير معرّف سجل.
  if(entityId!==null){
    if(typeof entity!=='string'||typeof entityId!=='string'||!ENTITY_SET.has(entity)||entityId.length>64||!/^[A-Za-z0-9_\-]+$/.test(entityId))return invalid('invalid audit entity filter');
  }else if(entity!==null&&(typeof entity!=='string'||!ENTITY_SET.has(entity)))return invalid('invalid audit entity filter');
  // المستخدم: 'system' أو معرّف مستخدم موجود فعلًا. أي قيمة تانية 400 — الفلتر الغلط مايتحوّلش لسجل فاضي يبان كأنه الحقيقة.
  // (المعرّفات مش ULID بالضرورة: بعض الحسابات القديمة معرّفها قصير، فبنفحص الوجود في users بدل الشكل.)
  if(actor!==null&&actor!=='system'){
    if(typeof actor!=='string'||!/^[A-Za-z0-9_\-]{1,64}$/.test(actor))return invalid('معرّف المستخدم في الفلتر مش بالشكل المطلوب. اختار المستخدم من القايمة.','field_invalid_format','actor');
    if(!await ctx.db.prepare('SELECT 1 AS ok FROM users WHERE id=?1').bind(actor).first())return invalid('المستخدم المختار مش موجود. اختار مستخدم من القايمة.','field_invalid_format','actor');
  }
  if(fromRaw!==null&&!isDay(fromRaw))return invalid('تاريخ البداية مش تاريخ صحيح (YYYY-MM-DD).','field_invalid_format','from');
  if(toRaw!==null&&!isDay(toRaw))return invalid('تاريخ النهاية مش تاريخ صحيح (YYYY-MM-DD).','field_invalid_format','to');
  if(fromRaw!==null&&toRaw!==null&&fromRaw>toRaw)return invalid('بداية الفلتر بعد نهايته. صحّح التاريخين وجرّب تاني.','field_invalid_format','from');
  const search=qRaw===null?null:typeof qRaw==='string'?qRaw.trim():invalid('invalid audit search','field_invalid_format','q');
  if(search!==null&&(search.length===0||search.length>60))return invalid('البحث من حرف واحد لـ60 حرف.','field_invalid_format','q');
  // تواريخ القاهرة زي قايمة الدفعات: البداية 00:00 من اليوم، والنهاية بداية اليوم اللي بعده (حد أعلى مفتوح).
  return auditPage(ctx,{limit,after,entity:entity as string|null,entityId:entityId as string|null,actor:actor as string|null,
    from:fromRaw===null?null:zonedToUtc(fromRaw,'00:00',CAIRO_TZ).toISOString(),
    to:toRaw===null?null:zonedToUtc(addDays(toRaw,1),'00:00',CAIRO_TZ).toISOString(),q:search});
}
/** قايمة المنفّذين اللي لهم صفوف في السجل (٩ ديسمبر ٢٠٢٦): فلتر «المستخدم» بيعرض أسماء من قاموس المستخدمين، مش معرّفات خام.
 *  نفس شرط السجل بالحرف — عشان الفلتر مايعرضش منفّذ صفوفه مخفية من الشاشة. */
export async function readLedgerAuditActors(ctx:Ctx){
  await ledgerReadAuth(ctx);
  const w=auditWhere({limit:1,after:null,entity:null,entityId:null,actor:null,from:null,to:null,q:null});
  const rows=(await ctx.db.prepare(`SELECT a.actor,u.name AS actor_name,COUNT(*) AS n ${AUDIT_FROM} WHERE ${w.sql} GROUP BY a.actor ORDER BY n DESC,a.actor LIMIT 200`).bind(...w.binds).all<{actor:string;actor_name:string|null;n:number}>()).results;
  return {actors:rows.map(r=>({value:r.actor.startsWith('user:')?r.actor.slice(5):'system',name:r.actor_name,count:r.n}))};
}
/** حد صفحة سجل الفاتورة: رقم واحد للصفحة، مش رقم ثابت في الكود بيتقفل عليه الموظف (قرار المالك ٨ ديسمبر ٢٠٢٦). */
export const INVOICE_ACTIVITY_LIMIT=50;
/** شروط سجل الفاتورة في مكان واحد: استعلام الصفوف واستعلام العد بيستخدموا **نفس النص بالحرف**
 *  (قاعدة المالك ٨ ديسمبر ٢٠٢٦: لو الشرطين اختلفوا ولو بحرف، الرقم يبقى كداب). ?1 = الفاتورة، ?2 = معرّفات الدفعات. */
const INVOICE_ACTIVITY_WHERE=`(
     (a.entity='invoices' AND a.entity_id=?1 AND a.action NOT IN ('update','merge'))
     OR (a.entity='payment_allocations' AND json_extract(a.after_json,'$.invoice_id')=?1)
     OR (a.entity='payments' AND a.entity_id IN (SELECT value FROM json_each(?2)))
     OR (a.entity='credit_applications' AND json_extract(a.after_json,'$.invoice_id')=?1)
     OR (a.entity='credit_notes' AND json_extract(a.after_json,'$.invoice_id')=?1 AND a.action<>'update')
     OR (a.entity='credit_note_history' AND a.action<>'draft' AND a.entity_id IN (SELECT h.id FROM credit_note_history h JOIN credit_notes n ON n.id=h.note_id WHERE n.invoice_id=?1))
   )`;
/** أحداث فاتورة واحدة لشاتر صفحة الفاتورة: صلاحية قراءة القيد المستقلة (billing.readLedger) — المالك أو أدمن مستوفي بوابة الحسابات.
 *  الصفحة بمؤشر (at,id) بنفس ترتيب السجل: after=<at>|<id>، والرد بيرجّع الإجمالي ومؤشر الصفحة اللي بعدها. */
export async function readInvoiceActivity(ctx:Ctx,invoiceId:string,limit:number=INVOICE_ACTIVITY_LIMIT,after:string|null=null){
  const p=ctx.auth.principal;
  // قرار 5 ديسمبر 2026 (فحص QA للمحاسب): البوابة على الصلاحية مش على اسم الدور — المحاسب عنده billing.readLedger بس كان بياخد 403 على سجل الفاتورة.
  if(p.kind!=='user'||effectiveScope(p,'billing.readLedger')!=='all')throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)return invalid('invalid activity limit');
  let at:string|null=null,id:string|null=null;
  if(after!==null){if(typeof after!=='string'||after.length>80||!/^[0-9TZ:.\-]+\|[A-Za-z0-9_\-]+$/.test(after))return invalid('invalid activity cursor');[at,id]=after.split('|') as [string,string];}
  return invoiceActivityPage(ctx,limit,invoiceId,at,id);
}
/** سجل الفاتورة الشامل (QA المرحلة 2، 5 ديسمبر): أحداث الفاتورة نفسها + الدفعات وتخصيصاتها وتطبيقات الرصيد والإشعارات الدائن المرتبطة بيها. */
async function invoiceActivityPage(ctx:Ctx,limit:number,invoiceId:string,at:string|null=null,id:string|null=null){
  // أداء (QA 5 ديسمبر): الاستعلام القديم كان بيعمل json_extract جوه subquery على كل صف. بنجيب معرّفات الدفعات
  // في استعلام صغير على كيان التخصيصات بس، وبعدها استعلام واحد نهائي بمعرّفات جاهزة.
  const payIds=(await ctx.db.prepare("SELECT DISTINCT json_extract(after_json,'$.payment_id') AS pid FROM audit_log WHERE entity='payment_allocations' AND json_extract(after_json,'$.invoice_id')=?1").bind(invoiceId).all<{pid:string|null}>()).results.map(r=>r.pid).filter((v):v is string=>!!v);
  const payJson=JSON.stringify(payIds);
  const r=await ctx.db.prepare(`SELECT a.id,a.at,a.actor,u.name AS actor_name,a.entity,a.action,s.code AS source_code,l.code AS account_code,i.reference AS invoice_ref,a.before_json,a.after_json,a.reason
   FROM audit_log a LEFT JOIN users u ON a.actor LIKE 'user:%' AND u.id=substr(a.actor,6)
   LEFT JOIN financial_source_types s ON a.entity='financial_source_types' AND s.id=a.entity_id LEFT JOIN ledger_accounts l ON a.entity='ledger_accounts' AND l.id=a.entity_id
   LEFT JOIN invoices i ON a.entity='invoices' AND i.id=a.entity_id
   WHERE ${INVOICE_ACTIVITY_WHERE} AND (?3 IS NULL OR a.at<?3 OR (a.at=?3 AND a.id<?4))
   ORDER BY a.at DESC,a.id DESC LIMIT ?5`).bind(invoiceId,payJson,at,id,limit+1).all<Row>();
  const total=(await ctx.db.prepare(`SELECT COUNT(*) AS n FROM audit_log a WHERE ${INVOICE_ACTIVITY_WHERE}`).bind(invoiceId,payJson).first<{n:number}>())?.n??0;
  const shown=r.results.slice(0,limit);
  return {events:shown.map(x=>({id:x.id,at:x.at,actor:x.actor,actor_name:x.actor_name,entity:x.entity,action:x.action,source_code:x.source_code,account_code:x.account_code,reference:x.invoice_ref,before:safeValues(parse(x.before_json)),after:safeValues(parse(x.after_json)),reason:x.reason})),total,next_cursor:r.results.length>limit?shown[shown.length-1]!.at+'|'+shown[shown.length-1]!.id:null};
}
// الحقول شديدة الحساسية: بتتشال بالكامل من الرد لغير المخوّل (مفيش قيمة حديثة ولا قديمة)، والقيم المسموحة بس هي اللي بتخرج.
// QA 5 ديسمبر: السبب المكتوب بيد الموظف وقت الإرجاع لمسودة (reason_text) لازم يوصل للسجل — من غيره السطر كان بيقول «سبب تاني» بدل السبب الحقيقي.
const SAFE_KEYS=new Set(['status','reference','total','amount','currency','reason_code','reason_text','returned_as_credit','debt_reduction','credit_amount']);
function safeValues(v:Record<string,unknown>|null){if(v===null)return null;const out:Record<string,unknown>={};for(const [k,x] of Object.entries(v))if(SAFE_KEYS.has(k))out[k]=x;return out;}
const AUDIT_SELECT=`SELECT a.id,a.at,a.actor,u.name AS actor_name,a.entity,a.action,s.code AS source_code,l.code AS account_code,i.reference AS invoice_ref,a.before_json,a.after_json,a.reason`;
const AUDIT_FROM=`FROM audit_log a LEFT JOIN users u ON a.actor LIKE 'user:%' AND u.id=substr(a.actor,6)
   LEFT JOIN financial_source_types s ON a.entity='financial_source_types' AND s.id=a.entity_id LEFT JOIN ledger_accounts l ON a.entity='ledger_accounts' AND l.id=a.entity_id
   LEFT JOIN invoices i ON a.entity='invoices' AND i.id=a.entity_id`;
// الصفوف اللي مش بتعرض في السجل. العدّ والفلترة بيستخدموها هي كمان، فالمجموع بيطابق اللي بيتعرض.
const AUDIT_HIDDEN=`NOT (a.entity='invoices' AND a.action IN ('update','merge'))
   AND NOT (a.entity='invoice_draft_history' AND a.action='draft')
   AND NOT (a.entity='credit_notes' AND a.action='update')
   AND NOT (a.entity='credit_note_history' AND a.action='draft')
   AND NOT (a.entity='entity_messages' AND a.action='create')
   -- صفوف الإنشاء على كيان القبول مطويّة زي أي صف create تاني (سطر 12): الحدث على المستند بيقول كل حاجة،
   -- والقبول بيكتب صفين إنشاء (المرساة + الكود) فالسجل كان هيبقى ٣ سطور لكل قبول واحد.
   AND NOT (a.entity IN ('ledger_reconciliation_acceptances','ledger_reconciliation_acceptance_codes') AND a.action='create')`;
/** شرط السجل في مكان واحد: صفوف الصفحة والعدّ بيستخدموا **نفس النص بالحرف** (قاعدة ٨ ديسمبر ٢٠٢٦: لو اختلفوا ولو بحرف، الرقم يبقى كداب). */
function auditWhere(q:AuditQuery){
  const binds:unknown[]=[];const p=(v:unknown)=>{binds.push(v);return '?'+binds.length;};
  const parts=[`a.entity IN (${ENTITIES.map(e=>p(e)).join(',')})`];
  if(q.after!==null){const [at,id]=q.after.split('|') as [string,string];const atP=p(at),idP=p(id);parts.push(`(a.at<${atP} OR (a.at=${atP} AND a.id<${idP}))`);}
  if(q.entity!==null&&q.entityId!==null){const eP=p(q.entity),idP=p(q.entityId);parts.push(`a.entity=${eP} AND a.entity_id=${idP}`);}
  else if(q.entity!==null)parts.push(`a.entity=${p(q.entity)}`);
  if(q.actor==='system')parts.push(`a.actor NOT LIKE 'user:%'`);
  else if(q.actor!==null)parts.push(`a.actor=${p('user:'+q.actor)}`);
  if(q.from!==null)parts.push(`a.at>=${p(q.from)}`);
  if(q.to!==null)parts.push(`a.at<${p(q.to)}`);
  // بحث نصي واحد على اللي بيتعرض وعلى لقطات الحدث: رقم الفاتورة، اسم المنفّذ، السبب، والحقول المحفوظة.
  if(q.q!==null){const like=p('%'+q.q+'%');parts.push(`(i.reference LIKE ${like} OR u.name LIKE ${like} OR a.reason LIKE ${like} OR a.after_json LIKE ${like} OR a.before_json LIKE ${like})`);}
  return {sql:parts.join(' AND ')+' AND '+AUDIT_HIDDEN,binds};
}
async function auditPage(ctx:Ctx,q:AuditQuery){
  const w=auditWhere(q),limitP='?'+(w.binds.length+1);
  const r=await ctx.db.prepare(`${AUDIT_SELECT} ${AUDIT_FROM} WHERE ${w.sql} ORDER BY a.at DESC,a.id DESC LIMIT ${limitP}`).bind(...w.binds,q.limit+1).all<Row>();
  // العدّ على الفلتر كله من غير المؤشر: المؤشر بيقول منين نكمّل القراءة، مش شرط على المجموعة (وإلا الإجمالي يقل كل صفحة).
  const c=auditWhere({...q,after:null});
  const total=(await ctx.db.prepare(`SELECT COUNT(*) AS n ${AUDIT_FROM} WHERE ${c.sql}`).bind(...c.binds).first<{n:number}>())?.n??0;
  const shown=r.results.slice(0,q.limit);
  return {events:shown.map(x=>({id:x.id,at:x.at,actor:x.actor,actor_name:x.actor_name,entity:x.entity,action:x.action,source_code:x.source_code,account_code:x.account_code,reference:x.invoice_ref,before:parse(x.before_json),after:parse(x.after_json),reason:x.reason})),total,next_cursor:r.results.length>q.limit?shown[shown.length-1]!.at+'|'+shown[shown.length-1]!.id:null};
}
