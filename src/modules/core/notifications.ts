// جرس إشعارات السيستم: القراءة (السجل + الإشارات الحية) وتعليم المقروء. للمالك والإدارة بس، بنفس بوابة صحة السيستم.
// الكتابة الوحيدة هنا: حالة القراءة لكل مستخدم (system_notification_reads). الإشعار نفسه بيتكتب من systemAlertStatements.
import type { AppendWriter, RouteHandler } from '../../contracts/module';
import type { Tx } from '../../contracts/module';
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError } from '../../contracts/api';
import { effectiveScope } from '../../contracts/effective-grants';
import { readJsonObject } from '../../shared/body';
import { ulid } from '../../shared/ulid';
import {
  categorySql, classifyNotification, notificationDocument, notificationState, notificationTitle, NOTIFICATION_CATEGORY_FILTERS, NOTIFICATION_FILTERS, NOTIFICATION_PAGE_SIZE, notificationScopeSql, SYSTEM_NOTIFICATION_UPSERT,
  type LiveSignal, type NotificationCategoryFilter, type NotificationDocumentKind, type NotificationFilter, type NotificationPage, type NotificationSummary, type SystemNotification,
} from '../../shared/system-notifications';
import { CRON_STALE_AFTER_MS } from '../../worker/cron-health-policy';
import { getUserRef } from './queries';
import { countDeadEvents } from './dead-events';
import { countRetryableFailedEvents, readCronHealth, readJobHealthCounts } from './health-queries';

type Ctx = Parameters<RouteHandler>[0];
const UNREAD = '(r.read_at IS NULL OR r.read_at < n.alerted_at)';
const MAX_MARK = 100;

/** نفس بوابة «صحة السيستم»: مستخدم بشري نشط، مالك أو إدارة، وصلاحية system.health على الكل. */
async function viewer(c: Ctx): Promise<string> {
  const p = c.var.principal;
  if (p?.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin') || effectiveScope(p, 'system.health') !== 'all')
    throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const u = await getUserRef(c.env.DB, p.userId);
  if (!u?.active || u.role !== p.role) throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  return p.userId;
}

interface Row { id: string; dedupe_key: string; title: string; occurrences: number; first_at: string; last_at: string; unread: number; task_id: string | null; task_status: string | null; task_deleted: string | null; task_updated_at: string | null }
type Document = { kind: NotificationDocumentKind; id: string; family_id: string | null };
const docKey = (kind: NotificationDocumentKind, id: string) => kind + ':' + id;

/**
 * مستندات الإشعارات في الصفحة الحالية: استعلام واحد لكل نوع على اللي في الصفحة بس (٣٠ صف كتير قليل).
 * المستند اللي اتمسح مبيطلعش، فالإشعار بيفتح صفحته بدل لينك ميت.
 */
async function resolveDocuments(db: D1Database, rows: Row[]): Promise<Map<string, Document>> {
  const ids: Record<NotificationDocumentKind, Set<string>> = { invoice: new Set(), payment: new Set() };
  for (const r of rows) { const d = notificationDocument(r.dedupe_key); if (d) ids[d.kind].add(d.id); }
  const out = new Map<string, Document>();
  for (const kind of ['invoice', 'payment'] as const) {
    const list = [...ids[kind]];
    if (!list.length) continue;
    const marks = list.map((_, i) => '?' + (i + 1)).join(',');
    const table = kind === 'invoice' ? 'invoices' : 'payments';
    const found = await db.prepare(`SELECT id, family_id FROM ${table} WHERE id IN (${marks})`).bind(...list).all<{ id: string; family_id: string | null }>();
    for (const row of found.results) out.set(docKey(kind, row.id), { kind, id: row.id, family_id: row.family_id ?? null });
  }
  return out;
}

function toNotification(r: Row, documents: Map<string, Document>): SystemNotification {
  const ref = notificationDocument(r.dedupe_key);
  return {
    id: r.id, title: notificationTitle(r.title), ...classifyNotification(r.dedupe_key), occurrences: r.occurrences,
    first_at: r.first_at, last_at: r.last_at, state: notificationState(r.task_status, r.task_deleted !== null, r.task_updated_at, r.last_at),
    unread: r.unread === 1, task_id: r.task_id,
    document: ref ? documents.get(docKey(ref.kind, ref.id)) ?? null : null,
  };
}

const CURSOR = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\|([A-Za-z0-9_]{1,64})$/;
export async function listNotifications(db: D1Database, userId: string, filter: NotificationFilter, cursor: string | null, category: NotificationCategoryFilter = 'all'): Promise<NotificationPage> {
  const m = cursor === null ? null : CURSOR.exec(cursor);
  if (cursor !== null && !m) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'cursor');
  const where = ['n.deleted_at IS NULL', notificationScopeSql('n.dedupe_key')];
  if (filter === 'unread') where.push(UNREAD);
  if (filter === 'open') where.push("t.status = 'open' AND t.deleted_at IS NULL");
  const categoryWhere = categorySql('n.dedupe_key', category);
  if (categoryWhere) where.push(categoryWhere);
  if (m) where.push('(n.last_at < ?2 OR (n.last_at = ?2 AND n.id < ?3))');
  const rows = (await db.prepare(
    `SELECT n.id, n.dedupe_key, n.title, n.occurrences, n.first_at, n.last_at,
       CASE WHEN ${UNREAD} THEN 1 ELSE 0 END AS unread,
       t.id AS task_id, t.status AS task_status, t.deleted_at AS task_deleted, t.updated_at AS task_updated_at
     FROM system_notifications n
     LEFT JOIN tasks t ON t.dedupe_key = n.dedupe_key AND t.scope = 'system'
     LEFT JOIN system_notification_reads r ON r.notification_id = n.id AND r.user_id = ?1
     WHERE ${where.join(' AND ')}
     ORDER BY n.last_at DESC, n.id DESC LIMIT ${NOTIFICATION_PAGE_SIZE + 1}`,
  ).bind(...(m ? [userId, m[1], m[2]] : [userId])).all<Row>()).results;
  const page = rows.slice(0, NOTIFICATION_PAGE_SIZE), documents = await resolveDocuments(db, page);
  const items = page.map(r => toNotification(r, documents));
  const last = items[items.length - 1];
  return { items, next_cursor: rows.length > NOTIFICATION_PAGE_SIZE && last ? last.last_at + '|' + last.id : null };
}

/** الإشارات الحية: حالة دلوقتي من صحة السيستم، مش متخزنة، وبتختفي لوحدها لما تتحل. */
export async function liveSignals(db: D1Database, now: Date): Promise<LiveSignal[]> {
  const [cron, dead, retrying, jobs] = await Promise.all([readCronHealth(db, now), countDeadEvents(db), countRetryableFailedEvents(db), readJobHealthCounts(db)]);
  const out: LiveSignal[] = [];
  for (const name of ['every5m', 'daily'] as const) {
    const h = cron[name];
    if (h.at === null) continue; // مفيش قراءة خالص = «مش معروف»، مش عطل (staging من غير cron)
    const lastOk = h.last_success_at === null ? null : Date.parse(h.last_success_at);
    const stale = lastOk === null || !Number.isFinite(lastOk) || now.getTime() - lastOk > CRON_STALE_AFTER_MS[name];
    if (h.result === 'failed' || stale)
      out.push({ key: name === 'every5m' ? 'cron_every5m' : 'cron_daily', severity: 'critical', count: 1, link: 'systemHealth',
        title: name === 'every5m' ? (stale ? 'الـ Cron (كل ٥ دقايق) مشتغلش بنجاح من أكتر من ساعتين' : 'آخر تشغيل للـ Cron (كل ٥ دقايق) فشل') : (stale ? 'الـ Cron اليومي مشتغلش بنجاح من أكتر من ٢٦ ساعة' : 'آخر تشغيل للـ Cron اليومي فشل') });
  }
  if (dead > 0) out.push({ key: 'dead_events', severity: 'critical', count: dead, link: 'systemHealth', title: `${dead} حدث فشل نهائيًا ومستني إعادة تشغيل` });
  if (retrying > 0) out.push({ key: 'retrying_events', severity: 'warning', count: retrying, link: 'systemHealth', title: `${retrying} حدث فشل وبيتعاد تلقائيًا` });
  if (jobs.failed_count > 0) out.push({ key: 'failed_jobs', severity: 'warning', count: jobs.failed_count, link: 'systemHealth', title: `${jobs.failed_count} شغل في الخلفية فشل` });
  return out;
}

export async function notificationSummary(db: D1Database, userId: string, now: Date): Promise<NotificationSummary> {
  const keys = (await db.prepare(
    `SELECT n.dedupe_key FROM system_notifications n
     LEFT JOIN system_notification_reads r ON r.notification_id = n.id AND r.user_id = ?1
     WHERE n.deleted_at IS NULL AND ${notificationScopeSql('n.dedupe_key')} AND ${UNREAD}`,
  ).bind(userId).all<{ dedupe_key: string }>()).results;
  return { unread: keys.length, unread_critical: keys.filter(k => classifyNotification(k.dedupe_key).severity === 'critical').length, live: await liveSignals(db, now) };
}

/** تعليم مقروء: ids محددة (لحد 100) أو الكل. القراءة بتاخد وقت الطلب، فأي رجوع للتنبيه بعدها يرجّعه غير مقروء. */
export function markNotificationsRead(tx: Tx, userId: string, target: { all: true } | { ids: string[] }, at: string) {
  const upsert = `INSERT INTO system_notification_reads (id, notification_id, user_id, read_at, created_at, created_by, updated_at, updated_by)
    SELECT ?1 || n.id, n.id, ?2, ?3, ?3, ?4, ?3, ?4 FROM system_notifications n
    LEFT JOIN system_notification_reads r ON r.notification_id = n.id AND r.user_id = ?2
    WHERE n.deleted_at IS NULL AND ${notificationScopeSql('n.dedupe_key')} AND ${UNREAD} AND n.alerted_at <= ?3 %IDS%
    ON CONFLICT (notification_id, user_id) DO UPDATE SET read_at = excluded.read_at, updated_at = excluded.updated_at, updated_by = excluded.updated_by`;
  const prefix = ulid() + '_';
  if ('all' in target) {
    tx.run(upsert.replace('%IDS%', ''), [prefix, userId, at, tx.actor], { entity: 'system_notification_reads', entityId: userId, action: 'mark_all_read', after: { read_at: at } });
    return;
  }
  const ids = [...new Set(target.ids)];
  const marks = ids.map((_, i) => '?' + (i + 5)).join(',');
  tx.run(upsert.replace('%IDS%', `AND n.id IN (${marks})`), [prefix, userId, at, tx.actor, ...ids], { entity: 'system_notification_reads', entityId: userId, action: 'mark_read', after: { ids, read_at: at } });
}

/** GET /api/system/notifications?filter=all|unread|open&category=<تصنيف>&cursor= */
export const notificationsList: RouteHandler = async (c) => {
  const userId = await viewer(c);
  const filter = (c.req.query('filter') ?? 'all') as NotificationFilter;
  if (!NOTIFICATION_FILTERS.includes(filter)) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'filter');
  const category = (c.req.query('category') ?? 'all') as NotificationCategoryFilter;
  if (!NOTIFICATION_CATEGORY_FILTERS.includes(category)) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'category');
  const cursor = c.req.query('cursor') ?? null;
  if (cursor !== null && cursor.length > 128) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'cursor');
  return c.json(await listNotifications(c.env.DB, userId, filter, cursor, category));
};

/** GET /api/system/notifications/summary — عداد الجرس (غير المقروء + الإشارات الحية). */
export const notificationsSummary: RouteHandler = async (c) => {
  const userId = await viewer(c);
  return c.json(await notificationSummary(c.env.DB, userId, new Date()));
};

/** POST /api/system/notifications/read — body: {all:true} أو {ids:[...]} */
export const notificationsMarkRead: RouteHandler = async (c) => {
  const userId = await viewer(c);
  const body = await readJsonObject(c.req.raw);
  let target: { all: true } | { ids: string[] };
  if (body.all === true && body.ids === undefined) target = { all: true };
  else if (Array.isArray(body.ids) && body.ids.length > 0 && body.ids.length <= MAX_MARK && body.ids.every(x => typeof x === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(x)) && body.all === undefined) target = { ids: body.ids as string[] };
  else throw new ApiError('validation', REASON_TEXT.invalid_limit, 'invalid_limit');
  const tx = c.var.tx;
  markNotificationsRead(tx, userId, target, new Date().toISOString());
  await tx.commit();
  return c.json({ ok: true });
};

/**
 * appender الإشعار (ملك core): أي وحدة بترفع تنبيه نظام من جوه ترانزاكشن إجراء بتستخدمه — `tx.append('core.systemNotification', …)`.
 * نفس نص upsert بتاع كاتب الـ batch، فمفيش قاعدتين للعدّاد أو لإعادة التنبيه.
 */
export function appendSystemNotification(writer: AppendWriter, payload: unknown): { id: string } {
  const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const dedupeKey = typeof p.dedupeKey === 'string' ? p.dedupeKey : '';
  const title = typeof p.title === 'string' ? p.title : '';
  const actor = typeof p.actor === 'string' ? p.actor : '';
  const at = typeof p.at === 'string' ? p.at : '';
  if (!dedupeKey || dedupeKey.length > 300 || !title.trim() || !actor || !Number.isFinite(Date.parse(at))) throw new Error('invalid system notification payload');
  const id = ulid();
  writer.run(SYSTEM_NOTIFICATION_UPSERT, [id, dedupeKey, notificationTitle(title), at, actor],
    { entity: 'system_notifications', entityId: id, action: 'create', after: { dedupe_key: dedupeKey } });
  return { id };
}
