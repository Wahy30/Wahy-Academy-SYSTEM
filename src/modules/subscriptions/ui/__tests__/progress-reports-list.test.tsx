// بند «تقارير التقدم»: بحث بالطالب/الأسرة/المدرس، اسم الأسرة في الصف، حالة «اتراجع»، وترقيم بمؤشر. بيانات تجريبية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProgressReports } from '../ProgressReports';
import { me } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

// العقد الجديد (06/12/2026): حالتين منفصلتين بدل status واحدة — محتوى (مسودة/معتمد) وإرسال (متبعتش/اتبعت/فشل).
const report = (id: string, content: 'draft' | 'approved', send: 'not_sent' | 'sent' | 'failed', familyName: string | null) => ({
  id, subscription_id: 'sub_' + id, family_id: 'fam_1', family_name: familyName, child_name: 'طفل تجريبي ' + id, teacher_name: 'مدرس تجريبي',
  month: '2026-11', memorized_from: 'الفاتحة', memorized_to: 'الناس', rating: 4, surah_completed: 0, teacher_notes: null,
  support_points: null, next_month_plan: null, content_state: content, send_state: send, version: 1,
  submitted_at: '2026-11-20T10:00:00.000Z', sent_to_parent_at: null, updated_at: '2026-11-20T10:00:00.000Z',
});
const CURSOR = '2026-11|2026-11-20T10:00:00.000Z|r1';
const calls: string[] = [];
function backend(nextCursor: string | null = null) {
  return vi.fn(async (url: string) => {
    calls.push(url);
    const u = new URL(url, 'http://x');
    if (u.pathname.endsWith('/progress-reports/pending')) return new Response(JSON.stringify({ month: '2026-12', items: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ items: [report('r1', 'approved', 'not_sent', 'أسرة تجريبية')], next_cursor: nextCursor }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
}
const searchBox = () => host.querySelector<HTMLInputElement>('[data-search-input]')!;
const button = (t: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === t);
const queryOf = (url: string) => new URL(url, 'http://x').searchParams;

it('القائمة بتعرض اسم الأسرة والحالتين (معتمد + متبعتش)، والبحث بيوصل للسيرفر كـq', async () => {
  vi.stubGlobal('fetch', backend());
  await act(async () => root.render(<ProgressReports me={me('owner')} onOpen={() => {}} />)); await act(async () => {});
  expect(host.textContent).toContain('أسرة تجريبية');
  expect(host.textContent).toContain('معتمد');
  expect(host.textContent).toContain('متبعتش');
  // قرار أحمد 7 ديسمبر 2026: «معتمد» أخضر في السيستم كله — كان تيل هنا وأخضر في المرتبات.
  const approved = [...host.querySelectorAll<HTMLElement>('.screen-badge')].find(b => b.textContent === 'معتمد');
  expect(approved?.dataset.tone).toBe('success');
  // أسرة بلا اسم بتتكتب «أسرة بدون اسم» مش فراغ
  expect(host.textContent).toContain('الأسرة');

  await act(async () => { const s = searchBox(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(s, 'أسرة تجريبية'); s.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { await new Promise(r => setTimeout(r, 400)); }); await act(async () => {});
  expect(calls.some(u => queryOf(u).get('q') === 'أسرة تجريبية')).toBe(true);
});

it('الترقيم: «تالية» بتظهر لما فيه مؤشر وبتعتبر المؤشر نفسه، و«السابقة» بترجع لصفحة 1', async () => {
  vi.stubGlobal('fetch', backend(CURSOR));
  await act(async () => root.render(<ProgressReports me={me('owner')} onOpen={() => {}} />)); await act(async () => {});
  const pagerButton=(dir:'previous'|'next')=>host.querySelector<HTMLButtonElement>('.control-panel-'+dir)!;
  const next = pagerButton('next')!;
  expect(next.disabled).toBe(false);
  expect(pagerButton('previous').disabled).toBe(true);
  expect(host.textContent).not.toContain('دي أول صفحة.');
  calls.length = 0;
  await act(async () => next.click()); await act(async () => {});
  expect(calls.some(u => queryOf(u).get('cursor') === CURSOR)).toBe(true);
  expect(host.textContent).toContain('صفحة 2');
  expect(pagerButton('previous').disabled).toBe(false);
  await act(async () => pagerButton('previous').click()); await act(async () => {});
  expect(host.textContent).toContain('صفحة 1');
  expect(host.textContent).not.toContain('دي أول صفحة.');
});

it('«اكتب التقرير» بيفتح التقرير الجديد بالاشتراك والشهر بتاع القايمة (من غير الشهر الحفظ كان بيترفض)', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url, 'http://x');
    if (u.pathname.endsWith('/progress-reports/pending')) return new Response(JSON.stringify({ month: '2026-12', items: [{ subscription_id: 'sub_9', child_name: 'طفل تجريبي', teacher_name: 'مدرس تجريبي' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const onOpen = vi.fn();
  await act(async () => root.render(<ProgressReports me={me('teacher')} onOpen={onOpen} />)); await act(async () => {});
  await act(async () => button('اكتب التقرير')!.click());
  expect(onOpen).toHaveBeenCalledWith('new:sub_9', '2026-12');
});

// ٩ ديسمبر ٢٠٢٦: طفل باشتراكين في نفس الشهر كان بيطلع صفين متطابقين في «محتاجين تقرير» —
// نفس الطفل ونفس المدرس ومفيش حاجة تفرّقهم. الصف مفتاحه الاشتراك، والباقة وتاريخ البداية هما اللي بيفرّقوه.
it('اشتراكين لنفس الطفل في «محتاجين تقرير»: الباقة وتاريخ البداية بيفرّقوا الصفين', async () => {
  const item = (sub: string, minutes: number, since: string) => ({ subscription_id: sub, child_id: 'c1', child_name: 'طفل مكرر', teacher_id: 't1', teacher_name: 'مدرس واحد', package_key: `m${minutes}_w2`, lesson_minutes: minutes, lessons_per_week: 2, start_date: since });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url, 'http://x');
    if (u.pathname.endsWith('/progress-reports/pending')) return new Response(JSON.stringify({ month: '2026-12', items: [item('s1', 30, '2026-11-01'), item('s2', 45, '2026-10-20')] }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  await act(async () => root.render(<ProgressReports me={me('owner')} onOpen={() => {}} />)); await act(async () => {});
  const text = host.textContent ?? '';
  expect(text).toContain('حصة/أسبوع');           // الباقة بالعربي مش بكودها
  expect(text).toContain('2026-11-01');           // تاريخ بداية الاشتراك الأول
  expect(text).toContain('2026-10-20');           // وتاريخ التاني — الصفين بقوا متفرّقين
  expect(text).not.toContain('m30_w2');
});
