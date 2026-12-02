import { afterEach, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { PortalPreview } from '../../modules/billing/ui/FinanceSettings';
import { me } from '../../modules/subscriptions/ui/__tests__/fixtures';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.unstubAllGlobals());
const render = async (host: string, role: string) => {
  vi.stubGlobal('location', { hostname: host, assign: vi.fn() });
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
  await act(async () => root.render(<PortalPreview me={me(role as never)} />));
  return { el, root };
};
it('shows only to the owner on a staging.* host', async () => {
  for (const [host, role, shown] of [['staging.wahyacademy.online', 'owner', true], ['app.wahyacademy.online', 'owner', false], ['staging.wahyacademy.online', 'admin', false]] as const) {
    const { el, root } = await render(host, role);
    expect(el.textContent?.includes('معاينة بوابة ولي الأمر')).toBe(shown);
    await act(async () => root.unmount()); el.remove();
  }
});
