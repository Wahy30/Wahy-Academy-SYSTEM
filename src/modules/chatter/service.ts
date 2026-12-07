// الشاتر الموحد (طلب أحمد 3 ديسمبر 2026): جدول رسائل واحد لكل الكيانات، مدموج مع سجل التدقيق الموجود.
// - `kind` تلات قيم بس: message (رسالة بشرية) · note (ملاحظة داخلية) · system (صف مولّد آليًا).
// - صفوف `system` بتتولد في **نفس ترانزاكشن** الإجراء اللي بتوصفه (اعتماد/إلغاء/سداد) عن طريق `systemRow()` —
//   اللي بتنده عليها وحدة تانية وتمرّرها لـ`ctx.tx.run` بتاعها، فالشارد مبيبقاش كذاب لو الإجراء فشل.
// - `meta` بيانات منظمة مش نص حر: `[{field,label,from,to}]` للعرض بنفس شكل أودو وتقدر تتقري آليًا.
// - الشاتر مش لحظي (مفيش bus): الواجهة بتعيد الجلب بعد كل إجراء.
import { ApiError, type Authorization } from '../../contracts/api';
import type { Permission } from '../../contracts/permissions';
import { effectiveScope } from '../../contracts/effective-grants';
import { scopeWhere } from '../families/queries';
import { subscriptionScopeWhere } from '../subscriptions/queries';
import { trialScopeWhere } from '../trials/queries';
import { teacherScopeWhere } from '../teachers/queries';
import type { AppendWriter, AuditEntry, Tx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { actionText, diffTracked, formatter, trackedSql, type AuditRow } from './tracking';

import {ENTITY_TYPES,CHATTER_DOMAIN,isChatterEntity,type EntityType} from '../../contracts/chatter-access';
export {ENTITY_TYPES,type EntityType} from '../../contracts/chatter-access';
export const KINDS = ['message', 'note', 'system'] as const;
export type Kind = (typeof KINDS)[number];
export const BODY_MAX = 4000;

/** صلاحية القراءة/الكتابة لكل نوع كيان — نفس صلاحيات الشاشة اللي بيعرضها، مش صلاحية شاتر منفصلة تفتح باب أوسع. */


export interface Ctx { db: D1Database; tx: Tx; auth: Authorization; now: Date }
export interface MetaField { field: string; label: string; from: string | null; to: string | null }
export interface Message {
  id: string; entity_type: EntityType; entity_id: string; kind: Kind; body: string;
  meta: MetaField[] | null; author: string; author_name: string | null; created_at: string;
}

const isEntityType=isChatterEntity;
const idOk = (x: unknown): x is string => typeof x === 'string' && x.length >= 1 && x.length <= 64 && /^[A-Za-z0-9:_-]+$/.test(x);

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
  let from:string,live:string,policy:(a:Authorization)=>Predicate;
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
  }
  const filters=scopes.map(policy);
  return {sql:`SELECT 1 FROM ${from} WHERE e.id=? AND ${live} AND ${filters.map(p=>'('+p.sql+')').join(' AND ')}`,params:[entityId,...filters.flatMap(p=>p.params)]};
}
async function requireTarget(ctx:Ctx,entityType:EntityType,entityId:string,write:boolean):Promise<Predicate>{
  const target=targetAccess(ctx.auth,entityType,entityId,write);
  if(!await ctx.db.prepare(target.sql).bind(...target.params).first())throw new ApiError('not_found','record not found');
  return target;
}

export function parseTarget(entityType: unknown, entityId: unknown): { entityType: EntityType; entityId: string } {
  if (!isEntityType(entityType)) throw new ApiError('validation', 'unknown entity type', 'field_invalid_format', 'entity_type');
  if (!idOk(entityId)) throw new ApiError('validation', 'invalid entity id', 'field_invalid_format', 'entity_id');
  return { entityType, entityId };
}

/** الأكواد المسموحة لصفوف النظام — النص العربي بيتولد هنا، مفيش نص حر من بره. */
const SYSTEM_BODIES = {
  'invoice.created': 'تم إنشاء فاتورة',
} as const;
export type SystemCode = keyof typeof SYSTEM_BODIES;
/** الوحدات المسموح لها تكتب صف نظام — بتتسجل هنا، مش أي موديول بيقدر. */
const SYSTEM_SOURCES = ['billing'] as const;
export type SystemSource = (typeof SYSTEM_SOURCES)[number];

/**
 * **الدالة الوحيدة** اللي وحدات تانية بتضيف بيها صف نظام في الشاتر، جوه ترانزاكشن الإجراء نفسه.
 * مفيش SQL خام من بره: الكود والنص والمصدر كلهم متحققين هنا، و`created_by` بيبقى اسم الوحدة مش اسم المستخدم.
 */
export function appendSystemMessage(tx: AppendWriter, payload: unknown): { id: string } {
  const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const code = p.code as SystemCode;
  if (!Object.prototype.hasOwnProperty.call(SYSTEM_BODIES, code)) throw new Error('unknown system chatter code');
  const source = p.source as SystemSource;
  if (!(SYSTEM_SOURCES as readonly string[]).includes(source)) throw new Error('unknown system chatter source');
  if (!isEntityType(p.entityType)) throw new Error('unknown chatter entity type');
  if (!idOk(p.entityId)) throw new Error('invalid chatter entity id');
  const meta = p.meta === undefined || p.meta === null ? null : p.meta as MetaField[];
  if (meta !== null && (!Array.isArray(meta) || meta.some((m) => !m || typeof m.field !== 'string' || typeof m.label !== 'string'))) throw new Error('invalid chatter meta');
  const at = typeof p.at === 'string' ? p.at : new Date().toISOString();
  const id = ulid(), body = SYSTEM_BODIES[code];
  tx.run(
    'INSERT INTO entity_messages(id,entity_type,entity_id,kind,body,meta_json,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT DO NOTHING',
    [id, p.entityType, p.entityId, 'system', body, meta && meta.length ? JSON.stringify(meta) : null, 'module:' + source, at],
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
  const rows = (await ctx.db.prepare(
    `SELECT m.id,m.entity_type,m.entity_id,m.kind,m.body,m.meta_json,m.created_by AS author,m.created_at,
            CASE WHEN m.created_by GLOB 'user:*' THEN (SELECT u.name FROM users u WHERE u.id = substr(m.created_by,6)) ELSE NULL END AS author_name
       FROM entity_messages m
      WHERE m.entity_type=? AND m.entity_id=? AND m.deleted_at IS NULL AND EXISTS (${target.sql}) ${cursor ? 'AND (m.created_at, m.id) < (?, ?)' : ''}
      ORDER BY m.created_at DESC, m.id DESC LIMIT ?`,
  ).bind(entityType,entityId,...target.params,...(cursor??[]),take+1).all<{
    id: string; entity_type: EntityType; entity_id: string; kind: Kind; body: string; meta_json: string | null;
    author: string; created_at: string; author_name: string | null;
  }>()).results;
  const own: Message[] = rows.map((r) => ({ id: r.id, entity_type: r.entity_type, entity_id: r.entity_id, kind: r.kind, body: r.body, meta: r.meta_json ? JSON.parse(r.meta_json) as MetaField[] : null, author: r.author, author_name: r.author_name, created_at: r.created_at }));
  // تتبع الحقول (7 ديسمبر): تغييرات الحقول المهمة من audit_log بتتدمج في نفس الخط الزمني كصفوف system بـ meta.
  const tracked = await trackedRows(ctx, entityType, entityId, target, cursor, take);
  const merged = [...own, ...tracked.rows].sort((a, b) => a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
  const page = merged.slice(0, take);
  // صفحة كاملة ← الـ cursor آخر بند ظاهر. صفحة ناقصة والسجل لسه فيه (صفوف audit من غير تغيير متتبع) ← نكمل من آخر صف audit اتقرا؛
  // ده آمن لأن الرسايل كلها اتقرت (أقل من take+1).
  const next = merged.length > take ? page.at(-1)!.created_at + '|' + page.at(-1)!.id
    : tracked.more && tracked.last ? tracked.last : null;
  return { rows: page, next };
}

async function trackedRows(ctx: Ctx, entityType: EntityType, entityId: string, target: Predicate, cursor: [string, string] | null, take: number): Promise<{ rows: Message[]; more: boolean; last: string | null }> {
  const q = trackedSql(entityType, entityId, cursor, take + 1);
  if (!q) return { rows: [], more: false, last: null };
  // نفس شرط الوصول على السجل نفسه قبل قراءة أي audit.
  if (!await ctx.db.prepare(target.sql).bind(...target.params).first()) return { rows: [], more: false, last: null };
  const raw = (await ctx.db.prepare(q.sql).bind(...q.params).all<AuditRow>()).results;
  const money = effectiveScope(ctx.auth.principal, 'billing.read') === 'all';
  const diffs = raw.map((r) => { const d = diffTracked(entityType, r); if (d && !money) d.changes = d.changes.filter((c) => !c.spec.money); return { r, d }; });
  const fmt = await formatter(ctx.db, diffs.flatMap((x) => x.d?.changes ?? []));
  const out: Message[] = [];
  for (const { r, d } of diffs.slice(0, take)) {
    if (!d) continue;
    const meta: MetaField[] = d.changes.map((c) => ({ field: c.field, label: c.spec.label, from: fmt(c.spec, c.from), to: fmt(c.spec, c.to) }));
    if (!meta.length && r.action !== 'create' && r.action !== 'delete') continue;
    out.push({ id: r.id, entity_type: entityType, entity_id: entityId, kind: 'system', body: actionText(r, d.source.prefix), meta: meta.length ? meta : null, author: r.actor, author_name: r.author_name, created_at: r.at });
  }
  const last = raw.length ? raw[Math.min(raw.length, take) - 1]! : null;
  return { rows: out, more: raw.length > take, last: last ? last.at + '|' + last.id : null };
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
  if (!row || row.entity_type !== entityType || row.entity_id !== entityId) throw new ApiError('not_found', 'message not found');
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
