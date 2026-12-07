// جرس إشعارات السيستم (0173) — بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { systemAlertStatements } from '../src/worker/alerts';
import { deadEventAlertStatements } from '../src/worker/dead-event-alerts';
import { classifyNotification, notificationTitle, type NotificationPage, type NotificationSummary } from '../src/shared/system-notifications';
import { ulid } from '../src/shared/ulid';
import { call, count, resetTables } from './support/harness';
import { frt, resetFamilies } from './support/families-harness';

const base = new Date(Date.now() - 3_600_000);
const at = (min: number) => new Date(base.getTime() + min * 60_000);
const alert = (key: string, title: string, when: Date, eventId?: string) =>
  env.DB.batch(systemAlertStatements(env.DB, { dedupeKey: key, title, actor: 'cron:test', now: when, ...(eventId ? { eventId } : {}) }));
const list = async (role: 'owner' | 'admin', q = '') => (await call(frt, 'GET', '/api/system/notifications' + q, { role })).json<NotificationPage>();
const summary = async (role: 'owner' | 'admin') => (await call(frt, 'GET', '/api/system/notifications/summary', { role })).json<NotificationSummary>();
const read = (role: 'owner' | 'admin', body: unknown) => call(frt, 'POST', '/api/system/notifications/read', { role, body });

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare('DELETE FROM system_notification_reads'), env.DB.prepare('DELETE FROM system_notifications')]);
  await resetTables(); await resetFamilies();
});

describe('system notifications', () => {
  it('every system alert lands in the bell in the same batch, once per key, counting repeats', async () => {
    await alert('email_failed:2026-12-06', 'إرسال الإيميل فشل (401) — راجع ربط Gmail', at(0));
    await alert('email_failed:2026-12-06', 'إرسال الإيميل فشل (401) — راجع ربط Gmail', at(5));
    await alert('job_failed:j1', 'Job فشل نهائي: demo (j1)', at(10));
    expect(await count('SELECT COUNT(*) AS n FROM system_notifications')).toBe(2);
    const page = await list('owner');
    expect(page.items.map(i => [i.title, i.category, i.severity, i.occurrences, i.state, i.unread])).toEqual([
      ['Job فشل نهائي: demo (j1)', 'jobs', 'critical', 1, 'open', true],
      ['إرسال الإيميل فشل (401) — راجع ربط Gmail', 'integrations', 'warning', 2, 'open', true],
    ]);
    expect(page.items[0]!.task_id).toBeTruthy();
    const s = await summary('admin');
    expect(s.unread).toBe(2); expect(s.unread_critical).toBe(1);
  });

  it('dead-event alerts keep a clean title; ids and counters stay out of the bell text', async () => {
    const e1 = ulid(), e2 = ulid();
    for (const [id, m] of [[e1, 0], [e2, 1]] as const)
      await env.DB.batch(deadEventAlertStatements(env.DB, { dedupeKey: 'event_failed:handler_failure:2026-12-06', title: 'أحداث فشلت نهائيًا: خطأ في المعالجة', actor: 'cron:outbox', now: at(m), eventId: id }));
    const [n] = (await list('admin')).items;
    expect(n).toMatchObject({ title: 'أحداث فشلت نهائيًا: خطأ في المعالجة', occurrences: 2, severity: 'critical', category: 'events', link: 'systemHealth' });
    expect(JSON.stringify(n)).not.toContain(e1);
  });

  it('read state is per user; a repeat while the task is open stays read; a repeat after closing alerts again', async () => {
    await alert('fx_rate:missing:2026-12-06', 'سعر صرف الشهر ناقص', at(0));
    const id = (await list('owner')).items[0]!.id;
    expect((await read('owner', { ids: [id] })).status).toBe(200);
    expect((await list('owner')).items[0]!.unread).toBe(false);
    expect((await list('admin')).items[0]!.unread).toBe(true);
    // تكرار والمهمة لسه مفتوحة: العداد بيزيد بس مبيصحيش الناس تاني
    await alert('fx_rate:missing:2026-12-06', 'سعر صرف الشهر ناقص', at(1));
    expect((await list('owner')).items[0]).toMatchObject({ unread: false, occurrences: 2, state: 'open' });
    // الإدارة قفلت المهمة، وبعدها المشكلة رجعت: غير مقروء من تاني وحالته «رجع تاني»
    await env.DB.prepare("UPDATE tasks SET status='done', updated_at=?2 WHERE dedupe_key=?1").bind('fx_rate:missing:2026-12-06', at(2).toISOString()).run();
    expect((await list('owner')).items[0]!.state).toBe('closed');
    await alert('fx_rate:missing:2026-12-06', 'سعر صرف الشهر ناقص', at(120)); // بعد وقت القراءة الفعلي
    expect((await list('owner')).items[0]).toMatchObject({ unread: true, state: 'recurred', occurrences: 3 });
    expect((await list('owner', '?filter=open')).items).toHaveLength(0);
    expect((await list('owner', '?filter=unread')).items).toHaveLength(1);
  });

  it('mark all read, audited without values; pagination is stable and complete', async () => {
    for (let i = 0; i < 35; i++) await alert('job_failed:' + i, 'Job فشل نهائي ' + i, at(i));
    const first = await list('admin');
    expect(first.items).toHaveLength(30); expect(first.next_cursor).toBeTruthy();
    const second = await list('admin', '?cursor=' + encodeURIComponent(first.next_cursor!));
    expect(second.items).toHaveLength(5); expect(second.next_cursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map(i => i.id)).size).toBe(35);
    expect((await read('admin', { all: true })).status).toBe(200);
    expect((await summary('admin')).unread).toBe(0);
    expect((await summary('owner')).unread).toBe(35);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='system_notification_reads' AND action='mark_all_read' AND entity_id='u_admin'")).toBe(1);
  });

  it('only owner and admin can see or mark the bell; bad input is refused', async () => {
    await alert('portal_login_flood:2026-12-06', 'بوابة الأهل: محاولات كتيرة', at(0));
    expect((await call(frt, 'GET', '/api/system/notifications/summary')).status).toBe(401);
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) {
      expect((await call(frt, 'GET', '/api/system/notifications', { role })).status).toBe(403);
      expect((await call(frt, 'GET', '/api/system/notifications/summary', { role })).status).toBe(403);
      expect((await call(frt, 'POST', '/api/system/notifications/read', { role, body: { all: true } })).status).toBe(403);
    }
    expect((await call(frt, 'GET', '/api/system/notifications', { token: 'system.health' })).status).toBe(403);
    expect((await call(frt, 'GET', '/api/system/notifications?filter=x', { role: 'owner' })).status).toBe(400);
    expect((await call(frt, 'GET', '/api/system/notifications?cursor=bad', { role: 'owner' })).status).toBe(400);
    for (const body of [{}, { ids: [] }, { all: true, ids: ['a'] }, { ids: ['x y'] }, { ids: Array.from({ length: 101 }, (_, i) => 'n' + i) }])
      expect((await read('owner', body)).status).toBe(400);
  });

  it('live signals come from system health and vanish when healthy', async () => {
    expect((await summary('owner')).live).toEqual([]);
    await env.DB.prepare(`INSERT INTO events(id,name,payload_json,emitted_by,at,updated_at,status,attempts,last_error) VALUES (?1,'family.created','{}','cron:test',?2,?2,'failed',5,'x')`).bind(ulid(), at(0).toISOString()).run();
    const live = (await summary('owner')).live;
    expect(live).toEqual([expect.objectContaining({ key: 'dead_events', severity: 'critical', count: 1, link: 'systemHealth' })]);
  });

  it('reset-code issuance never reaches the owner centre; a flagged redemption is a real security alert', async () => {
    // إصدار الكود: مفيش إشعار (وقرار 7 ديسمبر شال المهمة كمان من الـ handler — ده حارس الكاتب لو حد نادى بيه).
    await alert('reset_code_issued:code1', 'كود استعادة كلمة سر اتصدر لحساب u_t بواسطة u_owner.', at(0));
    expect(await count("SELECT COUNT(*) AS n FROM system_notifications WHERE dedupe_key = 'reset_code_issued:code1'")).toBe(0);
    // صف دخل السجل بالغلط (زي backfill 0177) مبيظهرش في القائمة ولا في العداد ولا بيتعلّم مقروء
    await env.DB.prepare("INSERT INTO system_notifications(id,dedupe_key,title,occurrences,first_at,last_at,alerted_at,created_at,created_by,updated_at,updated_by) VALUES('ntf_legacy','reset_code_issued:code2','كود قديم',1,?1,?1,?1,?1,'legacy',?1,'legacy')").bind(at(1).toISOString()).run();
    expect((await list('owner')).items).toHaveLength(0);
    expect((await summary('owner')).unread).toBe(0);
    expect((await read('owner', { all: true })).status).toBe(200);
    expect(await count("SELECT COUNT(*) AS n FROM system_notification_reads WHERE notification_id = 'ntf_legacy'")).toBe(0);
    // الاسترداد من نفس عنوان الشبكة: حالة أمنية ← إشعار حرج بفئة الأمان
    await alert('reset_code_flagged:code3', 'كود استعادة كلمة سر اتسترد من نفس عنوان الشبكة اللي اتصدر منه.', at(2));
    const [n] = (await list('owner')).items;
    expect(n).toMatchObject({ category: 'security', severity: 'critical', unread: true });
  });

  it('classification and title helpers', () => {
    expect(classifyNotification('meta_audience_remove_failed:j:a')).toMatchObject({ category: 'privacy', severity: 'critical' });
    expect(classifyNotification('something_new:1')).toEqual({ category: 'system', severity: 'warning', link: 'tasks' });
    expect(notificationTitle('أحداث فشلت (12)\nid1\nid2')).toBe('أحداث فشلت');
    expect(notificationTitle('Job فشل نهائي: x (01ABC)')).toBe('Job فشل نهائي: x (01ABC)');
  });
});
