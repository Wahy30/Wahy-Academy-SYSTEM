// ٨ ديسمبر ٢٠٢٦: كارت «ملخص الأسبوع من المساعد» كان بيوصل للموظف كنص خام: ماركداون بالنجوم، وأرقام عربية-هندية.
// الملخص بيتولّد من المساعد، فالشاشة بتنسّقه قبل ما تعرضه: مفيش «**» على الشاشة، والأرقام لاتينية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WeeklySummary } from '../../modules/assistant/ui/WeeklySummary';

const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('ملخص الأسبوع من المساعد', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const render = async (body: string) => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ summary: { id: 'd1', body, status: 'ready', created_at: '2026-11-28T06:00:00Z' } })));
    await act(async () => root.render(<WeeklySummary />));
    await act(async () => {});
  };

  it('markdown is rendered, not printed: no «**» and the bold line becomes a real <strong>', async () => {
    await render('تم إصدار 183 بطاقة جديدة.\n**اقتراح عملي:** راجع البطاقات اللي مفيش عليها رد.');
    const list = host.querySelector('[data-assistant-summary]');
    expect(list).not.toBeNull();
    expect(list!.querySelectorAll('li')).toHaveLength(2);
    expect(host.textContent).not.toContain('**');
    expect(list!.querySelector('li strong')?.textContent).toBe('اقتراح عملي:');
  });

  // ٨ ديسمبر ٢٠٢٦: الشكل الحقيقي اللي وصل من المساعد على staging: كل بند في سطر بيبدأ بـ«*» ومسافات.
  // الشاشة كانت بتشيل ** بس وتسيب النجمة، فالموظف بيقرا «*   تم إصدار 183 بطاقة جديدة.».
  it('a leading bullet star from the model is stripped, including on the bold line', async () => {
    await render('إليك الملخص الأسبوعي لأكاديمية وحي:\n*   تم إصدار 183 بطاقة جديدة.\n*   لا يوجد رسائل واردة جديدة.\n*   **اقتراح عملي:** راجع البطاقات اللي مفيش عليها رد.');
    const list = host.querySelector('[data-assistant-summary]')!;
    expect(list.querySelectorAll('li')).toHaveLength(4);
    expect(host.textContent).not.toContain('*');
    expect(list.querySelectorAll('li')[1]!.textContent).toBe('تم إصدار 183 بطاقة جديدة.');
    expect(list.querySelector('li strong')?.textContent).toBe('اقتراح عملي:');
  });

  it('Arabic-Indic digits become Latin digits like the rest of the system', async () => {
    await render('تم إصدار ١٨٣ بطاقة جديدة.\nلا يوجد رسائل واردة جديدة.');
    expect(host.textContent).toContain('183');
    expect(host.textContent).not.toMatch(/[٠-٩]/);
  });
});
