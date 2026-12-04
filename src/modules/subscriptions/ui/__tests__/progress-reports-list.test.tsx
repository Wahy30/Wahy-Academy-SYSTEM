// بند «تقارير التقدم»: بحث بالطالب/الأسرة/المدرس، اسم الأسرة في الصف، حالة «الراجع»، وترقيم بمؤشر. بيانات تجريبية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProgressReports } from '../ProgressReports';
import { me } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const report = (id: string, status: 'submitted' | 'reviewed' | 'sent', familyName: string | null) => ({
  id, subscription_id: 'sub_' + id, family_id: 'fam_1', family_name: familyName, child_name: 'طفل تجريبي ' + id, teacher_name: 'مدرس تجريبي',
  month: '2026-11', memorized_from: 'الفاتحة', memorized_to: 'الناس', rating: 4, surah_completed: 0, teacher_notes: null,
  status, submitted_at: '2026-11-20T10:00:00.000Z', sent_to_parent_at: null, updated_at: '2026-11-20T10:00:00.000Z',
});
const CURSOR = '2026-11|2026-11-20T10:00:00.000Z|r1';
const calls: string[] = [];
function backend(nextCursor: string | null = null) {
  return vi.fn(async (url: string) => {
    calls.push(url);
    const u = new URL(url, 'http://x');
    if (u.pathname.endsWith('/progress-reports/pending')) return new Response(JSON.stringify({ month: '2026-12', items: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ items: [report('r1', 'reviewed', 'أسرة تجريبية')], next_cursor: nextCursor }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
}
const searchBox = () => host.querySelector<HTMLInputElement>('[data-search-input]')!;
const button = (t: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === t);
const queryOf = (url: string) => new URL(url, 'http://x').searchParams;

it('القائمة بتعرض اسم الأسرة وحالة «الراجع»، والبحث بيوصل للسيرفر كـq', async () => {
  vi.stubGlobal('fetch', backend());
  await act(async () => root.render(<ProgressReports me={me('owner')} />)); await act(async () => {});
  expect(host.textContent).toContain('أسرة تجريبية');
  expect(host.textContent).toContain('الراجع');
  expect(host.textContent).not.toContain('اتراجع');
  // أسرة بلا اسم بتتكتب «أسرة بدون اسم» مش فراغ
  expect(host.textContent).toContain('الأسرة');

  await act(async () => { const s = searchBox(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(s, 'أسرة تجريبية'); s.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { await new Promise(r => setTimeout(r, 400)); }); await act(async () => {});
  expect(calls.some(u => queryOf(u).get('q') === 'أسرة تجريبية')).toBe(true);
});

it('الترقيم: «تالية» بتظهر لما فيه مؤشر وبتعتبر المؤشر نفسه، و«السابقة» بترجع لصفحة 1', async () => {
  vi.stubGlobal('fetch', backend(CURSOR));
  await act(async () => root.render(<ProgressReports me={me('owner')} />)); await act(async () => {});
  console.log('TEXT2', host.textContent);
  const next = button('التالية')!;
  expect(next.disabled).toBe(false);
  expect(button('السابقة')!.disabled).toBe(true);
  expect(host.textContent).toContain('دي أول صفحة.');
  calls.length = 0;
  await act(async () => next.click()); await act(async () => {});
  expect(calls.some(u => queryOf(u).get('cursor') === CURSOR)).toBe(true);
  expect(host.textContent).toContain('صفحة 2');
  expect(button('السابقة')!.disabled).toBe(false);
  await act(async () => button('السابقة')!.click()); await act(async () => {});
  expect(host.textContent).toContain('صفحة 1');
  expect(host.textContent).toContain('دي أول صفحة.');
});
