// ٩ ديسمبر ٢٠٢٦ (قرار المالك): فلتر الأسرة والطفل بقى بحث بالاسم على الكومبوننت الموحّد بدل خانة معرّف
// داخلية. التست بيقيس حاجتين: الخانة بقت بحث بيسأل السيرفر بالاسم، والحساب اللي مالهوش `families.read`
// بيفضل على خانة المعرّف زي الأول (مفيش طلب أسماء أصلاً).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionFilters } from '../SubscriptionList';
import { defaultSubscriptions } from '../validation';
import { me, response, subLabels, urlPath, without } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const fields = () => [...host.querySelectorAll('label')].map(l => (l.textContent ?? '').trim());
const combobox = () => host.querySelector<HTMLInputElement>('[data-search-select-input]');

describe('فلتر الأسرة بالاسم', () => {
  it('بقى خانة بحث مش خانة معرّف، وبيضرب /api/families بالاسم', async () => {
    const spy = vi.fn(async (url: string) => urlPath(url).startsWith('/api/families') ? response({ families: [], next_cursor: null }) : response({}));
    vi.stubGlobal('fetch', spy);
    await act(async () => root.render(<SubscriptionFilters me={me()} query={defaultSubscriptions()} labels={subLabels} onApply={vi.fn()} />));
    expect(fields()).toContain('الأسرة');
    expect(fields()).not.toContain('معرف الأسرة');
    const box = combobox()!;
    expect(box).not.toBeNull();
    await act(async () => { box.focus(); });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'QA');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 400));
    });
    const calls = spy.mock.calls as unknown as [string][];
    const asked = calls.map(([u]) => String(u)).filter(u => urlPath(u).startsWith('/api/families'));
    expect(asked.some(u => u.includes('name=QA'))).toBe(true);
  });

  it('حساب بلا families.read: بيفضل على خانة المعرّف ومفيش طلب أسماء', async () => {
    const spy = vi.fn(async () => response({}));
    vi.stubGlobal('fetch', spy);
    await act(async () => root.render(<SubscriptionFilters me={without(me(), 'families.read')} query={defaultSubscriptions()} labels={subLabels} onApply={vi.fn()} />));
    expect(fields()).toContain('معرف الأسرة');
    expect(combobox()).toBeNull();
    const calls = spy.mock.calls as unknown as [string][];
    expect(calls.some(([u]) => urlPath(String(u)).startsWith('/api/families'))).toBe(false);
  });
});
