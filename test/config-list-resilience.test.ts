// ٩ ديسمبر ٢٠٢٦ — عيب الستيدج: قسم «حدود الخصم وخصم الأخوات» كان بيقع بالكامل بـ internal.
// السبب الحقيقي: مفتاح bool (`finance.refunds_enabled`) بقى class 2 وبيترجع من غير min/max،
// وعميل الشاشة كان بيشترط min/max على **كل** بند فيرمي 500 للجروب كله.
// العقد الجديد: بند واحد بايظ أو نوع مختلف ميوقعش المجموعة — القيمة الافتراضية + اسم المفتاح في `invalid_keys`.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONFIG_REGISTRY } from '../src/config/registry';
import { ulid } from '../src/shared/ulid';
import { http, ok } from './support/finance-routes';

const ALL = JSON.stringify(CONFIG_REGISTRY.map((d) => d.key));
async function clear() {
  await env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(ALL).run();
}
const put = (key: string, raw: string) =>
  env.DB.prepare('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)')
    .bind(ulid(), key, raw, '2026-12-09T00:00:00.000Z').run();

type Item = { key: string; type: string; value: unknown; default: unknown; customized: boolean; min?: number; max?: number };
const list = async () => ok<{ settings: Item[]; invalid_keys?: string[] }>(http('GET', '/settings/config?group=finance', { role: 'admin' }));

beforeEach(clear);
afterEach(clear);

describe('قايمة الإعدادات بتستحمل صف بايظ', () => {
  it('مفتاح واحد بقيمة مش قابلة للتحليل ميكسرش المجموعة: الباقي سليم والبايظ على الافتراضي', async () => {
    await put('finance.sibling_discount_mode', '1');
    await put('finance.sibling_discount_bps', '{"oops"');
    const j = await list();
    const byKey = new Map(j.settings.map((s) => [s.key, s]));
    // المفاتيح السليمة راجعة بقيمها المخزّنة
    expect(byKey.get('finance.sibling_discount_mode')).toMatchObject({ value: 1, customized: true });
    // والبايظ واقف على الافتراضي، ومعلَّم إنه مخصَّص عشان يبان إن فيه صف في الداتابيز
    expect(byKey.get('finance.sibling_discount_bps')).toMatchObject({ value: 0, customized: true });
    expect(j.invalid_keys).toContain('finance.sibling_discount_bps');
  });

  it('قيمة من نوع غلط (نص مكان رقم) بتتعامل زي البايظة', async () => {
    await put('finance.invoice_discount_cap_bps', '"2000"');
    const j = await list();
    expect(j.settings.find((s) => s.key === 'finance.invoice_discount_cap_bps')).toMatchObject({ value: 2000 });
    expect(j.invalid_keys).toContain('finance.invoice_discount_cap_bps');
  });

  it('مفتاح bool بيرجع بنوعه ومن غير min/max — والجروب كله بيرجع 200', async () => {
    const j = await list();
    const bool = j.settings.find((s) => s.key === 'finance.refunds_enabled');
    expect(bool).toMatchObject({ type: 'bool', value: false });
    expect(bool?.min).toBeUndefined();
    expect(j.invalid_keys ?? []).toEqual([]);
  });
});
