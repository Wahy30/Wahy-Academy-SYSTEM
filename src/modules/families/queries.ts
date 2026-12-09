// استعلامات قراءة بس — وحدات تانية (pipeline، tasks، reports) تقدر تستخدمها.
import { ApiError, type Authorization } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { effectiveScope } from '../../contracts/effective-grants';
import { parseLimit } from '../../shared/limit';
import { b64url, fromB64url } from '../../shared/crypto';
import { ACTIVE_USER_IDS_SQL } from '../core/queries';
import { likeContains, searchNameKey, searchNameSql } from '../../shared/text';

export interface FamilyRow {
  id: string;
  parent_name: string | null;
  email: string | null;
  country: string | null;
  state_city: string | null;
  timezone: string | null;
  timezone_source: 'auto' | 'manual';
  language: string | null;
  source_key: string;
  stage_key: string;
  stage_cached_at: string | null;
  priority: 'hot' | 'warm' | 'cold' | null;
  priority_suggested: string | null;
  priority_suggested_reason: string | null;
  priority_suggested_at: string | null;
  next_step: string;
  next_step_at: string;
  assignee_id: string;
  lost_reason_key: string | null;
  disqualify_reason_key: string | null;
  out_of_market: number;
  contact_opt_out: number;
  contact_opt_out_at: string | null;
  ads_opt_out: number;
  ads_opt_out_at: string | null;
  notes: string | null;
  merged_into_id: string | null;
  anonymized_at: string | null;
  created_at: string;
  created_by: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface ContactRow {
  id: string;
  family_id: string;
  phone_e164: string | null;
  relation: string;
  is_primary: number;
  has_whatsapp: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/** المبيعات (own) ← الكروت المسندة ليهم بس. الفلترة في الـ query نفسه. */
export function scopeWhere(auth: Authorization, col = 'assignee_id'): { sql: string; params: unknown[] } {
  if (auth.scope === 'all') return { sql: '1 = 1', params: [] };
  if (auth.scope === 'own' && auth.principal.kind === 'user') return { sql: `${col} = ?`, params: [auth.principal.userId] };
  return { sql: '1 = 0', params: [] };
}

/** الدور يقدر يشوف أرقام التليفونات؟ (CLAUDE.md §١١ — بتتشال من الرد لو لأ). */
export function canSeePhones(auth: Authorization, assigneeId?: string): boolean {
  const scope=effectiveScope(auth.principal,'families.phones.read');
  return scope==='all'||(scope==='own'&&auth.principal.kind==='user'&&(assigneeId===undefined||assigneeId===auth.principal.userId));
}
/** Intersect the secondary phone scope with the caller's already-scoped family query. */
export function phoneScopeWhere(auth: Authorization,col='assignee_id'):{sql:string;params:unknown[]} {
  const scope=effectiveScope(auth.principal,'families.phones.read');
  return scope==='all'?{sql:'1 = 1',params:[]}:scope==='own'&&auth.principal.kind==='user'?{sql:col+' = ?',params:[auth.principal.userId]}:{sql:'1 = 0',params:[]};
}

/** الكارت لو موجود وجوه نطاق الطالب — وإلا not_found (منفرقش بين «مش موجود» و«مش بتاعك»). */
export async function getFamilyScoped(db: D1Database, auth: Authorization, id: string): Promise<FamilyRow> {
  const s = scopeWhere(auth);
  const row = await db
    .prepare(`SELECT * FROM families WHERE id = ? AND ${s.sql}`)
    .bind(id, ...s.params)
    .first<FamilyRow>();
  if (!row) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (row.deleted_at) {
    if (row.merged_into_id) throw new ApiError('not_found', 'family merged into another card', 'family_merged', undefined, { merged_into_family_id: row.merged_into_id });
    throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  }
  return row;
}

/** للوحدات التانية (pipeline/tasks): الكارت من غير فلترة صلاحية. */
export async function getFamily(db: D1Database, id: string): Promise<FamilyRow | null> {
  return db.prepare('SELECT * FROM families WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<FamilyRow>();
}

export interface ChildRef {
  id: string;
  family_id: string;
  level_key: string | null;
  goal_key: string | null;
}

/** الطفل (من غير الاسم أو الملاحظات) — للوحدات التانية (trials، subscriptions). */
export async function getChildRef(db: D1Database, id: string): Promise<ChildRef | null> {
  return db.prepare('SELECT id, family_id, level_key, goal_key FROM children WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<ChildRef>();
}

/** منطقة كل كارت (للعرض بتوقيت العميل) — من غير أي بيانات شخصية. */
export async function familyTimezones(db: D1Database, ids: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (!ids.length) return out;
  const { results } = await db
    .prepare('SELECT id, timezone FROM families WHERE id IN (SELECT value FROM json_each(?1))')
    .bind(JSON.stringify([...new Set(ids)]))
    .all<{ id: string; timezone: string | null }>();
  for (const r of results) out.set(r.id, r.timezone);
  return out;
}

export type FamilyNameState = 'named' | 'unnamed' | 'erased';
/** Name + state for billing screens and the invoice image: anonymized or deleted → erased («مخفي بطلب صاحبه»), blank parent_name → unnamed («أسرة بدون اسم»). An id not found gives no entry (unknown → «غير متاح»). */
export async function familyNameStates(db: D1Database, ids: readonly string[]): Promise<Map<string, { name: string | null; state: FamilyNameState }>> {
  const out = new Map<string, { name: string | null; state: FamilyNameState }>();
  if (!ids.length) return out;
  const { results } = await db
    .prepare('SELECT id, parent_name, anonymized_at, deleted_at FROM families WHERE id IN (SELECT value FROM json_each(?1))')
    .bind(JSON.stringify([...new Set(ids)]))
    .all<{ id: string; parent_name: string | null; anonymized_at: string | null; deleted_at: string | null }>();
  for (const r of results) {
    if (r.anonymized_at !== null || r.deleted_at !== null) out.set(r.id, { name: null, state: 'erased' });
    else { const name = r.parent_name?.trim() || null; out.set(r.id, { name, state: name ? 'named' : 'unnamed' }); }
  }
  return out;
}

/** Display names for screens that list many families' records (billing). Anonymized or deleted cards give null. */
export async function familyNames(db: D1Database, ids: readonly string[]): Promise<Map<string, string | null>> {
  const states = await familyNameStates(db, ids);
  return new Map([...states].map(([id, s]) => [id, s.name]));
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Read-time erasure fence; absent families fail closed. Merged ancestors are marked by anonymize itself.
export async function nonAnonymizedFamilyIds(db: D1Database, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { results } = await db.prepare('SELECT id FROM families WHERE anonymized_at IS NULL AND id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify([...new Set(ids)])).all<{ id: string }>();
  return new Set(results.map(r => r.id));
}

/** شرط لـ tx.assert: الطفل ?1 لسه موجود وتابع للكارت ?2 وقت الـ commit. */
export const CHILD_IN_FAMILY_SQL = 'SELECT 1 FROM children WHERE id = ?1 AND family_id = ?2 AND deleted_at IS NULL';

/** subquery: الكروت المسندة للمستخدم `?` (نطاق own للمبيعات في وحدات تانية). */
export const FAMILY_IDS_ASSIGNED_SQL = 'SELECT id FROM families WHERE assignee_id = ? AND deleted_at IS NULL';

// ---------- الدمج: مكان واحد لحل الكارت النهائي والسلف (مراجعة ChatGPT نقطة ١) ----------
// أي وحدة محتاجة «الكارت الحالي» أو «كل الكروت اللي اتدمجت فيه» تستخدم دول — ممنوع تمشي ورا merged_into_id بنفسها.

/** أقصى عمق للمسار الأمامي (mergePath — query لكل خطوة). لو اتعدّى (أو فيه لفّة) ← MergeChainError صريح. الاتجاه العكسي (MERGED_CHAIN_SQL) من غير حد. */
export const MAX_MERGE_DEPTH = 50;

export class MergeChainError extends Error {
  constructor(familyId: string) {
    super(`merge chain too deep or cyclic from ${familyId}`);
    this.name = 'MergeChainError';
  }
}

/**
 * كل الكروت اللي اتدمجت في الكارت ?1 بأي عمق (A ← B ← C): recursive CTE.
 * بيرجع عمود id واحد (من غير ?1 نفسه). **من غير حد عمق** (مراجعة ChatGPT): الـ UNION على عمود id بس بيشيل التكرار،
 * فبيقف أكيد حتى لو فيه لفّة، وأقصاه عدد الكروت المدموجة فعلًا (كل خطوة على idx_families_merged_into).
 * ممنوع تزوّد أعمدة تانية للـ CTE (زي depth) — ده بيبوّظ الـ dedupe ويرجّع الحاجة لحد صامت.
 */
export const MERGED_CHAIN_SQL = `WITH RECURSIVE merged_chain(id) AS (
    SELECT id FROM families WHERE merged_into_id = ?1
    UNION SELECT f.id FROM families f JOIN merged_chain m ON f.merged_into_id = m.id
  ) SELECT id FROM merged_chain`;

/** الكارت ?1 + كل اللي اتدمج فيه — للاستخدام كـ `WHERE family_id IN ${FAMILY_AND_MERGED_SQL}` (مربوط بـ ?1). */
export const FAMILY_AND_MERGED_SQL = `(SELECT ?1 UNION SELECT id FROM (${MERGED_CHAIN_SQL}))`;

/** الكارت اللي الكارت ده اتدمج فيه مباشرة (خطوة واحدة)، أو null. */
export async function mergedInto(db: D1Database, familyId: string): Promise<string | null> {
  const r = await db.prepare('SELECT merged_into_id FROM families WHERE id = ?1').bind(familyId).first<{ merged_into_id: string | null }>();
  return r?.merged_into_id ?? null;
}

/** المسار من الكارت لحد الكارت النهائي الحالي: [id, P1, …, final]. سلسلة أعمق من الحد أو فيها لفّة ← MergeChainError. */
export async function mergePath(db: D1Database, familyId: string): Promise<string[]> {
  const path = [familyId];
  for (;;) {
    const next = await mergedInto(db, path[path.length - 1]!);
    if (!next) return path;
    if (path.includes(next) || path.length > MAX_MERGE_DEPTH) throw new MergeChainError(familyId);
    path.push(next);
  }
}

/**
 * شرط «الكارت ده لسه نهائي» (مش مدموج ومش ممسوح) — للاستخدام مع `tx.assert(CANONICAL_FAMILY_SQL, [id])`
 * في أي handler بينقل صفوف لكارت: لو اتدمج في نفس اللحظة، الـ batch يترفض والحدث يتعاد ويحسب المسار تاني.
 */
export const CANONICAL_FAMILY_SQL = 'SELECT 1 FROM families WHERE id = ?1 AND merged_into_id IS NULL AND deleted_at IS NULL';

/** الكارت النهائي الحالي (canonical). */
export async function canonicalFamilyId(db: D1Database, familyId: string): Promise<string> {
  const p = await mergePath(db, familyId);
  return p[p.length - 1]!;
}

/** الكارت متخفي؟ (وحدات تانية بتسأل قبل ما تنقل أو تكتب نص حر مربوط بالأسرة). */
export async function isAnonymized(db: D1Database, familyId: string): Promise<boolean> {
  const r = await db.prepare('SELECT anonymized_at FROM families WHERE id = ?1').bind(familyId).first<{ anonymized_at: string | null }>();
  return !!r?.anonymized_at;
}

export async function familyIdByPhone(db: D1Database, e164: string): Promise<string | null> {
  const r = await db
    .prepare(
      `SELECT f.id, f.merged_into_id FROM family_contacts c JOIN families f ON f.id = c.family_id WHERE c.phone_e164 = ?1`,
    )
    .bind(e164)
    .first<{ id: string; merged_into_id: string | null }>();
  if (!r) return null;
  return r.merged_into_id ? canonicalFamilyId(db, r.id) : r.id;
}

/** أسرة عليها opt-out — tasks/conversations بيسألوا هنا قبل أي متابعة أو رسالة (CLAUDE.md §٧ قاعدة ٨). */
export async function isOptedOut(db: D1Database, familyId: string): Promise<boolean> {
  const r = await db.prepare('SELECT contact_opt_out FROM families WHERE id = ?1').bind(familyId).first<{ contact_opt_out: number }>();
  return r?.contact_opt_out === 1;
}

export type LostReason = 'next_step_overdue' | 'assignee_inactive';

/**
 * «عملاء ضايعين» (CLAUDE.md §٧ قاعدة ١): الكارت لازم يكون عليه مصدر + خطوة جاية بتاريخها + مسؤول.
 * المصدر والخطوة والمسؤول إجباريين في الـ DB، فالكارت بيضيع لما: الخطوة الجاية تاريخها عدّى،
 * أو المسؤول اتعطل/اتمسح. مش بيشمل: المقفول (lost/disqualified)، المدموج، اللي عليه opt-out، المتخفي.
 */
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
type LostCursor = [string | null, string];
function encodeLostCursor(at: string | null, id: string): string {
  return b64url(new TextEncoder().encode(JSON.stringify([at, id])));
}
function lostCursor(raw: string | undefined): LostCursor | undefined {
  if (raw === undefined) return undefined;
  try {
    if (raw.length > 128 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw new Error();
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(fromB64url(raw)));
    if (!Array.isArray(value) || value.length !== 2) throw new Error();
    const [at, id] = value;
    if (at !== null && (typeof at !== 'string' || new Date(at).toISOString() !== at)) throw new Error();
    if (typeof id !== 'string' || id.length !== 26 || !/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(id) || encodeLostCursor(at, id) !== raw) throw new Error();
    return [at, id];
  } catch {
    // ٩ ديسمبر ٢٠٢٦: «صحّح الخانة واحفظ» مالهاش معنى هنا — المؤشر مش خانة في الشاشة.
    throw new ApiError('validation', 'مؤشر الصفحة مش صالح. ارجع لأول القائمة وافتح الصفحة تاني.', 'field_invalid_format', 'cursor');
  }
}

export async function listLost(db: D1Database, auth: Authorization, now: Date, q: { limit?: string; cursor?: string } = {}) {
  const s = scopeWhere(auth), limit = parseLimit(q.limit), cursor = lostCursor(q.cursor);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Count all eligible families in scope, not just those after the cursor.
  const where = `deleted_at IS NULL AND anonymized_at IS NULL AND contact_opt_out = 0
         AND stage_key NOT IN ('lost', 'disqualified')
         AND (next_step_at < ? OR assignee_id NOT IN (${ACTIVE_USER_IDS_SQL}))
         AND ${s.sql}`;
  const params = [now.toISOString(), ...s.params];
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Restore overdue-first (pre-pagination query); equal timestamps use id, then null dates form the final group.
  const after = !cursor ? '' : cursor[0] === null ? ' AND next_step_at IS NULL AND id > ?'
    : ' AND (next_step_at > ? OR (next_step_at = ? AND id > ?) OR next_step_at IS NULL)';
  const afterParams = !cursor ? [] : cursor[0] === null ? [cursor[1]] : [cursor[0], cursor[0], cursor[1]];
  type LostRow = { id: string; next_step_at: string | null; lost_reason: LostReason };
  const [page, count] = await db.batch<LostRow | { n: number }>([
    db.prepare(`SELECT id, parent_name, source_key, stage_key, next_step, next_step_at, assignee_id,
              CASE WHEN assignee_id NOT IN (${ACTIVE_USER_IDS_SQL}) THEN 'assignee_inactive' ELSE 'next_step_overdue' END AS lost_reason
       FROM families WHERE ${where}${after}
       ORDER BY next_step_at ASC NULLS LAST, id ASC LIMIT ?`).bind(...params, ...afterParams, limit + 1),
    db.prepare(`SELECT COUNT(*) AS n FROM families WHERE ${where}`).bind(...params),
  ]);
  const results = page!.results as LostRow[], families = results.slice(0, limit);
  const last = families[families.length - 1];
  return { families, next_cursor: results.length > limit && last ? encodeLostCursor(last.next_step_at, last.id) : null, total: (count!.results[0] as { n: number }).n };
}

// ---------- للـ Kanban (وحدة pipeline) ----------

/** كارت الـ Kanban — من غير أرقام أو إيميل (الـ board مش محتاجهم، ومش كل اللي بيقرا مسموحله). */
export interface BoardCardRow {
  id: string;
  parent_name: string | null;
  priority: 'hot' | 'warm' | 'cold' | null;
  stage_key: string;
  next_step: string;
  next_step_at: string;
  assignee_id: string;
  out_of_market: number;
  contact_opt_out: number;
  created_at: string;
  updated_at: string;
}

const BOARD_COLS = `id, parent_name, priority, stage_key, next_step, next_step_at, assignee_id, out_of_market, contact_opt_out, created_at, updated_at`;

/**
 * كروت مرحلة واحدة (بالـ cache `stage_key`)، جوه نطاق الطالب، الأقرب خطوة جاية الأول.
 * cursor = `<next_step_at>|<id>` لآخر كارت في الصفحة اللي فاتت.
 */
export function boardCardsStatement(db: D1Database, auth: Authorization, stage: string, limit: number, cursor?: { at: string; id: string }) {
  const s = scopeWhere(auth);
  const after = cursor ? 'AND (next_step_at > ? OR (next_step_at = ? AND id > ?))' : '';
  return db
    .prepare(
      `SELECT ${BOARD_COLS} FROM families
       WHERE deleted_at IS NULL AND stage_key = ? AND ${s.sql} ${after}
       ORDER BY next_step_at, id LIMIT ?`,
    )
    .bind(stage, ...s.params, ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), limit);
}

/** عدد الكروت في كل مرحلة جوه نطاق الطالب. */
export async function countByStage(db: D1Database, auth: Authorization): Promise<Record<string, number>> {
  const s = scopeWhere(auth);
  const { results } = await db
    .prepare(`SELECT stage_key, COUNT(*) AS n FROM families WHERE deleted_at IS NULL AND ${s.sql} GROUP BY stage_key`)
    .bind(...s.params)
    .all<{ stage_key: string; n: number }>();
  return Object.fromEntries(results.map((r) => [r.stage_key, r.n]));
}

export interface StageCacheRow {
  id: string;
  stage_key: string;
  stage_cached_at: string | null;
  lost_reason_key: string | null;
  disqualify_reason_key: string | null;
}

/** الـ cache بتاع المرحلة (للمقارنة بـ stage_history) — صفحات بالـ id، من غير بيانات شخصية. */
export async function stageCachePage(db: D1Database, afterId: string | null, limit: number): Promise<StageCacheRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, stage_key, stage_cached_at, lost_reason_key, disqualify_reason_key FROM families
       WHERE deleted_at IS NULL AND id > ?1 ORDER BY id LIMIT ?2`,
    )
    .bind(afterId ?? '', limit)
    .all<StageCacheRow>();
  return results;
}

// ===== المرحلة ٢ (أحمد، ٢٩ نوفمبر ٢٠٢٦): المحادثات بتسأل هنا قبل أي إرسال =====
export interface SendContact { phone_e164: string; has_whatsapp: number | null }
/** الرقم اللي بنبعت عليه: الأساسي لو مش متعلم «مفيش واتساب»، وإلا أول رقم عليه واتساب. */
export async function familySendContact(db: D1Database, familyId: string): Promise<SendContact | null> {
  return db.prepare(
    `SELECT phone_e164, has_whatsapp FROM family_contacts WHERE family_id = ?1 AND deleted_at IS NULL AND phone_e164 IS NOT NULL
     ORDER BY CASE WHEN has_whatsapp = 0 THEN 1 ELSE 0 END, is_primary DESC, created_at LIMIT 1`,
  ).bind(familyId).first<SendContact>();
}
/** الكارت مفتوح (مش مدموج/ممسوح/متخفي) — شرط للـ commit قبل أي رسالة. */
export const OPEN_UNANONYMIZED_FAMILY_SQL = 'SELECT 1 FROM families WHERE id = ?1 AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL';
/** الكارت مفتوح ومن غير opt-out وقت الـ commit. */
export const CONTACTABLE_FAMILY_SEND_SQL = OPEN_UNANONYMIZED_FAMILY_SQL + ' AND contact_opt_out = 0';
/** فلتر شريحة «في مرحلة معينة» (قراءة بس). ?1 = مفتاح المرحلة. */
export const SEGMENT_STAGE_IS_SQL = 'SELECT id AS family_id FROM families WHERE stage_key = ?1 AND merged_into_id IS NULL AND deleted_at IS NULL';
/** حقائق الإرسال لمجموعة كروت مرة واحدة (معاينة الشريحة). ids = JSON array. */
export async function familiesSendFacts(db: D1Database, idsJson: string) {
  const r = await db.prepare(
    `SELECT f.id, f.contact_opt_out, f.anonymized_at, f.deleted_at, f.merged_into_id,
       (SELECT c.phone_e164 FROM family_contacts c WHERE c.family_id = f.id AND c.deleted_at IS NULL AND c.phone_e164 IS NOT NULL ORDER BY CASE WHEN c.has_whatsapp = 0 THEN 1 ELSE 0 END, c.is_primary DESC, c.created_at LIMIT 1) AS phone,
       (SELECT c.has_whatsapp FROM family_contacts c WHERE c.family_id = f.id AND c.deleted_at IS NULL AND c.phone_e164 IS NOT NULL ORDER BY CASE WHEN c.has_whatsapp = 0 THEN 1 ELSE 0 END, c.is_primary DESC, c.created_at LIMIT 1) AS has_whatsapp
     FROM families f WHERE f.id IN (SELECT value FROM json_each(?1))`,
  ).bind(idsJson).all<{ id: string; contact_opt_out: number; anonymized_at: string | null; deleted_at: string | null; merged_into_id: string | null; phone: string | null; has_whatsapp: number | null }>();
  return r.results;
}
/** فيه طلب ترشيح لنفس الأسرة في فترة الانتظار (غير طلب التقرير ده نفسه)؟ */
export async function referralAskRecent(db: D1Database, familyId: string, sinceIso: string, exceptReportId: string): Promise<boolean> {
  return !!(await db.prepare('SELECT 1 FROM referral_asks WHERE family_id = ?1 AND deleted_at IS NULL AND asked_at >= ?2 AND COALESCE(trigger_ref_id, \'\') <> ?3').bind(familyId, sinceIso, exceptReportId).first());
}
/** عدد الكروت الجديدة في فترة (ملخص الأسبوع للمساعد). */
export async function newFamiliesCount(db: D1Database, fromIso: string, toIso: string): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM families WHERE created_at >= ?1 AND created_at < ?2 AND merged_into_id IS NULL').bind(fromIso, toIso).first<{ n: number }>();
  return r?.n ?? 0;
}

/** للمساعد: بحث بالاسم في الكروت اللي الدور يشوفها (من غير تليفونات ولا إيميلات). */
export async function searchFamiliesForAssistant(db: D1Database, auth: Authorization, q: string, limit = 5) {
  const s = scopeWhere(auth);
  const like = likeContains(searchNameKey(q));
  const { results } = await db.prepare(`SELECT id, parent_name, stage_key, priority, next_step, next_step_at, assignee_id, contact_opt_out, country, timezone
    FROM families WHERE deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL AND ${searchNameSql('parent_name')} LIKE ? ESCAPE '\\' AND ${s.sql} ORDER BY updated_at DESC LIMIT ?`)
    .bind(like, ...s.params, limit).all<{ id: string; parent_name: string | null; stage_key: string; priority: string | null; next_step: string | null; next_step_at: string | null; assignee_id: string | null; contact_opt_out: number; country: string | null; timezone: string | null }>();
  return results;
}
export async function childNames(db: D1Database, familyId: string): Promise<string[]> {
  const { results } = await db.prepare('SELECT name FROM children WHERE family_id = ?1 AND deleted_at IS NULL ORDER BY created_at').bind(familyId).all<{ name: string | null }>();
  return results.map((r) => r.name ?? '').filter(Boolean);
}
