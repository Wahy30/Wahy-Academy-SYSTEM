import { REASON_TEXT } from '../src/shared/reason-text';
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);
// ٨ ديسمبر ٢٠٢٦: الرسالة بقت عربية والنص التقني انتقل لـ`details.detail`.
const notFound = { status: 404, json: { error: { code: 'not_found', message: 'السجل المطلوب مش موجود في النظام، يا إما اتمسح يا إما الرابط قديم. ارجع للقائمة وافتحه من هناك، ولو لسه مش لاقيه كلّم المسؤول.', details: { detail: 'family not found' } } } };
const path = (id: string) => '/families/' + id;
const getStamp = async (id: string) => (await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(id).first<{updated_at:string}>())!.updated_at;

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Preserve the existing ROLE_GRANTS and scoped lookup, including the original 404 error envelope.
it.each(['u_sales', 'u_sales2'] as const)('real merge preserves family-read scope when the source is assigned to %s', async assignee => {
  const s = await createCard('+12025550181', { assignee_id: assignee });
  const t = await createCard('+12025550182', { assignee_id: assignee === 'u_sales' ? 'u_sales2' : 'u_sales' });
  const source = s.family.id, target = t.family.id, missing = ulid();
  // ٨ ديسمبر ٢٠٢٦: الرسالة بقت عربية، ورقم الأسرة المدمجة انتقل من `message` لـ`details.detail`.
  // ٨ ديسمبر ٢٠٢٦: السبب بقى كود (`family_merged`) ورقم الأسرة المدمجة بقى في `details.merged_into_family_id`.
  const hint = { status: 404, json: { error: { code: 'not_found', message: REASON_TEXT.family_merged, reason: 'family_merged', details: { merged_into_family_id: target } } } };
  // قرار أحمد 4 Dec 2026: الجسم بيحمل نص السبب العربي، والصلاحية الداخلية بتتسجل في السجل بس.
const forbidden = { status: 403, json: { error: { code: 'forbidden', message: REASON_TEXT.not_permitted, reason: 'not_permitted' } } };
  const own = assignee === 'u_sales';
  if (own) expect(await req('GET', path(source), 'sales')).toMatchObject({ status: 200, json: { family: { id: source } } });
  else expect(await req('GET', path(source), 'sales')).toEqual(notFound);
  expect((await req('POST', path(target)+'/merge', 'admin', { source_family_id: source, expected_updated_at: await getStamp(target), source_expected_updated_at: await getStamp(source) })).status).toBe(200);
  expect(await env.DB.prepare('SELECT deleted_at, merged_into_id, assignee_id FROM families WHERE id=?1').bind(source).first()).toEqual({ deleted_at: expect.any(String), merged_into_id: target, assignee_id: assignee });
  for (const role of ['owner', 'admin', 'coordinator', 'marketing'] as const) {
    expect(await req('GET', path(source), role)).toEqual(hint);
    expect(await req('GET', path(missing), role)).toEqual(notFound);
    expect(await req('GET', path(target), role)).toMatchObject({ status: 200, json: { family: { id: target } } });
  }
  const sales = await req('GET', path(source), 'sales');
  expect(sales).toEqual(own ? hint : notFound);
  expect(await req('GET', path(missing), 'sales')).toEqual(notFound);
  if (!own) expect(JSON.stringify(sales.json)).not.toContain(target);
  // A hint follows source scope, not permission to read the surviving card.
  const surviving = await req('GET', path(target), 'sales');
  if (own) expect(surviving).toEqual(notFound);
  else expect(surviving).toMatchObject({ status: 200, json: { family: { id: target } } });
  expect(await req('GET', path(source), 'teacher')).toEqual(forbidden);
  expect(await req('GET', path(target), 'teacher')).toEqual(forbidden);
  expect(await req('GET', path(missing), 'teacher')).toEqual(forbidden);
}, 120000);

// قرار ٧ ديسمبر ٢٠٢٦: دمج الأسر كان بيسيب أثر تقني بس (merge/merge_*) من غير سطر مفهوم، وعلى الكارت الهدف وحده.
it('الدمج بيسيب سطر مفهوم في شاتر الأسرة الهدف والمصدر', async () => {
  const s = await createCard('+12025550191', { assignee_id: 'u_sales' });
  const t = await createCard('+12025550192', { assignee_id: 'u_sales' });
  const source = s.family.id, target = t.family.id;
  const merged = await req('POST', path(target) + '/merge', 'admin', { source_family_id: source, expected_updated_at: await getStamp(target), source_expected_updated_at: await getStamp(source) });
  expect(merged.status).toBe(200);
  const targetChatter = JSON.stringify((await req('GET', '/chatter/family/' + target, 'admin')).json);
  expect(targetChatter).toContain('اتدمجت أسرة في الأسرة دي');
  expect(targetChatter).toContain('أطفال اتنقلوا');
  expect(targetChatter).toContain(source);
  expect(targetChatter).toContain('الكارت المصدر اتقفل بعد الدمج');
  // الكارت المصدر مقفول (404 بالتصميم)، فالسطر بيتحفظ في سجله ومش بيتقرا من شاشة — بيتأكد من الصف نفسه.
  const sourceRow = await env.DB.prepare("SELECT body, meta_json FROM entity_messages WHERE entity_type = 'family' AND entity_id = ?1 AND kind = 'system'").bind(source).first<{ body: string; meta_json: string }>();
  expect(sourceRow!.body).toContain('اتقفل');
  expect(sourceRow!.meta_json).toContain(target);
});
