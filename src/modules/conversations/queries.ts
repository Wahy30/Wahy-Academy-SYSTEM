// استعلامات قراءة بس من جداول conversations — الوحدات التانية (families، assistant، reports) بتستخدمها.
export interface MessageRow {
  id: string;
  family_id: string | null;
  phone_e164: string | null;
  contact_name: string | null;
  channel: string;
  direction: 'in' | 'out';
  message_type: string;
  body: string | null;
  template_id: string | null;
  category: string | null;
  sent_via: string;
  status: string;
  error_code: string | null;
  business_number: string | null;
  broadcast_id: string | null;
  at: string;
  by_user_id: string | null;
  external_id: string | null;
  ad_referral: number;
  ctwa_clid: string | null;
  ad_id: string | null;
  ad_campaign_id: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
}

export const getMessage = (db: D1Database, id: string) => db.prepare('SELECT * FROM message_log WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<MessageRow>();

export interface WindowRow {
  family_id: string;
  last_client_msg_at: string | null;
  last_out_at: string | null;
  window_24h_until: string | null;
  window_72h_until: string | null;
  awaiting_since: string | null;
  escalated_at: string | null;
}
export const getWindow = (db: D1Database, familyId: string) =>
  db.prepare('SELECT family_id, last_client_msg_at, last_out_at, window_24h_until, window_72h_until, awaiting_since, escalated_at FROM whatsapp_windows WHERE family_id = ?1').bind(familyId).first<WindowRow>();

/** آخر رسايل الكارت (للمساعد: ملخص/مسودة/أولوية) — من الأقدم للأحدث. */
export async function recentMessages(db: D1Database, familyId: string, limit = 20): Promise<Pick<MessageRow, 'direction' | 'body' | 'at'>[]> {
  const r = await db.prepare(`SELECT direction, body, at FROM (SELECT direction, body, at FROM message_log WHERE family_id = ?1 AND deleted_at IS NULL AND body IS NOT NULL ORDER BY at DESC LIMIT ?2) ORDER BY at`)
    .bind(familyId, limit).all<Pick<MessageRow, 'direction' | 'body' | 'at'>>();
  return r.results;
}

/** عدد الرسايل الداخلة في فترة (للتقارير). */
export async function inboundCount(db: D1Database, fromIso: string, toIso: string): Promise<number> {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM message_log WHERE direction = 'in' AND at >= ?1 AND at < ?2 AND deleted_at IS NULL").bind(fromIso, toIso).first<{ n: number }>();
  return r?.n ?? 0;
}

/** الكروت اللي عليها ولي أمر مستني رد دلوقتي. */
export async function awaitingCount(db: D1Database, scope?: { sql: string; params: unknown[] }): Promise<number> {
  // scope لازم يكون على f.assignee_id (scopeWhere(auth, 'f.assignee_id')). مع scope (نطاق صلاحية الطالب) العدد بيتحسب على كروته بس؛ من غيره العدد الكلي (للاستخدام الداخلي).
  const r = scope
    ? await db.prepare(`SELECT COUNT(*) AS n FROM whatsapp_windows w JOIN families f ON f.id = w.family_id WHERE w.awaiting_since IS NOT NULL AND f.deleted_at IS NULL AND ${scope.sql}`).bind(...scope.params).first<{ n: number }>()
    : await db.prepare('SELECT COUNT(*) AS n FROM whatsapp_windows WHERE awaiting_since IS NOT NULL').first<{ n: number }>();
  return r?.n ?? 0;
}
