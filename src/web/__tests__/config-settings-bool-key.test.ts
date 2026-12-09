// ٩ ديسمبر ٢٠٢٦ — نفس عيب الستيدج من ناحية الشاشة: عميل الإعدادات كان بيرمي 500
// لما يشوف بند مش int (زي `finance.refunds_enabled` bool)، فيضيع القسم كله ويقول «internal».
// العقد: بنود int تترجع للشاشة، وأي نوع تاني يتخطى بهدوء، والرد ميقعش.
import { describe, expect, it, vi } from 'vitest';
import type { Me, Role } from '../api';
import { loadFinanceSettings } from '../../modules/core/ui/config-settings-client';

const me = (role: Role): Me => ({
  user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true },
  permissions: ['settings.manage', 'account.self'],
});
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const int = (key: string, value: number, min = 0, max = 10000) => ({ key, group: 'finance', type: 'int', min, max, default: 0, value, customized: false });

describe('عميل إعدادات المالية', () => {
  it('بند bool وسط بنود int ميكسرش القسم — بنود int بس اللي توصل للشاشة', async () => {
    const fetch = vi.fn(async () => json({
      settings: [
        int('finance.sibling_discount_mode', 1, 0, 2),
        { key: 'finance.refunds_enabled', group: 'finance', type: 'bool', default: false, value: false, customized: false },
        int('finance.sibling_discount_bps', 500),
      ],
      invalid_keys: [],
    }));
    vi.stubGlobal('fetch', fetch);
    const items = await loadFinanceSettings(me('admin'), new AbortController().signal);
    expect(items.map((i) => i.key)).toEqual(['finance.sibling_discount_mode', 'finance.sibling_discount_bps']);
    expect(items[1]).toMatchObject({ value: 500, min: 0, max: 10000 });
  });

  it('رد فيه مفتاح اتجاهل بيرجع بنود سليمة برضه (التحذير مش خطأ)', async () => {
    const fetch = vi.fn(async () => json({
      settings: [int('finance.sibling_discount_bps', 0)],
      invalid_keys: ['finance.sibling_discount_mode'],
    }));
    vi.stubGlobal('fetch', fetch);
    await expect(loadFinanceSettings(me('admin'), new AbortController().signal)).resolves.toHaveLength(1);
  });

  it('رد مش بالشكل خالص لسه بيرمي — الحماية مش اتشالت', async () => {
    const fetch = vi.fn(async () => json({ settings: [{ key: 'finance.x', type: 'int', value: 'نص' }] }));
    vi.stubGlobal('fetch', fetch);
    await expect(loadFinanceSettings(me('admin'), new AbortController().signal)).rejects.toMatchObject({ status: 500 });
  });
});
