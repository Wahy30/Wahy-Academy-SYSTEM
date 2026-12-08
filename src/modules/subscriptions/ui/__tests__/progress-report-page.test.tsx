// صفحة تقرير التقدم (قرار 06/12/2026): صفحة كاملة، أرقام الحصص للقراءة بس، و«نقاط تحتاج دعم» و«خطة الشهر الجاي»
// إجباريين قبل الاعتماد، والاعتماد للمشرف الأكاديمي (مالك/أدمن) ومش للي كتب التقرير.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProgressReportPage } from '../ProgressReportPage';
import { me } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

type Over = Partial<Record<string, unknown>>;
const detail = (over: Over = {}) => ({
  report: {
    id: 'rep_1', subscription_id: 'sub_1', family_id: 'fam_1', child_id: 'ch_1', teacher_id: 't_1', month: '2026-11',
    memorized_from: 'الفاتحة', memorized_to: 'الناس', level_key: null, rating: 4, surah_completed: 0,
    teacher_notes: null, support_points: null, next_month_plan: null,
    content_state: 'draft', send_state: 'not_sent', approved_by: null, approved_at: null, send_error: null,
    version: 1, supersedes_id: null, superseded_by_id: null, correction_reason: null,
    created_by: 'user:other-author', updated_at: '2026-11-20T10:00:00.000Z', sent_to_parent_at: null, ...over,
  },
  numbers: { attendance: { held: 3, student_absent: 1, teacher_absent: 0, cancelled: 1, rescheduled: 0, minutes: 180 }, metrics: { lessons_total: 5 } },
  child_name: 'طفل تجريبي', family_name: 'أسرة تجريبية', teacher_name: 'مدرس تجريبي',
});
const backend = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
const button = (t: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === t);
// الحقول بقت TextArea المشترك: الليبل مش أبو الحقل، فبنوصل للحقل من الليبل نفسه (label.control).
const textarea = (label: string) => {
  const l = Array.from(host.querySelectorAll('label')).find(e => (e.textContent ?? '').replace('*', '').trim() === label);
  const el = (l as HTMLLabelElement | undefined)?.control;
  return el instanceof HTMLTextAreaElement ? el : null;
};

it('أرقام الشهر بتظهر للقراءة من الحصص، و«نقاط تحتاج دعم» و«خطة الشهر الجاي» إجباريين قبل الاعتماد', async () => {
  vi.stubGlobal('fetch', backend(detail()));
  await act(async () => root.render(<ProgressReportPage me={me('owner')} reportId="rep_1" onBack={() => {}} />)); await act(async () => {});
  expect(host.textContent).toContain('حصص محضورة');
  expect(host.textContent).toContain('180'); // دقائق محضورة من الحصص
  expect(host.textContent).toContain('مسحوبة من حصص الشهر تلقائيًا');
  // الأرقام مش حقول إدخال
  expect(host.querySelector('input[value="3"]')).toBeNull();
  expect(textarea('نقاط تحتاج دعم (إجباري للاعتماد)')).not.toBeNull();
  expect(textarea('خطة الشهر الجاي (إجباري للاعتماد)')).not.toBeNull();
  const approve = button('اعتماد')!;
  expect(approve.disabled).toBe(true);
  expect(host.textContent).toContain('اكتب «نقاط تحتاج دعم» و«خطة الشهر الجاي» الأول.');
});

it('الاعتماد مقفول على المشرف الأكاديمي ومش اللي كتب التقرير', async () => {
  // نفس المستخدم كتب التقرير (created_by بصيغة user:<id>) ← مينفعش يعتمده
  vi.stubGlobal('fetch', backend(detail({ support_points: 'نقاط', next_month_plan: 'خطة', created_by: 'user:fictional-user' })));
  await act(async () => root.render(<ProgressReportPage me={me('owner')} reportId="rep_1" onBack={() => {}} />)); await act(async () => {});
  const approve = button('اعتماد')!;
  expect(approve.disabled).toBe(true);
  expect(host.textContent).toContain('الاعتماد للمشرف الأكاديمي (المالك أو الأدمن)، ومش اللي كتب التقرير.');
});

it('التقرير المعتمد مقفول للتعديل، والتصحيح بيتطلب سبب مكتوب', async () => {
  vi.stubGlobal('fetch', backend(detail({ content_state: 'approved', support_points: 'نقاط', next_month_plan: 'خطة', approved_by: 'user:owner' })));
  await act(async () => root.render(<ProgressReportPage me={me('owner')} reportId="rep_1" onBack={() => {}} />)); await act(async () => {});
  expect(button('حفظ المسودة')).toBeUndefined();
  expect(host.textContent).toContain('التقرير معتمد أو اتبعت، فمينفعش يتعدّل.');
  expect(button('نسخة مصححة')!.disabled).toBe(true); // من غير سبب
  expect(host.textContent).toContain('اكتب سبب التصحيح الأول عشان النسخة الجديدة تبقى موثّقة.');
});
