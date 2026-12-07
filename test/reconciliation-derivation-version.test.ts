// قرار الأب ٧ ديسمبر ٢٠٢٦: تغيير قاعدة الاشتقاق مش تغيير داتا — البصمة لوحدها مش هتشوفه.
// النسخة في settings لكل بيئة، وبتتكتب بعد ما إعادة الحساب تخلص عشان القطع في النص يعيد الشغل.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { DERIVATION_VERSION, recomputeIfStale } from '../src/modules/billing/reconciliation-issues-store';

const KEY = 'reconciliation.derivation_version';
const stored = async () => {
  const r = await env.DB.prepare('SELECT value_json FROM settings WHERE key=?1').bind(KEY).first<{ value_json: string }>();
  return r ? Number(r.value_json) : 0;
};

beforeEach(async () => { await env.DB.prepare('DELETE FROM settings WHERE key=?1').bind(KEY).run(); });

describe('نسخة قاعدة الاشتقاق', () => {
  it('نسخة أقدم من الكود بتجبر إعادة حساب، والنسخة بتتكتب بعدها مش قبلها', async () => {
    // بيئة جديدة (زي برودكشن أول نشر): مفيش نسخة مخزّنة ← إعادة حساب كاملة
    expect(await stored()).toBe(0);
    expect((await recomputeIfStale(env.DB)).recomputed).toBe(true);
    expect(await stored()).toBe(DERIVATION_VERSION);

    // نفس البصمة ونفس النسخة ← مفيش شغل
    expect((await recomputeIfStale(env.DB)).recomputed).toBe(false);

    // نسخة أقدم (ستيدج اتقدّم وبرودكشن لسه) ← إعادة حساب رغم إن البصمة مطابقة
    await env.DB.prepare('UPDATE settings SET value_json=?1 WHERE key=?2').bind(String(DERIVATION_VERSION - 1), KEY).run();
    expect((await recomputeIfStale(env.DB)).recomputed).toBe(true);
    expect(await stored()).toBe(DERIVATION_VERSION);
  });
});
