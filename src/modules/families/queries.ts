// استعلامات قراءة بس — وحدات تانية (pipeline، tasks، reports) تقدر تستخدمها.
import { ApiError, type Authorization } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import { ACTIVE_USER_IDS_SQL } from '../core/queries';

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
export function canSeePhones(auth: Authorization): boolean {
  const p = auth.principal;
  if (p.kind === 'service') return p.scopes.includes('families.phones.read');
  return scopeFor(p.role, 'families.phones.read') !== null;
}

/** الكارت لو موجود وجوه نطاق الطالب — وإلا not_found (منفرقش بين «مش موجود» و«مش بتاعك»). */
export async function getFamilyScoped(db: D1Database, auth: Authorization, id: string): Promise<FamilyRow> {
  const s = scopeWhere(auth);
  const row = await db
    .prepare(`SELECT * FROM families WHERE id = ? AND ${s.sql}`)
    .bind(id, ...s.params)
    .first<FamilyRow>();
  if (!row) throw new ApiError('not_found', 'family not found');
  if (row.deleted_at) {
    throw new ApiError('not_found', row.merged_into_id ? `family merged into ${row.merged_into_id}` : 'family not found');
  }
  return row;
}

/** للوحدات التانية (pipeline/tasks): الكارت من غير فلترة صلاحية. */
export async function getFamily(db: D1Database, id: string): Promise<FamilyRow | null> {
  return db.prepare('SELECT * FROM families WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<FamilyRow>();
}

/**
 * كل الكروت اللي اتدمجت في الكارت ?1 بأي عمق (A ← B ← C): recursive CTE — مراجعة الأمان نقطة ٢.
 * بيرجع عمود id واحد (من غير ?1 نفسه).
 */
export const MERGED_CHAIN_SQL = `WITH RECURSIVE merged_chain(id) AS (
    SELECT id FROM families WHERE merged_into_id = ?1
    UNION SELECT f.id FROM families f JOIN merged_chain m ON f.merged_into_id = m.id
  ) SELECT id FROM merged_chain`;

/** الكارت النهائي الحالي (بيمشي ورا merged_into_id لحد كارت مش مدموج). null لو مش موجود. */
export async function finalFamilyId(db: D1Database, id: string): Promise<string | null> {
  const r = await db
    .prepare(
      `WITH RECURSIVE up(id, next, depth) AS (
         SELECT id, merged_into_id, 0 FROM families WHERE id = ?1
         UNION ALL SELECT f.id, f.merged_into_id, up.depth + 1 FROM families f JOIN up ON f.id = up.next WHERE up.depth < 50
       ) SELECT id FROM up WHERE next IS NULL LIMIT 1`,
    )
    .bind(id)
    .first<{ id: string }>();
  return r?.id ?? null;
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
  return r ? (r.merged_into_id ?? r.id) : null;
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
export async function listLost(db: D1Database, auth: Authorization, now: Date, limit = 200) {
  const s = scopeWhere(auth);
  const { results } = await db
    .prepare(
      `SELECT id, parent_name, source_key, stage_key, next_step, next_step_at, assignee_id,
              CASE WHEN assignee_id NOT IN (${ACTIVE_USER_IDS_SQL}) THEN 'assignee_inactive' ELSE 'next_step_overdue' END AS lost_reason
       FROM families
       WHERE deleted_at IS NULL AND anonymized_at IS NULL AND contact_opt_out = 0
         AND stage_key NOT IN ('lost', 'disqualified')
         AND (next_step_at < ? OR assignee_id NOT IN (${ACTIVE_USER_IDS_SQL}))
         AND ${s.sql}
       ORDER BY next_step_at LIMIT ?`,
    )
    .bind(now.toISOString(), ...s.params, limit)
    .all<{ id: string; lost_reason: LostReason }>();
  return results;
}
