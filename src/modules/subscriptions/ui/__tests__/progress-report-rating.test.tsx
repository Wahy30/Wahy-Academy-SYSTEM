// ٩ ديسمبر ٢٠٢٦ (QA): تقرير التقدم الجديد كان بيبدأ والتقييم مختار ٤ من نفسه، فالرقم بيدخل التقرير
// من غير ما حد يختاره. المطلوب: فاضي لحد الاختيار، والحفظ مقفول بسببه مكتوب.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgressReportPage } from '../ProgressReportPage';
import { me } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ratingSelect = () => Array.from(host.querySelectorAll('label')).find(l => (l.textContent ?? '').includes('التقييم'))?.control as HTMLSelectElement | null;
const saveButton = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === 'حفظ المسودة');
const renderNew = async (fetchSpy: ReturnType<typeof vi.fn>) => {
  vi.stubGlobal('fetch', fetchSpy);
  await act(async () => root.render(<ProgressReportPage me={me('owner')} sub="sub_1" month="2026-11" onBack={() => {}} />));
  await act(async () => {});
};

describe('تقييم تقرير التقدم الجديد', () => {
  it('بيبدأ فاضي — مفيش رقم مختار من نفسه', async () => {
    const spy = vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
    await renderNew(spy);
    expect(ratingSelect()!.value).toBe('');
    expect(ratingSelect()!.textContent).toContain('اختار التقييم');
  });

  it('الحفظ مقفول بسببه قبل اختيار التقييم، ومفيش حفظ بيروح', async () => {
    const spy = vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
    await renderNew(spy);
    expect(saveButton()!.disabled).toBe(true);
    expect(host.textContent).toContain('اختار التقييم الأول (1 لـ5) قبل الحفظ.');
    await act(async () => { saveButton()!.click(); });
    // ٩ ديسمبر ٢٠٢٦: الصفحة بقت بتقرا سياق الاشتراك (GET) عشان تجيب الأسماء، فالشرط هنا إن **مفيش حفظ**
    // بيروح. الحارس أقوى من الأول: مفيش أي طلب كتابة خالص، والطلب اللي خرج فعلاً قراءة سياق الاشتراك.
    const calls = spy.mock.calls as unknown as [string, RequestInit][];
    const writes = calls.filter(([, init]) => (init?.method ?? 'GET') !== 'GET');
    expect(writes.length).toBe(0);
    expect(calls.some(([url]) => String(url).includes('/progress-report'))).toBe(true);
  });

  it('بعد الاختيار الحفظ بيفتح والتقييم المختار هو اللي بيتبعت', async () => {
    const spy = vi.fn(async () => new Response(JSON.stringify({ report: { id: 'rep_new' } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    await renderNew(spy);
    await act(async () => {
      const select = ratingSelect()!;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, '5');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(ratingSelect()!.value).toBe('5');
    expect(saveButton()!.disabled).toBe(false);
    await act(async () => { saveButton()!.click(); });
    await act(async () => {});
    const calls = spy.mock.calls as unknown as [string, RequestInit][];
    const post = calls.find(([, init]) => init?.method === 'POST');
    expect(post).toBeDefined();
    expect(String(post![1].body)).toContain('"rating":5');
  });
});
