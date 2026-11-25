import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../../../web/App';
import { api, type Me } from '../../../../web/api';

vi.mock('../../../../web/api', async importOriginal => ({ ...await importOriginal<typeof import('../../../../web/api')>(), api: vi.fn() }));
// Isolate the account refresh trigger; the real import navigation/render guards remain under test.
vi.mock('../../../core/ui/Account', () => ({ Account: ({ onChanged }: { onChanged: () => void }) => <button onClick={onChanged}>Refresh test session</button> }));
const me = (role: Me['user']['role'], permissions: string[]): Me => ({ user: { id: 'fictional-user', name: 'Example User', username: 'example', role, totp_enabled: true, mfa_required: true }, permissions });
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  try { await act(async () => root.unmount()); }
  finally { host.remove(); localStorage.clear(); sessionStorage.clear(); vi.resetAllMocks(); vi.unstubAllGlobals(); }
});
const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label);
async function mount(session: Me) {
  await act(async () => root.render(null));
  vi.mocked(api).mockResolvedValue(session);
  await act(async () => root.render(<App />));
}
async function click(label: string) {
  const el = button(label); expect(el).toBeDefined();
  await act(async () => el!.click());
}

test('G01: import navigation requires role AND permission, and open page is hidden on revocation', async () => {
  await mount(me('admin', [])); expect(button('الاستيراد')).toBeUndefined();
  await mount(me('marketing', ['imports.manage'])); expect(button('الاستيراد')).toBeUndefined();
  await mount(me('owner', ['imports.manage'])); await click('الاستيراد');
  expect(host.textContent).toContain('استيراد البيانات');
  await click('حسابي');
  let resolve!: (value: Me) => void;
  vi.mocked(api).mockImplementationOnce(() => new Promise<Me>(r => { resolve = r; }) as ReturnType<typeof api>);
  await click('Refresh test session'); await click('الاستيراد');
  expect(host.textContent).toContain('استيراد البيانات');
  await act(async () => resolve(me('owner', [])));
  expect(button('الاستيراد')).toBeUndefined(); expect(host.textContent).not.toContain('استيراد البيانات');
});
