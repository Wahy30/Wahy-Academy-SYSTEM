// D-01: screens moved from window.confirm/prompt to the shared dialog keep the same decision:
// going back has no effect, confirming runs the same change once. Escape (cancel event) is "back".
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { FamilyContacts } from '../../modules/families/ui/FamilyContacts';
import type { Contact } from '../../modules/families/ui/client';

let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); });
const contact = (id: string, primary: boolean): Contact => ({ id, family_id: 'f1', phone_e164: '+12025550100', relation: 'mother', is_primary: primary, has_whatsapp: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', deleted_at: null } as Contact);

it('removing a contact asks in the shared dialog; back and Escape do nothing, confirm sends one change', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const native = vi.fn(); vi.stubGlobal('confirm', native);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const onChange = vi.fn();
  await act(async () => root.render(<FamilyContacts contacts={[contact('c1', true), contact('c2', false)]} phones writable busy={false} onChange={onChange}/>));
  const remove = () => [...host.querySelectorAll('button')].find(b => b.textContent === 'حذف الرقم')!;
  await act(async () => remove().click());
  let dialog = host.querySelector('dialog')!;
  expect(dialog.textContent).toContain('حذف رقم التواصل؟');
  await act(async () => [...dialog.querySelectorAll('button')].find(b => b.textContent === 'رجوع')!.click());
  expect(host.querySelector('dialog')).toBeNull();
  await act(async () => remove().click());
  dialog = host.querySelector('dialog')!;
  await act(async () => { dialog.dispatchEvent(new Event('cancel', { cancelable: true })); });
  expect(host.querySelector('dialog')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  await act(async () => remove().click());
  await act(async () => [...host.querySelector('dialog')!.querySelectorAll('button')].find(b => b.textContent === 'حذف الرقم')!.click());
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange.mock.calls[0][0]).toMatchObject({ method: 'DELETE' });
  expect(native).not.toHaveBeenCalled();
});
