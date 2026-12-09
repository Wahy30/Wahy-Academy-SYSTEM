// R-27/R-69/R-80 (٩ ديسمبر ٢٠٢٦): المحرر بيتفتح من المسار الحقيقي `#/progressReport?sub=..&month=..`.
// التست ده بيقفل العيب نفسه: الصفحة كانت بترسم محرر كامل والطالب والأسرة والمدرس «غير محدد» لأنها
// مكانتش بتقرا الاشتراك أصلًا. وكمان: التقييم كان داخل محدد بـ4 من نفسه، وفتح الصفحة بلا بارامترات
// كان بيرسم محرر فاضي بدل حالة إرشادية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProgressReportPage } from '../ProgressReportPage';
import { me } from './fixtures';

const calls: string[] = [];
let host: HTMLDivElement, root: Root;
beforeEach(() => { calls.length = 0; vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const numbers = { attendance: { held: 4, student_absent: 1, teacher_absent: 0, cancelled: 1, rescheduled: 0, minutes: 240 }, metrics: { lessons_total: 5 } };
const report = (over: Record<string, unknown> = {}) => ({
  id: 'rep_1', subscription_id: 'sub_1', family_id: 'fam_1', child_id: 'ch_1', teacher_id: 't_1', month: '2026-12',
  memorized_from: null, memorized_to: null, level_key: null, rating: 5, surah_completed: 0,
  teacher_notes: null, support_points: null, next_month_plan: null,
  content_state: 'draft', send_state: 'not_sent', approved_by: null, approved_at: null, send_error: null,
  version: 1, supersedes_id: null, superseded_by_id: null, correction_reason: null,
  created_by: 'user:other-author', updated_at: '2026-12-09T10:00:00.000Z', sent_to_parent_at: null, ...over,
});
// نفس شكل رد GET /subscriptions/:id/progress-report (سياق المحرر).
const contextBody = (over: Record<string, unknown> = {}) => ({
  subscription_id: 'sub_1', month: '2026-12', status: 'active', start_date: '2026-11-01',
  child_name: 'طفل تجريبي', family_name: 'أسرة تجريبية', teacher_name: 'مدرس تجريبي', numbers, report: null, ...over,
});
const backend = (body: unknown) => vi.fn(async (url: string) => {
  calls.push(String(url));
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
});
const button = (t: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === t);
const ratingSelect = () => host.querySelector<HTMLSelectElement>('select')!;

it('المحرر بيتفتح بالاشتراك: الطالب والأسرة والمدرس بأسمائهم من الاشتراك، مش «غير محدد»', async () => {
  const fetchMock = backend(contextBody());
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(<ProgressReportPage me={me('admin')} sub="sub_1" month="2026-12" onBack={() => {}} />)); await act(async () => {});
  // الطلب رايح على مسار سياق الاشتراك نفسه
  expect(calls.some(u => u.includes('/api/subscriptions/sub_1/progress-report') && u.includes('month=2026-12'))).toBe(true);
  // الأسماء ظهرت بأسمائها — ده اللي كان مكسور
  expect(host.textContent).toContain('طفل تجريبي');
  expect(host.textContent).toContain('أسرة تجريبية');
  expect(host.textContent).toContain('مدرس تجريبي');
  expect(host.textContent).not.toContain('غير محدد');
  // الفترة جاية من الشهر اللي في الرابط
  expect(host.textContent).toContain('2026-12');
  // وأرقام الشهر من الحصص ظاهرة قبل أول حفظ
  expect(host.textContent).toContain('حصص محضورة');
  expect(host.textContent).toContain('240');
});

it('التقييم مش محدد من نفسه: الموظف بيختاره، والحفظ مقفول بسبب مكتوب لحد ما يختار', async () => {
  vi.stubGlobal('fetch', backend(contextBody()));
  await act(async () => root.render(<ProgressReportPage me={me('admin')} sub="sub_1" month="2026-12" onBack={() => {}} />)); await act(async () => {});
  const select = ratingSelect();
  expect(select.value).toBe('');
  expect(button('حفظ المسودة')!.disabled).toBe(true);
  expect(host.textContent).toContain('اختار التقييم الأول (1 لـ5) قبل الحفظ.');
  await act(async () => { select.value = '5'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(button('حفظ المسودة')!.disabled).toBe(false);
  expect(host.textContent).not.toContain('اختار التقييم الأول (1 لـ5) قبل الحفظ.');
});

it('المسودة الموجودة للشهر ده بتتفتح للتعديل (قيمها ظاهرة) مش محرر فاضي فوقها', async () => {
  vi.stubGlobal('fetch', backend(contextBody({ report: report({ rating: 3 }) })));
  await act(async () => root.render(<ProgressReportPage me={me('admin')} sub="sub_1" month="2026-12" onBack={() => {}} />)); await act(async () => {});
  expect(ratingSelect().value).toBe('3');
  expect(host.textContent).toContain('مسودة');
  expect(button('حفظ المسودة')).toBeDefined();
});

it('فتح الصفحة بلا تقرير ولا اشتراك بيعرض حالة إرشادية بدل محرر كله «غير محدد»', async () => {
  vi.stubGlobal('fetch', backend({}));
  await act(async () => root.render(<ProgressReportPage me={me('admin')} onBack={() => {}} />)); await act(async () => {});
  expect(host.textContent).toContain('مفيش تقرير مفتوح');
  expect(button('رجوع لقايمة التقارير')).toBeDefined();
  // المحرر نفسه مش مرسوم، ومفيش حقول ولا تقييم بيتحفظوا من غير اشتراك
  expect(host.textContent).not.toContain('محتوى التقرير');
  expect(host.querySelector('select')).toBeNull();
  // ومفيش أي طلب على مسار المحرر أو سياق الاشتراك من غير اشتراك
  expect(calls.some(u => u.includes('progress-report') || u.includes('/progress-reports'))).toBe(false);
});
