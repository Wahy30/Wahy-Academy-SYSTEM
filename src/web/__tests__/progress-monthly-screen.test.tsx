// تقرير التقدم الشهري — الشاشة (٩ ديسمبر ٢٠٢٦): القاعدة اللي أحمد بيفرضها على الواجهة نفسها:
// مفيش رقم بديل عن «مفيش بيانات». الشهر من غير معتمد بيتكتب بالكلام مع اسم المسؤول، ومفيش «متوسط ٠».
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ payload: {} as Record<string, unknown> }));
vi.mock('../api', () => ({ api: async () => state.payload }));

import { ProgressMonthly } from '../ProgressMonthly';
import type { Me } from '../api';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const me = { user: { id: 'fake-owner', role: 'owner', name: 'Fake Owner' }, permissions: ['progressReports.read'] } as unknown as Me;
const base = {
  month: '2026-11', today: '2026-12-09', future: false, due_date: '2026-11-25', fill_day: 25,
  coverage: { required: 3, written: 0, approved: 0, draft: 0, missing: 3 },
  rating: { distribution: [5, 4, 3, 2, 1].map(rating => ({ rating, count: 0 })), total: 0, average: null, surah_completed: 0 },
  attendance: { held: 0, student_absent: 0, teacher_absent: 0, cancelled: 0, rescheduled: 0, minutes: 0, from_reports: 0 },
  missing: { count: 3, items: [
    { subscription_id: 's1', child_id: 'c1', child_name: 'طفل تجريبي', family_name: 'أسرة تجريبية', teacher_name: 'مدرس تجريبي', package_key: 'm30_w2', lesson_minutes: 30, lessons_per_week: 2, start_date: '2026-11-01', state: 'missing', owner: 'teacher', days_late: 14 },
    { subscription_id: 's2', child_id: 'c2', child_name: 'طفل تاني', family_name: 'أسرة تانية', teacher_name: 'مدرس تجريبي', package_key: 'm45_w2', lesson_minutes: 45, lessons_per_week: 2, start_date: '2026-10-15', state: 'draft', owner: 'supervisor', days_late: 14 },
    { subscription_id: 's3', child_id: 'c3', child_name: 'طفل تالت', family_name: null, teacher_name: null, package_key: null, lesson_minutes: null, lessons_per_week: null, start_date: null, state: 'missing', owner: 'teacher', days_late: 14 },
  ] },
  empty: true,
};
const render = async (payload: Record<string, unknown>) => { state.payload = payload; await act(async () => root.render(<ProgressMonthly me={me} />)); await act(async () => {}); };

describe('شاشة ملخص الشهر', () => {
  it('شهر من غير معتمد: الكلام مكتوب واسم المسؤول موجود، ومفيش «متوسط ٠»', async () => {
    await render(base);
    const text = host.textContent ?? '';
    expect(text).toContain('مفيش تقرير معتمد للشهر ده.');
    expect(text).toContain('مفيش تقرير معتمد لشهر');
    expect(text).toContain('المشرف الأكاديمي');
    expect(text).not.toContain('متوسط التقييم'); // مفيش متوسط خالص بدل ما يكتب صفر
    expect(text).not.toContain('المجموع');
  });

  it('قايمة الناقص بتفرّق المسودة عن المفيش، وبتحط المسؤول الصح', async () => {
    await render(base);
    const text = host.textContent ?? '';
    expect(text).toContain('مسودة مستنية اعتماد');
    expect(text).toContain('مفيش تقرير');
    expect(text).toContain('المدرس');
    expect(text).toContain('14 يوم');
  });

  it('صفين لنفس الطفل بيتفرّقوا بالباقة وتاريخ البداية', async () => {
    // نفس الطفل والمدرس والأسرة — الحالة اللي بتبان «تكرار» وهي مش تكرار: اشتراكين، تقريرين.
    const twin = (sub: string, pkg: string, minutes: number, since: string) => ({
      subscription_id: sub, child_id: 'c9', child_name: 'طفل مكرر', family_name: 'أسرة واحدة', teacher_name: 'مدرس واحد',
      package_key: pkg, lesson_minutes: minutes, lessons_per_week: 2, start_date: since, state: 'missing', owner: 'teacher', days_late: 0,
    });
    await render({ ...base, coverage: { required: 2, written: 0, approved: 0, draft: 0, missing: 2 },
      missing: { count: 2, items: [twin('s9a', 'm30_w2', 30, '2026-11-01'), twin('s9b', 'm45_w3', 45, '2026-10-20')] } });
    const text = host.textContent ?? '';
    expect(text).toContain('حصة/أسبوع');   // الباقة بالعربي مش بكودها
    expect(text).not.toContain('m30_w2');
    expect(text).toContain('2026-11-01');
    expect(text).toContain('2026-10-20');
  });

  it('شهر فيه معتمد: المجموع مكتوب ومطابق لعدد المعتمد، والمتوسط ظاهر', async () => {
    await render({
      ...base, empty: false,
      coverage: { required: 3, written: 3, approved: 2, draft: 1, missing: 0 },
      rating: { distribution: [{ rating: 5, count: 1 }, { rating: 4, count: 1 }, { rating: 3, count: 0 }, { rating: 2, count: 0 }, { rating: 1, count: 0 }], total: 2, average: 4.5, surah_completed: 1 },
      missing: { count: 1, items: [base.missing.items[1]!] },
    });
    const text = host.textContent ?? '';
    expect(text).toContain('المجموع 2 = عدد التقارير المعتمدة');
    expect(text).toContain('متوسط التقييم 4.5');
    expect(text).toContain('ختموا سورة: 1');
    expect(text).not.toContain('مفيش تقرير معتمد للشهر ده.');
  });
});
