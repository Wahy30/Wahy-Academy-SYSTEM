// ٨ ديسمبر ٢٠٢٦ — families/service: ١٥ موضع كانوا بيرموا خطأ من غير سبب (الحد، الصلاحيات،
// السجل المش موجود، حلقة الترشيح، واعتماد مكافأة أنشأتها بنفسك).
import { expect, it } from 'vitest';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const hit = async (method: string, path: string, body?: unknown, role: string | null = 'owner') => {
  const res = await call(frt, method, '/api' + path, { role: role as any, body });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;

// ٩ ديسمبر ٢٠٢٦: قايمة معرّفات أطول من المسموح ليها كودها (ids_list_too_long)، مش كود «الحد» الرقمي.
it('أكتر من ١٠٠ عائلة في طلب واحد ← ids_list_too_long', async () => {
  const ids = Array.from({ length: 101 }, (_, i) => 'f_' + i).join(',');
  const r = await hit('GET', '/families/names?ids=' + ids);
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('ids_list_too_long');
});

// ٩ ديسمبر ٢٠٢٦: المعرّف غير الصالح ليه كوده، مش كود «القايمة أطول من المسموح».
it('معرّف فيه حروف مش مسموحة ← ids_list_invalid_id', async () => {
  const r = await hit('GET', '/families/names?ids=' + encodeURIComponent('f_1,!bad'));
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('ids_list_invalid_id');
});

it('بحث أرقام من غير صلاحية الأرقام ← not_permitted', async () => {
  const r = await hit('GET', '/families/lookup?q=0100000000', undefined, 'teacher');
  expect([401, 403]).toContain(r.status);
  expect(reason(r)).toBe('not_permitted');
});
