// ٩ ديسمبر ٢٠٢٦ (قرار المالك): فلاتر شاشة الحصص بقت بالاسم/الرقم بدل المعرّف الداخلي.
// المدرس بيتفلتر بالاسم من السيرفر، والاشتراك برقمه SUB/YYYY/NNNNN والتحويل للمعرّف بيحصل قبل الطلب.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LessonFilters } from '../LessonList';
import { defaultLessons } from '../validation';
import { lessonLabels, me, response, urlPath } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const fields = () => [...host.querySelectorAll('label')].map(l => (l.textContent ?? '').trim());
const boxes = () => [...host.querySelectorAll<HTMLInputElement>('[data-search-select-input]')];
const typeInto = async (box: HTMLInputElement, value: string) => {
  await act(async () => { box.focus(); });
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 400));
  });
};

describe('فلاتر شاشة الحصص', () => {
  it('بقيت خانات بحث، والمدرس بيتسأل بالاسم', async () => {
    const spy = vi.fn(async (url: string) => urlPath(url).startsWith('/api/teachers') ? response({ teachers: [] }) : response({ lessons: [] }));
    vi.stubGlobal('fetch', spy);
    await act(async () => root.render(<LessonFilters me={me()} query={defaultLessons()} labels={lessonLabels} own={false} onApply={vi.fn()} />));
    expect(fields()).toContain('المدرس');
    expect(fields()).toContain('الاشتراك');
    expect(fields()).not.toContain('معرف المدرس');
    expect(fields()).not.toContain('معرف الاشتراك');
    await typeInto(boxes()[0]!, 'QA');
    const calls = spy.mock.calls as unknown as [string][];
    expect(calls.some(([u]) => String(u).includes('name=QA'))).toBe(true);
  });

  it('رقم الاشتراك بيتبحث بيه من السيرفر قبل طلب الحصص', async () => {
    const spy = vi.fn(async (url: string) => urlPath(url).startsWith('/api/subscriptions') ? response({ subscriptions: [] }) : response({ lessons: [] }));
    vi.stubGlobal('fetch', spy);
    await act(async () => root.render(<LessonFilters me={me()} query={defaultLessons()} labels={lessonLabels} own={false} onApply={vi.fn()} />));
    await typeInto(boxes()[1]!, 'SUB/2026/00001');
    const calls = spy.mock.calls as unknown as [string][];
    expect(calls.some(([u]) => String(u).includes('reference=SUB%2F2026%2F00001'))).toBe(true);
  });
});
