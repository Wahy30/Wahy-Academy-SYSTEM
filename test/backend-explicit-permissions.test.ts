// 9 ديسمبر 2026 (قرار الأب بعد جرد كل الراوتس برّه الحسابات): الإعلان يوصف الحارس بالحرف.
// الإعلان بيتضيّق لحد الحارس الحالي — مفيش دور جديد بيكسب صلاحية ومفيش سلوك بيتغيّر.
// الاستثناء الموثّق: PATCH /settings/config/:key راوت واحد بمستويين (أدمن للمفاتيح العادية، مالك لـ٤ مفاتيح)،
// فإعلانه settings.manage وسايب، والـ٤ مفاتيح لسه مالك-بس جوّه الخدمة — ده مقصود، مش ثغرة.
import { beforeAll, describe, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';
import { PERMISSIONS, ROLE_GRANTS } from '../src/contracts/permissions';
import { def as coreDef } from '../src/modules/core/module';
import { def as reportsDef } from '../src/modules/reports/module';
import { def as subsDef } from '../src/modules/subscriptions/module';

beforeAll(async () => { await resetFamilies(); });
const MISSING = '01HZZZZZZZZZZZZZZZZZZZZZZZ';
const route = (d: { routes: { method: string; path: string; permission: string }[] }, m: string, p: string) =>
  d.routes.find((r) => r.method === m && r.path === p)?.permission;

describe('الإعلانات بقت وصف الحارس', () => {
  it('النسخ الاحتياطي وتشغيل الجوبز: صلاحيات صريحة للمالك بس', () => {
    expect(route(coreDef, 'GET', '/settings/backup')).toBe('settings.backup');
    expect(route(coreDef, 'POST', '/settings/backup/run')).toBe('settings.backup');
    expect(route(coreDef, 'POST', '/system/jobs/run-once')).toBe('system.jobs');
    // as const مقصود: p بيتفهرس في ROLE_GRANTS، ولو بقى string التايب بيرفض الفهرسة (وبيبقى الاختبار بلا قيمة).
    for (const p of ['settings.backup', 'system.jobs'] as const) {
      expect(PERMISSIONS).toContain(p);
      expect(ROLE_GRANTS.owner[p], p).toBe('all');
      expect(ROLE_GRANTS.admin[p], p).toBeUndefined();
      for (const role of ['accountant', 'sales', 'teacher', 'coordinator', 'marketing'] as const)
        expect(ROLE_GRANTS[role][p], `${role} ${p}`).toBeUndefined();
    }
  });
  it('التوليد بأثر رجعي وتوليد الحصص: صلاحية إدارية صريحة للمالك والإدارة', () => {
    expect(route(subsDef, 'POST', '/subscriptions/:id/backfill')).toBe('subscriptions.admin');
    expect(route(subsDef, 'POST', '/subscriptions/generate-lessons')).toBe('subscriptions.admin');
    expect(ROLE_GRANTS.owner['subscriptions.admin']).toBe('all');
    expect(ROLE_GRANTS.admin['subscriptions.admin']).toBe('all');
    expect(ROLE_GRANTS.coordinator['subscriptions.admin']).toBeUndefined();
  });
  it('التقارير التنفيذية: صلاحية صريحة للمالك والإدارة', () => {
    expect(route(reportsDef, 'GET', '/reports/acquisition')).toBe('reports.executive');
    expect(route(reportsDef, 'GET', '/reports/decision-metrics')).toBe('reports.executive');
    expect(ROLE_GRANTS.owner['reports.executive']).toBe('all');
    expect(ROLE_GRANTS.admin['reports.executive']).toBe('all');
    expect(ROLE_GRANTS.accountant['reports.executive']).toBeUndefined();
    expect(ROLE_GRANTS.marketing['reports.executive']).toBeUndefined();
  });
  it('PATCH /settings/config/:key سايب settings.manage — استثناء موثّق مش سهو', () => {
    expect(route(coreDef, 'PATCH', '/settings/config/:key')).toBe('settings.manage');
    expect(ROLE_GRANTS.admin['settings.manage']).toBe('all');
  });
});

describe('السلوك زي ما هو: مفيش دور كسب ولا خسر', () => {
  it('settings/backup وjobs/run-once: الإدارة 403 زي قبل التعديل، والمالك بيعدّي البوابة', async () => {
    expect((await req('GET', '/settings/backup', 'admin')).status).toBe(403);
    expect((await req('POST', '/system/jobs/run-once', 'admin')).status).toBe(403);
    expect([200, 404]).toContain((await req('GET', '/settings/backup', 'owner')).status);
  });
  it('توليد الحصص: المنسق 403، والمالك والإدارة بيعدّوا البوابة', async () => {
    expect((await req('POST', '/subscriptions/generate-lessons', 'coordinator')).status).toBe(403);
    for (const role of ['owner', 'admin'] as const)
      expect([200, 409], role).toContain((await req('POST', '/subscriptions/generate-lessons', role)).status);
  });
  it('تقرير الاستحواذ وأرقام القرار: المحاسب والتسويق 403، والمالك والإدارة بيعدّوا', async () => {
    for (const role of ['accountant', 'marketing'] as const) {
      expect((await req('GET', '/reports/acquisition?from=2026-11-01&to=2026-11-08', role)).status, role).toBe(403);
      expect((await req('GET', '/reports/decision-metrics?month=2026-11', role)).status, role).toBe(403);
    }
    for (const role of ['owner', 'admin'] as const)
      expect((await req('GET', '/reports/decision-metrics?month=2026-11', role)).status, role).toBe(200);
  });
  it('مفاتيح النسخ الاحتياطي لسه مالك-بس جوّه الخدمة رغم إن الإعلان settings.manage', async () => {
    const r = await req('PATCH', '/settings/config/general.backup_every_days', 'admin', { value: 7, expected_value: 7, reason: 'test' });
    expect(r.status).toBe(403);
  });
});
