// ٩ ديسمبر ٢٠٢٦ (أحمد ٣:٠٧ ص): قراءة أسر المعاينة كانت بتقع على `{}` فالقايمة تفضل فاضية بلا رسالة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { PortalPreview } from '../../modules/billing/ui/FinanceSettings';
import { READ_OFFLINE_TEXT } from '../../shared/error-text';
const owner: Me = { user: { id: 'fictional-owner', name: 'تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['settings.manage', 'account.self'] };
describe('portal preview families read failure', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    vi.stubGlobal('location', { ...window.location, hostname: 'staging.fictional.invalid', assign: vi.fn() });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'internal', message: 'FICTIONAL_PRIVATE' } }), { status: 500, headers: { 'content-type': 'application/json' } })));
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('shows the read failure instead of an empty family list', async () => {
    await act(async () => root.render(<PortalPreview me={owner} />));
    expect(host.textContent).toContain('معاينة بوابة ولي الأمر');
    expect(host.textContent).toContain(READ_OFFLINE_TEXT);
  });
});
