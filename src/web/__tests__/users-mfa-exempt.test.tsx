import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Users } from '../../modules/core/ui/Users';

/**
 * WAHY-QA-016: حساب معفى من التحقق بخطوتين على الستيدج كان بيتعرض «مطلوب أول دخول» — عرض بيوعد بحاجة
 * مش مفروضة. القرار (٨ ديسمبر ٢٠٢٦): الاستثناء يفضل، والشاشة تقول الحقيقة.
 */
const user = (over: Record<string, unknown>) => ({ id: 'u_x', name: 'حساب تجريبي', username: 'u_x', email: null, role: 'owner', active: true, totp_enabled: false, mfa_required: true, last_login_at: null, updated_at: '2026-01-01T00:00:00.000Z', ...over });

it('المعفى على الستيدج بيقول «معفى على الستيدج» مش «مطلوب أول دخول»', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  const users = [user({ id: 'u_exempt', name: 'معفى', username: 'muse_owner', mfa_exempt: true }), user({ id: 'u_req', name: 'مطلوب', username: 'dev.ahmed.2000', mfa_exempt: false })];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    if (input === '/api/users') return new Response(JSON.stringify({ users }), { status: 200 });
    throw new Error('Unexpected fictional request');
  }));
  try {
    await act(async () => root.render(<Users meId="u_owner_fake" />));
    const text = host.textContent ?? '';
    expect(text).toContain('معفى على الستيدج');
    expect(text).toContain('مطلوب أول دخول');
    // ومعفى واحد بس: التاني (اللي مش في القائمة) لازم يفضل «مطلوب».
    expect(text.split('معفى على الستيدج').length - 1).toBe(1);
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
