// كشف المدرس الشهري — الشاشة (٢٣٩أ). التست بيقيس القاعدتين على الواجهة نفسها:
// الأرقام بتقفل (لو صف حالاته مش مطابقة لعدد حصصه الشاشة بتقول كده)، ومفيش صفر مكان «مفيش تقرير معتمد».
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ payload: {} as Record<string, unknown> }));
vi.mock('../api', () => ({ api: async () => state.payload }));

import { TeacherMonthly } from '../TeacherMonthly';
import type { Me } from '../api';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const me = { user: { id: 'fake-owner', role: 'owner', name: 'Fake Owner' }, permissions: ['subscriptions.aggregate'] } as unknown as Me;
const row = (over: Record<string, unknown> = {}) => ({
  teacher_id: 't1', teacher_name: 'مدرس تجريبي', students: 4, lessons_total: 6,
  scheduled: 3, held: 1, student_absent: 1, teacher_absent: 0, cancelled: 1, rescheduled: 0,
  minutes: 60, written: 1, approved: 1, draft: 0, rating_average: 4, ...over,
});
const sheet = (teachers: Record<string, unknown>[]) => ({
  month: '2026-12', today: '2026-12-09', future: false, teachers,
  totals: { teachers: teachers.length, students: 4, lessons_total: 6, scheduled: 3, held: 1, student_absent: 1, teacher_absent: 0, cancelled: 1, rescheduled: 0, minutes: 60, written: 1, approved: 1, draft: 0 },
});
const render = async (payload: Record<string, unknown>) => { state.payload = payload; await act(async () => root.render(<TeacherMonthly me={me} />)); await act(async () => {}); };

describe('شاشة كشف المدرس الشهري', () => {
  it('صف مجموع حالاته مش مطابق لعدد حصصه: الشاشة بتقول كده ومش بتعديه', async () => {
    await render(sheet([row({ lessons_total: 6, scheduled: 3, held: 1, student_absent: 1, cancelled: 0, rescheduled: 0 })]));
    expect(host.textContent).toContain('مش مطابق لعدد حصصه');
    expect(host.textContent).not.toContain('الأرقام بتقفل');
  });

  it('كل الصفوف مقفولة: الشاشة بتقول إن الأرقام بتقفل', async () => {
    await render(sheet([row()]));
    expect(host.textContent).toContain('الأرقام بتقفل');
  });

  it('مدرس من غير تقرير معتمد: الخلية بتقول «مفيش تقرير معتمد» مش صفر', async () => {
    await render(sheet([row({ approved: 0, draft: 1, written: 1, rating_average: null })]));
    const text = host.textContent ?? '';
    expect(text).toContain('مفيش تقرير معتمد');
    expect(text).not.toContain('متوسط التقييم 0');
  });

  it('شهر من غير مدرسين: حالة فاضي بالكلام', async () => {
    await render(sheet([]));
    expect(host.textContent).toContain('مفيش مدرسين ليهم حصص في الشهر ده.');
  });
});
