// تتبع الحقول في الشاتر (7 ديسمبر 2026): تغييرات الحقول المهمة من audit_log بتظهر صفوف system بـ meta {from,to}. بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';
import { diffTracked, TRACKED } from '../src/modules/chatter/tracking';

beforeEach(async () => { await resetFamilies(); });

type Row = { kind: string; body: string; meta: { field: string; label: string; from: string | null; to: string | null }[] | null; author_name: string | null };
const timeline = async (id: string, role: 'owner' | 'admin' = 'owner') => {
  const r = await req('GET', `/chatter/family/${id}`, role);
  expect(r.status).toBe(200);
  return r.json as { rows: Row[]; next: string | null };
};

it('تعديل حقول متتبعة بيظهر في الشاتر بالقيمة القديمة والجديدة، والحقول الحساسة من غير قيمة', async () => {
  const c = await createCard('+12025550161');
  const r = await req('PATCH', `/families/${c.family.id}`, 'admin', { priority: 'hot', next_step: 'مكالمة بعد التجربة', email: 'new.parent@example.com', expected_updated_at: c.family.updated_at });
  expect(r.status).toBe(200);
  const { rows } = await timeline(c.family.id);
  const edit = rows.find((x) => x.kind === 'system' && x.body === 'تعديل');
  expect(edit).toBeTruthy();
  const byField = Object.fromEntries(edit!.meta!.map((m) => [m.field, m]));
  expect(byField.priority).toMatchObject({ label: 'الأولوية', to: 'ساخن' });
  expect(byField.next_step).toMatchObject({ to: 'مكالمة بعد التجربة' });
  // الإيميل: «اتغيّر» بس، القيمة نفسها مبتطلعش في الشاتر.
  expect(byField.email!.to).toBe('اتغيّر');
  expect(JSON.stringify(rows)).not.toContain('new.parent@example.com');
  // الإنشاء نفسه بند في السجل.
  expect(rows.some((x) => x.kind === 'system' && x.body === 'تم الإنشاء')).toBe(true);
});

it('حقل مش متتبع (كاش أو تقني) مبيطلعش صف', () => {
  const d = diffTracked('family', { id: 'a1', entity: 'families', entity_id: 'f', action: 'update', before_json: '{"stage_cached_at":"x","portal_auth_version":1}', after_json: '{"stage_cached_at":"y","portal_auth_version":2}', actor: 'system', at: '2026-12-07T00:00:00.000Z', author_name: null });
  expect(d!.changes).toEqual([]);
});

it('المبلغ المتفق عليه متعلّم مالي — بيتشال لأي دور من غير billing.read كامل', () => {
  const sub = TRACKED.subscription!.find((s) => s.entity === 'subscriptions')!;
  expect(sub.fields.agreed_amount!.money).toBe(true);
  expect(sub.fields.currency!.money).toBe(true);
});

it('الشاتر لسه بيحترم نطاق الكارت: كارت مش موجود ← 404 من غير تسريب audit', async () => {
  const r = await req('GET', '/chatter/family/does_not_exist', 'owner');
  expect(r.status).toBe(404);
});

it('الـ pagination بيكمّل في سجل التغييرات من غير تكرار', async () => {
  const c = await createCard('+12025550162');
  let exp = c.family.updated_at;
  for (const p of ['hot', 'warm', 'cold', 'hot']) {
    const r = await req('PATCH', `/families/${c.family.id}`, 'admin', { priority: p, expected_updated_at: exp });
    expect(r.status).toBe(200);
    exp = r.json.family.updated_at;
  }
  const seen: string[] = [];
  let next: string | null = null;
  for (let i = 0; i < 10; i++) {
    const r = await req('GET', `/chatter/family/${c.family.id}?limit=2${next ? '&before=' + encodeURIComponent(next) : ''}`, 'owner');
    const body = r.json as { rows: { id: string }[]; next: string | null };
    seen.push(...body.rows.map((x) => x.id));
    next = body.next;
    if (!next) break;
  }
  expect(new Set(seen).size).toBe(seen.length);
  const count = (await env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE entity='families' AND entity_id=? AND action='update'").bind(c.family.id).first<{ n: number }>())!.n;
  expect(count).toBe(4);
  expect(seen.length).toBeGreaterThanOrEqual(5); // 4 تعديلات + الإنشاء (+ الرقم/المرحلة لو اتسجلوا)
});
