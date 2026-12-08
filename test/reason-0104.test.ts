// ٨ ديسمبر ٢٠٢٦ — قرارات الأب من 0102: الكارت المدموج ياخد سبب يوجّه للكارت الجديد، وتاريخ الموافقة
// في الأسر ماضي بس والقاعدة على السيرفر. قبل التعديل الحالتين كانوا بيرموا نص من غير سبب، والكارت
// المدموج كان بيتعرف عليه بالبادئة في نص إنجليزي (`family merged into <id>`).
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n')).run();
});
const err = (r: { json: any }) => r.json.error as { code: string; message: string; reason?: string; details?: Record<string, string> };

it('تاريخ موافقة في المستقبل ← consent_date_in_future', async () => {
  const c = await createCard('+12125550301');
  const r = await req('POST', `/families/${c.family.id}/consents`, 'admin', {
    scope: 'ads', method: 'whatsapp', consent_given_at: new Date(Date.now() + 86_400_000).toISOString(), evidence_ref: 'رسالة واتساب من الأب',
  });
  expect(r.status).toBe(400);
  expect(err(r).reason).toBe('consent_date_in_future');
});

it('كارت مدموج ← family_merged + رقم الكارت الجديد في التفاصيل', async () => {
  const s = await createCard('+12125550302'), t = await createCard('+12125550303');
  const stamp = async (id: string) => (await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(id).first<{ updated_at: string }>())!.updated_at;
  const merged = await req('POST', `/families/${t.family.id}/merge`, 'admin', { source_family_id: s.family.id, expected_updated_at: await stamp(t.family.id), source_expected_updated_at: await stamp(s.family.id) });
  expect(merged.status).toBe(200);
  const g = await req('GET', `/families/${s.family.id}`, 'admin');
  expect(g.status).toBe(404);
  expect(err(g).reason).toBe('family_merged');
  expect(err(g).details?.merged_into_family_id).toBe(t.family.id);
  expect(JSON.stringify(g.json)).not.toContain('family merged into');
});
