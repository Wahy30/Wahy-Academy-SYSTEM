// ٩ ديسمبر ٢٠٢٦ (QA): «حد النتائج» الغلط كان بيرجّع رسالة عامة بعيدة عن الحقل («راجع الفلاتر وحد النتائج»)،
// فالموظف كان بيقراها كإن الصفحة رجّعت الصفوف القديمة بصمت. الرسالة بقت بتسمّي الحقل والمدى المسموح.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionFilters } from '../SubscriptionList';
import { defaultSubscriptions } from '../validation';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';
import { fakeBackend, me, subLabels } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async (url: string) => fakeBackend(url))); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const setLimit = async (value: string) => {
  const field = fieldByLabel<HTMLInputElement>(host, 'حد النتائج', 'input');
  if (!field) throw new Error('missing limit field');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value); field.dispatchEvent(new Event('input', { bubbles: true })); });
};
const submit = async () => { await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); };

describe('حد النتائج', () => {
  it.each(['0', '-5', '', '1.5', '201'])('القيمة %j مابتبعتش وبتقول السبب بالاسم', async value => {
    const apply = vi.fn();
    await act(async () => root.render(<SubscriptionFilters me={me()} query={defaultSubscriptions()} labels={subLabels} onApply={apply} />));
    await setLimit(value);
    await submit();
    expect(apply).not.toHaveBeenCalled();
    expect(host.textContent).toContain('حد النتائج لازم يكون رقم صحيح من 1 لـ200.');
  });

  it('قيمة سليمة بتتبعت عادي', async () => {
    const apply = vi.fn();
    await act(async () => root.render(<SubscriptionFilters me={me()} query={defaultSubscriptions()} labels={subLabels} onApply={apply} />));
    await setLimit('50');
    await submit();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]![0].limit).toBe(50);
  });
});
