// ٩ ديسمبر ٢٠٢٦ (أحمد ٦:٠٢ ص): مجموعة فيها مفتاح تالف + مفتاح bool + مفاتيح سليمة —
// الشاشة لازم تقوم، التحذير يسمّي التالف، والـbool يظهر بدل ما يتخطى بهدوء.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { canEditFinanceSettings } from '../../modules/core/ui/config-settings-client';
import { ConfigGroup } from '../../modules/core/ui/ConfigGroup';
const owner: Me = { user: { id: 'fictional-owner', name: 'تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['settings.manage'] };
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json' } });
const settings = [
  { key: 'finance.overdue_grace_days', group: 'finance', type: 'int', min: 0, max: 30, default: 7, value: 7, customized: true },
  { key: 'finance.refunds_enabled', group: 'finance', type: 'bool', default: false, value: true, customized: true },
  { key: 'finance.max_allocations', group: 'finance', type: 'int', min: 1, max: 50, default: 5, value: 5, customized: false },
];
describe('config group with non-numeric and broken settings', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    vi.stubGlobal('fetch', vi.fn(async (u: string) => String(u).includes('/api/settings/config') ? json({ settings, invalid_keys: ['finance.max_allocations'] }) : json({ error: { code: 'not_found' } }, 404)));
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('renders the group, names the broken key, and shows the bool setting', async () => {
    expect(canEditFinanceSettings(owner)).toBe(true);
    await act(async () => root.render(<ConfigGroup me={owner} group="finance" />));
    const text = host.textContent ?? '';
    // البنود الرقمية زي ما هي
    expect(text).toContain('مهلة التأخير قبل اعتبار الفاتورة متأخرة');
    expect(text).toContain('أقصى عدد فواتير في تخصيص دفعة واحدة');
    // المفتاح غير الرقمي بيظهر بقيمته بدل ما يتخطى
    expect(text).toContain('المرتجعات (ردّ فلوس لأسرة)');
    expect(text).toContain('مفعّل');
    // التحذير بيسمّي المفتاح التالف بالاسم العربي، مش بالكود
    expect(text).toContain('فيه إعدادات محفوظة بشكل مش مفهوم');
    expect(text).toContain('راجع القيمة قبل ما تعتمد عليها');
    expect(text).not.toContain('finance.');
  });
});
