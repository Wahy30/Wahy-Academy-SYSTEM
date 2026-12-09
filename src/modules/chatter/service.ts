// الشاتر الموحد (طلب أحمد 3 ديسمبر 2026): جدول رسائل واحد لكل الكيانات، مدموج مع سجل التدقيق الموجود.
// - `kind` تلات قيم بس: message (رسالة بشرية) · note (ملاحظة داخلية) · system (صف مولّد آليًا).
// - صفوف `system` بتتولد في **نفس ترانزاكشن** الإجراء اللي بتوصفه (اعتماد/إلغاء/سداد) عن طريق `systemRow()` —
//   اللي بتنده عليها وحدة تانية وتمرّرها لـ`ctx.tx.run` بتاعها، فالشارد مبيبقاش كذاب لو الإجراء فشل.
// - `meta` بيانات منظمة مش نص حر: `[{field,label,from,to}]` للعرض بنفس شكل أودو وتقدر تتقري آليًا.
// - الشاتر مش لحظي (مفيش bus): الواجهة بتعيد الجلب بعد كل إجراء.
import { ApiError, type Authorization } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { Permission } from '../../contracts/permissions';
import { effectiveScope } from '../../contracts/effective-grants';
import { scopeWhere } from '../families/queries';
import { subscriptionScopeWhere } from '../subscriptions/queries';
import { trialScopeWhere } from '../trials/queries';
import { teacherScopeWhere } from '../teachers/queries';
import type { AppendWriter, AuditEntry, Tx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';

import {ENTITY_TYPES,CHATTER_DOMAIN,isChatterEntity,type EntityType} from '../../contracts/chatter-access';
import { auditActionText, auditEntityLabel, CHATTER_AUDIT_FILTER } from '../../shared/audit-labels';
import { CREATE_DIFF_LIMIT, DIFF_LIMIT, diffMeta, reasonMeta, type MetaField } from '../../shared/audit-diff';
export {ENTITY_TYPES,type EntityType} from '../../contracts/chatter-access';
export type { MetaField };
export const KINDS = ['message', 'note', 'system'] as const;
export type Kind = (typeof KINDS)[number];
export const BODY_MAX = 4000;

/** صلاحية القراءة/الكتابة لكل نوع كيان — نفس صلاحيات الشاشة اللي بيعرضها، مش صلاحية شاتر منفصلة تفتح باب أوسع. */


export interface Ctx { db: D1Database; tx: Tx; auth: Authorization; now: Date }
export interface Message {
  id: string; entity_type: EntityType; entity_id: string; kind: Kind; body: string;
  meta: MetaField[] | null; author: string; author_name: string | null; created_at: string;
}

const isEntityType=isChatterEntity;
/** نوع الكيان في الشاتر ← اسم الجدول في audit_log (سجل المراجعة). الكيانات اللي مالهاش سجل مالهاش مدخل هنا. */
/** جدول الكيان نفسه في audit_log (للتمييز بين «حدث الكيان» و«حدث مستند تابع» في نص السطر). */
const AUDIT_ENTITY: Partial<Record<EntityType,string>>={family:'families',child:'children',subscription:'subscriptions',trial:'trials',teacher:'teachers',invoice:'invoices',invoice_draft:'invoice_drafts',payment:'payments',credit_note:'credit_notes',
  // الأنواع اللي اتضافت ٨ ديسمبر ٢٠٢٦: اسم الجدول اللي سجل المراجعة بيكتب فيه
  expense:'expenses',payroll_payment:'payroll_payments',staff_member:'staff_members',user:'users',settings:'settings',
  period_lock:'period_lock_actions',reconciliation_item:'reconciliation_issues',journal_entry:'journal_entries',lesson:'lessons',old_chat:'old_chats',
  payment_link:'payment_links',family_contact:'family_contacts',task:'tasks'};
/**
 * نطاق سجل المراجعة لكل كيان شاتر: الكيان نفسه **+ أحداث مستنداته المرتبطة** (نمط أودو).
 * العلاقة من الجداول نفسها، مش نسخ ولا جدول جديد — والأسرة بتشوف فواتيرها ودفعاتها وإشعاراتها الدائنة واشتراكاتها وأطفالها.
 */
function auditScope(entityType:EntityType,id:string,auth:Authorization):{sql:string;params:unknown[]}|null{
  const parts:{sql:string;params:unknown[]}[]=[];
  const own=(entity:string)=>parts.push({sql:`(a.entity = '${entity}' AND a.entity_id = ?)`,params:[id]});
  switch(entityType){
    case 'family': {
      own('families');
      const actor = auth.principal.kind === 'user' ? `user:${auth.principal.userId}` : null;
      /**
       * مستند تابع بيظهر في سجل الأسرة بس لو المشاهد عنده قراءة نوعه، وبنطاق النوع نفسه مش نطاق الأسرة:
       * «all» بيشوف مستندات الأسرة كلها، و«own» بيشوف اللي هو مالكه/مسجّله بس (الأسرة المسندة له أو الصف اللي هو كتبه).
       */
      const doc = (table: string, type: EntityType, ownCol?: string) => {
        if (!canRead(auth, type)) return;
        const scope = effectiveScope(auth.principal, CHATTER_DOMAIN[type].read);
        if (!scope) return;
        if (scope === 'all') { parts.push({sql:`(a.entity = '${table}' AND a.entity_id IN (SELECT id FROM ${table} WHERE family_id = ?))`,params:[id]}); return; }
        // «مالكها/مسجّلها»: الصف اللي هو كتبه، أو الحدث اللي هو عمله **على صف من الأسرة دي** —
        // فرع الفاعل لازم يتقيّد بالأسرة، وإلا سيلز يشوف في تايم لاين أسرته أحداث عملها هو على مستندات أسر تانية.
        if (ownCol && actor) { parts.push({sql:`(a.entity = '${table}' AND (a.entity_id IN (SELECT id FROM ${table} WHERE family_id = ? AND ${ownCol} = ?) OR (a.actor = ? AND a.entity_id IN (SELECT id FROM ${table} WHERE family_id = ?))))`,params:[id,actor,actor,id]}); return; }
        if (actor) parts.push({sql:`(a.entity = '${table}' AND a.entity_id IN (SELECT id FROM ${table} WHERE family_id = ? AND family_id IN (SELECT id FROM families WHERE assignee_id = ?)))`,params:[id,actor]});
      };
      doc('children', 'child'); doc('subscriptions', 'subscription'); doc('trials', 'trial');
      doc('invoices', 'invoice', 'created_by'); doc('invoice_drafts', 'invoice_draft', 'created_by'); doc('payments', 'payment', 'created_by');
      if (canRead(auth, 'credit_note')) {
        const scope = effectiveScope(auth.principal, CHATTER_DOMAIN.credit_note.read);
        const link = "SELECT cn.id FROM credit_notes cn JOIN invoices i ON i.id = cn.invoice_id WHERE i.family_id = ?";
        if (scope === 'all') parts.push({sql:`(a.entity = 'credit_notes' AND a.entity_id IN (${link}))`,params:[id]});
        else if (scope && actor) parts.push({sql:`(a.entity = 'credit_notes' AND (a.entity_id IN (SELECT cn.id FROM credit_notes cn JOIN invoices i ON i.id = cn.invoice_id WHERE i.family_id = ? AND cn.created_by = ?) OR (a.actor = ? AND a.entity_id IN (SELECT cn.id FROM credit_notes cn JOIN invoices i ON i.id = cn.invoice_id WHERE i.family_id = ?))))`,params:[id,actor,actor,id]});
      }
      break;
    }
    case 'invoice':
      own('invoices');
      parts.push({sql:"(a.entity = 'payments' AND a.entity_id IN (SELECT pa.payment_id FROM payment_allocations pa WHERE pa.invoice_id = ?))",params:[id]});
      parts.push({sql:"(a.entity = 'credit_notes' AND a.entity_id IN (SELECT id FROM credit_notes WHERE invoice_id = ?))",params:[id]});
      break;
    case 'subscription':
      own('subscriptions');
      parts.push({sql:"(a.entity = 'lessons' AND a.entity_id IN (SELECT id FROM lessons WHERE subscription_id = ?))",params:[id]});
      parts.push({sql:"(a.entity = 'payments' AND a.entity_id IN (SELECT pa.payment_id FROM payment_allocations pa JOIN invoice_lines il ON il.invoice_id = pa.invoice_id WHERE il.subscription_id = ?))",params:[id]});
      break;
    default:
      if(AUDIT_ENTITY[entityType])own(AUDIT_ENTITY[entityType]!);
  }
  return parts.length?{sql:parts.map(x=>x.sql).join(' OR '),params:parts.flatMap(x=>x.params)}:null;
}
const idOk = (x: unknown): x is string => typeof x === 'string' && x.length >= 1 && x.length <= 64 && /^[A-Za-z0-9:_-]+$/.test(x);
/** مدخل الـmeta اللي بيحمل الفاعل البشري لصف نظام — مش تغيير حقل، فمش بيتعرض كسطر فرق. */
const ACTOR_FIELD = 'actor';
const ACTOR_REF = /^user:[A-Za-z0-9_-]{1,64}$/;

function requireScope(auth: Authorization, permission: Permission): Authorization {
  const scope=effectiveScope(auth.principal,permission);
  if(!scope)throw new ApiError('forbidden',`role lacks "${permission}"`,'not_permitted');
  return {principal:auth.principal,permission,scope};
}
function grants(auth:Authorization,entityType:EntityType,write:boolean):Authorization[]{
  const domain=CHATTER_DOMAIN[entityType], scopes=[requireScope(auth,'chatter.read'),requireScope(auth,domain.read)];
  if(write)scopes.push(requireScope(auth,'chatter.post'),requireScope(auth,domain.post));
  return scopes;
}
/** Permission gate only; every operation also applies the record predicate below. */
export function canRead(auth:Authorization,entityType:EntityType):boolean {try{grants(auth,entityType,false);return true;}catch{return false;}}
export function canPost(auth:Authorization,entityType:EntityType):boolean {try{grants(auth,entityType,true);return true;}catch{return false;}}
type Predicate={sql:string;params:unknown[]};
const allOnly=(a:Authorization):Predicate=>({sql:a.scope==='all'?'1 = 1':'1 = 0',params:[]});
/** Match the owning domain's row policy, intersecting every applicable scope. No SQL input is supplied by the caller. */
function targetAccess(auth:Authorization,entityType:EntityType,entityId:string,write:boolean):Predicate{
  const scopes=grants(auth,entityType,write);
  // ساتر المطابقة مجمّع على 'all' بس (قرار ٨ ديسمبر ٢٠٢٦): الكاتب بيسجل entity_id='all'،
  // فسجل البند الواحد هيرجع فاضي — والساتر الفاضي أسوأ من مفيش ساتر.
  // بلا معاملات: النص ده بيتحط جوّه استعلام الساتر كمان، و`?1` جواه كان بيتعارض مع معاملات الاستعلام الأم (Wrong number of parameter bindings).
  if(entityType==='reconciliation_item')return {sql:entityId==='all'?'SELECT 1 WHERE 1 = 1':'SELECT 1 WHERE 1 = 0',params:[]};
  let from:string,live:string,policy:(a:Authorization)=>Predicate,idCol='e.id';
  switch(entityType){
    case 'family':from='families e';live='e.deleted_at IS NULL AND e.anonymized_at IS NULL';policy=a=>scopeWhere(a,'e.assignee_id');break;
    case 'child':from='children e JOIN families f ON f.id=e.family_id';live='e.deleted_at IS NULL AND f.deleted_at IS NULL AND f.anonymized_at IS NULL';policy=a=>scopeWhere(a,'f.assignee_id');break;
    case 'subscription':from='subscriptions e JOIN families f ON f.id=e.family_id';live='e.deleted_at IS NULL AND f.anonymized_at IS NULL';policy=a=>subscriptionScopeWhere(a,'e');break;
    case 'trial':from='trials e JOIN families f ON f.id=e.family_id';live='e.deleted_at IS NULL AND f.anonymized_at IS NULL';policy=a=>trialScopeWhere(a,'e');break;
    case 'teacher':from='teachers e';live='e.deleted_at IS NULL';policy=a=>teacherScopeWhere(a,'e.user_id');break;
    case 'invoice':from='invoices e JOIN families f ON f.id=e.family_id';live='e.deleted_at IS NULL AND f.anonymized_at IS NULL';policy=allOnly;break;
    case 'invoice_draft':from='invoice_drafts e JOIN families f ON f.id=e.family_id';live='e.deleted_at IS NULL AND f.anonymized_at IS NULL';policy=allOnly;break;
    case 'payment':from='payments e JOIN families f ON f.id=e.family_id';live='e.deleted_at IS NULL AND f.anonymized_at IS NULL';policy=allOnly;break;
    case 'credit_note':from='credit_notes e JOIN invoices i ON i.id=e.invoice_id JOIN families f ON f.id=i.family_id';live='i.deleted_at IS NULL AND f.anonymized_at IS NULL';policy=allOnly;break;
    // أنواع ٨ ديسمبر ٢٠٢٦: كلها على مستوى الصلاحية (allOnly) — مفيش صفوف «مسندة» في الحالات دي
    case 'expense':from='expenses e';live='1 = 1';policy=allOnly;break;
    case 'payroll_payment':from='payroll_payments e';live='1 = 1';policy=allOnly;break;
    case 'staff_member':from='staff_members e';live='e.anonymized_at IS NULL';policy=allOnly;break;
    case 'user':from='users e';live='e.deleted_at IS NULL';policy=allOnly;break;
    case 'settings':from='settings e';live='e.deleted_at IS NULL';idCol='e.key';policy=allOnly;break;
    case 'period_lock':from='period_lock_actions e';live='1 = 1';policy=allOnly;break;
    case 'journal_entry':from='journal_entries e';live='1 = 1';policy=allOnly;break;
    case 'lesson':from='lessons e';live='e.deleted_at IS NULL';policy=allOnly;break;
    case 'old_chat':from='old_chats e';live='e.deleted_at IS NULL';policy=allOnly;break;
    case 'payment_link':from='payment_links e';live='1 = 1';policy=allOnly;break;
    // رقم الأسرة بيتبع الأسرة نفسها في النطاق: اللي مش شايف الأسرة مش شايف أرقامها
    case 'family_contact':from='family_contacts e JOIN families f ON f.id=e.family_id';live='e.deleted_at IS NULL AND f.deleted_at IS NULL AND f.anonymized_at IS NULL';policy=a=>scopeWhere(a,'f.assignee_id');break;
    case 'task':from='tasks e';live='1 = 1';policy=a=>scopeWhere(a,'e.assignee_id');break;
  }
  const filters=scopes.map(policy);
  return {sql:`SELECT 1 FROM ${from} WHERE ${idCol}=? AND ${live} AND ${filters.map(p=>'('+p.sql+')').join(' AND ')}`,params:[entityId,...filters.flatMap(p=>p.params)]};
}
async function requireTarget(ctx:Ctx,entityType:EntityType,entityId:string,write:boolean):Promise<Predicate>{
  const target=targetAccess(ctx.auth,entityType,entityId,write);
  if(!await ctx.db.prepare(target.sql).bind(...target.params).first())throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return target;
}

export function parseTarget(entityType: unknown, entityId: unknown): { entityType: EntityType; entityId: string } {
  if (!isEntityType(entityType)) throw new ApiError('validation', 'unknown entity type', 'field_invalid_format', 'entity_type');
  if (!idOk(entityId)) throw new ApiError('validation', 'invalid entity id', 'field_invalid_format', 'entity_id');
  return { entityType, entityId };
}

/** الأكواد المسموحة لصفوف النظام — النص العربي والمصدر المسموح بيتولدوا هنا، مفيش نص حر من بره. */
const SYSTEM_CODES = {
  // طلب أحمد ٧ ديسمبر ٢٠٢٦: أول سطر في الفاتورة يقول مين أنشأها، مش «اتصدرت» ولا «تم إنشاء فاتورة» بلا صاحب.
  'invoice.created': { source: 'billing', body: 'أنشأ الفاتورة' },
  // قرار ٩ ديسمبر ٢٠٢٦: إلغاء المرتجع بيعكس قيد منشور — السطر في الشاتر بيقول مين ألغى وليه.
  'refund.cancelled': { source: 'billing', body: 'ألغى المرتجع' },
  // قرار ٧ ديسمبر ٢٠٢٦: دمج الأسر أخطر إجراء على بيانات أسرة، فلازم يبقى في الشاتر سطر مفهوم على الكارتين.
  'family.merged': { source: 'families', body: 'اتدمجت أسرة في الأسرة دي' },
  'family.merged_into': { source: 'families', body: 'الأسرة دي اتدمجت في أسرة تانية، والكارت ده اتقفل' },
  'family.source_closed': { source: 'families', body: 'الكارت المصدر اتقفل بعد الدمج' },
} as const;
export type SystemCode = keyof typeof SYSTEM_CODES;
/** الوحدات المسموح لها تكتب صف نظام — بتتسجل هنا، ومفيش موديول بيقدر يكتب كود مش بتاعه. */
const SYSTEM_SOURCES = ['billing', 'families'] as const;
export type SystemSource = (typeof SYSTEM_SOURCES)[number];

/**
 * **الدالة الوحيدة** اللي وحدات تانية بتضيف بيها صف نظام في الشاتر، جوه ترانزاكشن الإجراء نفسه.
 * مفيش SQL خام من بره: الكود والنص والمصدر كلهم متحققين هنا، و`created_by` بيبقى اسم الوحدة مش اسم المستخدم.
 *
 * **الفاعل البشري** (طلب أحمد ٧ ديسمبر ٢٠٢٦): الصف المولّد بيوصف إجراء شخص، فالسطر لازم يقول مين عمله.
 * الفاعل بيتخزن في `meta` كمدخل `actor` (مرجع `user:<id>`) — `created_by` بيفضل اسم الوحدة زي ما هو،
 * فمصدر الكتابة مايضيعش، والاسم بيتحل وقت القراءة من جدول المستخدمين (`list`).
 */
export function appendSystemMessage(tx: AppendWriter, payload: unknown): { id: string } {
  const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const code = p.code as SystemCode;
  if (!Object.prototype.hasOwnProperty.call(SYSTEM_CODES, code)) throw new Error('unknown system chatter code');
  const source = p.source as SystemSource;
  if (!(SYSTEM_SOURCES as readonly string[]).includes(source)) throw new Error('unknown system chatter source');
  if (SYSTEM_CODES[code].source !== source) throw new Error('system chatter code does not belong to this source');
  if (!isEntityType(p.entityType)) throw new Error('unknown chatter entity type');
  if (!idOk(p.entityId)) throw new Error('invalid chatter entity id');
  const actor = p.actor === undefined || p.actor === null ? null : p.actor;
  if (actor !== null && (typeof actor !== 'string' || !ACTOR_REF.test(actor))) throw new Error('invalid chatter actor');
  const given = p.meta === undefined || p.meta === null ? [] : p.meta as MetaField[];
  if (!Array.isArray(given) || given.some((m) => !m || typeof m.field !== 'string' || typeof m.label !== 'string')) throw new Error('invalid chatter meta');
  if (given.some((m) => m.field === ACTOR_FIELD)) throw new Error('actor is not a meta field');
  const meta: MetaField[] | null = actor === null ? (given.length ? given : null) : [{ field: ACTOR_FIELD, label: 'أنشأها', from: null, to: actor }, ...given];
  const at = typeof p.at === 'string' ? p.at : new Date().toISOString();
  const id = ulid(), body = SYSTEM_CODES[code].body;
  tx.run(
    'INSERT INTO entity_messages(id,entity_type,entity_id,kind,body,meta_json,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT DO NOTHING',
    [id, p.entityType, p.entityId, 'system', body, meta ? JSON.stringify(meta) : null, 'module:' + source, at],
    { entity: 'entity_messages', entityId: id, action: 'create', after: { entity_type: p.entityType, entity_id: p.entityId, kind: 'system', code } },
  );
  return { id };
}

/** قراءة الخط الزمني — الأحدث الأول، بحد أقصى 200، وpagination بـbefore (created_at+id). */
export async function list(ctx: Ctx, entityType: EntityType, entityId: string, before?: string | null, limit = 50): Promise<{ rows: Message[]; next: string | null }> {
  const target=await requireTarget(ctx,entityType,entityId,false);
  const take = Math.min(Math.max(Number.isSafeInteger(limit) ? limit : 50, 1), 200);
  let cursor: [string, string] | null = null;
  if (before !== undefined && before !== null) {
    const parts = before.split('|'), [at, id] = parts;
    // The cursor is the exact stored timestamp and ID, not a fixed-width string.
    if (parts.length !== 2 || !at || at.length > 40 || !Number.isFinite(Date.parse(at)) || !idOk(id)) throw new ApiError('validation', 'invalid chatter cursor', 'field_invalid_format', 'before');
    cursor = [at, id];
  }
  // صف النظام بيستبعد سطر السجل بنفس الثانية بس لو الصف نفسه شايل اسم الفاعل — صف نظام فاضي
  // مايشيلش الحدث، وإلا الحدث بيختفي من الشاشة ومعاه الاسم اللي في الداتابيز.
  // الخط الزمني كله استعلام واحد: رسائل الكيان + صفوف سجل المراجعة، مدموجين بنفس الترتيب ونفس المؤشر.
  // الدمج في اللاير (هنا) مرة واحدة، فأي شاشة بتركّب Chatter بتاخد نفس السجل من غير ربط يدوي.
  const audit = auditScope(entityType, entityId, ctx.auth);
  const branches = [
    `SELECT m.id AS id, m.kind AS kind, m.body AS body, m.meta_json AS meta_json, m.created_by AS author, m.created_at AS created_at,
            NULL AS audit_action, NULL AS audit_entity, NULL AS audit_before, NULL AS audit_after, NULL AS audit_reason
       FROM entity_messages m
      WHERE m.entity_type = ? AND m.entity_id = ? AND m.deleted_at IS NULL AND EXISTS (${target.sql})`,
  ];
  if (audit) branches.push(
    `SELECT 'audit:' || a.id AS id, 'system' AS kind, NULL AS body, NULL AS meta_json, a.actor AS author, a.at AS created_at,
            a.action AS audit_action, a.entity AS audit_entity, a.before_json AS audit_before, a.after_json AS audit_after, a.reason AS audit_reason
       FROM audit_log a
      WHERE (${audit.sql}) AND ${CHATTER_AUDIT_FILTER}
        AND NOT EXISTS (SELECT 1 FROM entity_messages m2
                         WHERE m2.entity_type = ? AND m2.entity_id = ? AND m2.kind = 'system' AND m2.created_at = a.at
                           AND (m2.created_by GLOB 'user:*' OR EXISTS (SELECT 1 FROM json_each(m2.meta_json) j WHERE json_extract(j.value, '$.field') = '${ACTOR_FIELD}')))`);
  const rows = (await ctx.db.prepare(
    `WITH merged AS (${branches.join(' UNION ALL ')})
     SELECT id, kind, body, meta_json, author, created_at, audit_action, audit_entity, audit_before, audit_after, audit_reason,
            CASE WHEN author GLOB 'user:*' THEN (SELECT u.name FROM users u WHERE u.id = substr(author, 6))
                 WHEN meta_json IS NOT NULL THEN (SELECT u.name FROM users u WHERE u.id = (SELECT substr(json_extract(mv.value, '$.to'), 6) FROM json_each(merged.meta_json) mv WHERE json_extract(mv.value, '$.field') = '${ACTOR_FIELD}' LIMIT 1))
                 ELSE NULL END AS author_name
       FROM merged ${cursor ? 'WHERE (created_at, id) < (?, ?)' : ''}
      ORDER BY created_at DESC, id DESC LIMIT ?`,
  ).bind(
    entityType, entityId, ...target.params,
    ...(audit ? [...audit.params, entityType, entityId] : []),
    ...(cursor ?? []), take + 1,
  ).all<{
    id: string; kind: Kind; body: string | null; meta_json: string | null;
    author: string; created_at: string; audit_action: string | null; audit_entity: string | null;
    audit_before: string | null; audit_after: string | null; audit_reason: string | null; author_name: string | null;
  }>()).results;
  const page = rows.slice(0, take).map((r): Message => {
    const base = { id: r.id, entity_type: entityType, entity_id: entityId, author: r.author, author_name: r.author_name, created_at: r.created_at };
    if (r.audit_action === null) return { ...base, kind: r.kind, body: r.body ?? '', meta: asMeta(parseJson(r.meta_json)) };
    // صف سجل المراجعة: نص الإجراء + فروق الحقول (من X إلى Y) + السبب — من نفس الصف، مش من الشاشة.
    const reason = reasonMeta(r.audit_reason);
    const diff = diffMeta(r.audit_entity ?? entityType, parseJson(r.audit_before), parseJson(r.audit_after), r.audit_action === 'create' ? CREATE_DIFF_LIMIT : DIFF_LIMIT);
    const meta = reason ? [reason, ...diff] : diff;
    return { ...base, kind: 'system', body: auditBody(r.audit_entity, entityType, r.audit_action), meta: meta.length ? meta : null };
  });
  const last = page.at(-1);
  return { rows: page, next: rows.length > take && last ? last.created_at + '|' + last.id : null };
}

const parseJson = (text: string | null): unknown => {
  if (text === null) return null;
  try { return JSON.parse(text); } catch { return null; }
};
const asMeta = (value: unknown): MetaField[] | null => (Array.isArray(value) ? value as MetaField[] : null);

/** نص سطر السجل: «فاتورة: اتصدرت». صاحب السطر بييجي من `author_name`، مش من النص. */
function auditBody(entity: string | null, entityType: EntityType, action: string): string {
  const label = entity && entity !== AUDIT_ENTITY[entityType] ? auditEntityLabel(entity) : null;
  return (label ? label + ': ' : '') + auditActionText(action);
}

/** كتابة رسالة أو ملاحظة بشرية. الرسالة والملاحظة نفس الجدول وفرقهم `kind` (زي mail.mt_comment / mail.mt_note). */
export async function post(ctx: Ctx, entityType: EntityType, entityId: string, input: { kind?: unknown; body?: unknown }): Promise<Message> {
  const target=await requireTarget(ctx,entityType,entityId,true);
  const kind = input.kind ?? 'message';
  if (kind !== 'message' && kind !== 'note') throw new ApiError('validation', 'kind must be message or note', 'field_invalid_format', 'kind');
  const raw = typeof input.body === 'string' ? input.body.trim() : '';
  if (!raw) throw new ApiError('validation', 'body is required', 'field_required', 'body');
  if (raw.length > BODY_MAX) throw new ApiError('validation', 'body is too long', 'field_invalid_format', 'body');
  const id = ulid(), at = ctx.now.toISOString();
  ctx.tx.assert(target.sql,target.params);
  ctx.tx.run('INSERT INTO entity_messages(id,entity_type,entity_id,kind,body,meta_json,created_by,created_at) VALUES(?1,?2,?3,?4,?5,NULL,?6,?7)',
    [id, entityType, entityId, kind, raw, ctx.tx.actor, at],
    { entity: 'entity_messages', entityId: id, action: 'create', after: { entity_type: entityType, entity_id: entityId, kind } });
  await ctx.tx.commit();
  return { id, entity_type: entityType, entity_id: entityId, kind, body: raw, meta: null, author: ctx.tx.actor, author_name: null, created_at: at };
}

/** حذف تعليق أو ملاحظة (زي unlink في أودو): الكاتب أو المالك/المدير. بيتشال من العرض مش من الجدول. */
export async function remove(ctx: Ctx, entityType: EntityType, entityId: string, messageId: string): Promise<{ id: string; deleted: true }> {
  const target=await requireTarget(ctx,entityType,entityId,true);
  const row = await ctx.db.prepare('SELECT id,entity_type,entity_id,kind,body,created_by,deleted_at FROM entity_messages WHERE id=?1').bind(messageId).first<{
    id: string; entity_type: EntityType; entity_id: string; kind: Kind; body: string; created_by: string; deleted_at: string | null;
  }>();
  if (!row || row.entity_type !== entityType || row.entity_id !== entityId) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (row.deleted_at) return { id: messageId, deleted: true };
  if (row.kind === 'system') throw new ApiError('forbidden', 'system entries cannot be deleted', 'not_permitted');
  const role = ctx.auth.principal.kind === 'user' ? ctx.auth.principal.role : null;
  const mine = row.created_by === ctx.tx.actor;
  if (!mine && role !== 'owner' && role !== 'admin') throw new ApiError('forbidden', 'only the author, an owner or an admin can delete a comment', 'not_permitted');
  const at = ctx.now.toISOString();
  ctx.tx.assert(target.sql,target.params);
  ctx.tx.assert('SELECT 1 FROM entity_messages WHERE id=? AND entity_type=? AND entity_id=? AND deleted_at IS NULL',[messageId,entityType,entityId]);
  ctx.tx.run('UPDATE entity_messages SET deleted_at=?2, deleted_by=?3 WHERE id=?1 AND deleted_at IS NULL', [messageId, at, ctx.tx.actor],
    { entity: 'entity_messages', entityId: messageId, action: 'delete', before: { kind: row.kind, body: row.body, created_by: row.created_by }, after: { deleted_at: at, deleted_by: ctx.tx.actor } });
  await ctx.tx.commit();
  return { id: messageId, deleted: true };
}

