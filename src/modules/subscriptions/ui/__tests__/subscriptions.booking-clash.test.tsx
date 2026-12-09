// ٩ ديسمبر ٢٠٢٦ (قرار المالك) — «شرط التحذير مفتاحه غلط» + «سطر بيدّعي فحص مش موجود».
//
// القياس على الستيدج (build 3d965f4283) طلع حاجتين:
//   ١. التحذير كان مفتاحه الباقة (`s.package?.id===draft.package_id`)، فنفس الطفل + نفس المدرس + باقة تانية
//      = ولا تحذير، والأسرة بتتحاسب مرتين.
//   ٢. سطر تحت الجدول الأسبوعي كان بيقول إن النظام بيتأكد من التضارب — والفورم مكان بيفحص ولا حاجة.
//
// الاختبارات دي بتقفل التلات حالات اللي القرار طلبها: الحالة اللي كانت ساكتة بقت بتحذّر · حالة تعارض
// المواعيد بتحذّر (بنص بيسمّي الطرف واليوم والساعة) · الحالة السليمة مابتطلعش تحذير كدّاب.
import { act, type ReactNode } from 'react';
import { chooseSearchOption } from '../../../../web/__tests__/helpers/search-select';
import { pickDay } from '../../../../web/__tests__/date-picker-helpers';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import { SubscriptionForm, clashText, duplicateRepeats, duplicateText } from '../SubscriptionForm';
import type { BookingClashRow, Subscription } from '../types';
import { me, subLabels } from './fixtures';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, otherPackage, otherTeacher, bookingDraftFixture as draft, capacity, slots, oldSubscription } from './fixtures.booking';

const actor = me('owner');
const WARNING_SUB = 'اشتراك نشط في نفس الفترة';
const CLASH_TEACHER = 'عنده حصة تانية';
const CLASH_CHILD = 'الطفل عنده حصة تانية';

/** اشتراك شقيق: نفس الطفل، وفترة متداخلة مع البداية الجديدة (2026-12-01). */
const sibling = (over: Partial<Subscription> = {}): Subscription => ({ ...oldSubscription, start_date: '2026-11-30', end_date: null, ...over });

describe('نص التحذير بيسمّي اللي بيتكرر', () => {
  it('نفس المدرس + باقة تانية: بيقول «نفس المدرس» ومش بيقول «نفس الباقة»', () => {
    const s = sibling({ package: { ...otherPackage }, teacher_id: teacher.id, schedules: [{ ...oldSubscription.schedules[0]!, weekday: 2, start_local: '09:00' }] });
    expect(duplicateRepeats(s, draft)).toEqual(['نفس المدرس']);
    const text = duplicateText(s, draft, subLabels);
    expect(text).toContain('نفس المدرس');
    expect(text).not.toContain('نفس الباقة');
    expect(text).toContain('هتتحاسب مرتين');
  });
  it('التلاتة مع بعض: بيتذكروا كلهم', () => {
    const s = sibling({ package: { id: pkg.id, key: pkg.key, lesson_minutes: pkg.lesson_minutes, lessons_per_week: pkg.lessons_per_week }, teacher_id: teacher.id });
    expect(duplicateRepeats(s, draft)).toEqual(['نفس الباقة', 'نفس المدرس', 'نفس المواعيد']);
    const text = duplicateText(s, draft, subLabels);
    for (const part of ['نفس الباقة', 'نفس المدرس', 'نفس المواعيد']) expect(text).toContain(part);
  });
  it('ولا حاجة متطابقة: التحذير بيقول إن الفترتين متداخلتين بس', () => {
    const s = sibling({ package: { ...otherPackage }, teacher_id: otherTeacher.id, schedules: [] });
    expect(duplicateRepeats(s, draft)).toEqual([]);
    expect(duplicateText(s, draft, subLabels)).toContain('مفيش تشابه');
  });
  // ٠٢٠٧ (٩ ديسمبر ٢٠٢٦، قرار المالك): السطر بيعرض رقم الاشتراك المقروء، مش الـULID الداخلي.
  it('بيعرض SUB/YYYY/NNNNN في التحذير ومش بيعرض الـULID', () => {
    const s = sibling({ package: { ...otherPackage }, teacher_id: teacher.id });
    const text = duplicateText(s, draft, subLabels);
    expect(s.reference).toBe('SUB/2026/00001');
    expect(text).toContain('SUB/2026/00001');
    expect(text).not.toContain(s.id);
  });
});

describe('نص تعارض المواعيد بيسمّي الطرف واليوم والساعة', () => {
  const row: BookingClashRow = { slot: 0, weekday: 1, start_local: '12:00', side: 'teacher', source: 'schedules', date: null };
  it('المدرس: بالاسم لو متاح', () => {
    const text = clashText(row, teacher.name);
    expect(text).toContain(teacher.name);
    expect(text).toContain('الاثنين');
    expect(text).toContain('12:00');
  });
  it('الطفل: مش بيذكر اسم مدرس', () => {
    const text = clashText({ ...row, side: 'child' }, teacher.name);
    expect(text).toContain(CLASH_CHILD);
    expect(text).not.toContain(teacher.name);
  });
  it('الاتنين مع بعض', () => {
    expect(clashText({ ...row, side: 'both' }, teacher.name)).toContain('المدرس والطفل الاتنين');
  });
});

describe('الفورم: تحذير التكرار وتعارض المواعيد', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(bookingNow);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const render = async (node: ReactNode) => {
    await act(async () => root.render(node));
  };
  const button = (s: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === s);
  const click = async (s: string) => {
    const b = button(s);
    expect(b).toBeDefined();
    await act(async () => b!.click());
  };
  function input(label: string) {
    return fieldByLabel<HTMLInputElement | HTMLSelectElement>(host, label, 'input,select') ?? undefined;
  }
  async function set(label: string, value: string) {
    const trig = [...host.querySelectorAll<HTMLButtonElement>('button[data-date-field]')].find((b) => (b.getAttribute('aria-label') ?? '') === label || (b.closest('label')?.textContent ?? '').includes(label));
    if (trig && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      await pickDay(host, trig, value.slice(0, 10));
      return;
    }
    const el = input(label);
    expect(el).toBeDefined();
    if (el instanceof HTMLInputElement && el.getAttribute('role') === 'combobox') {
      await chooseSearchOption(host, el, value);
      return;
    }
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
      el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    });
    expect(el!.value).toBe(value);
  }
  function loaders(rows: Subscription[], clashes: BookingClashRow[]) {
    vi.spyOn(client, 'bookingFamilies').mockResolvedValue({ families: [{ id: family.id, parent_name: family.parent_name }], next_cursor: null });
    vi.spyOn(client, 'bookingFamily').mockResolvedValue(family);
    vi.spyOn(client, 'bookingTeachers').mockResolvedValue([teacher]);
    vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]);
    vi.spyOn(client, 'getBookingCapacity').mockResolvedValue(capacity);
    vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows, limitReached: false });
    vi.spyOn(client, 'bookingClash').mockResolvedValue(clashes);
  }
  async function fillForm() {
    await set('الأسرة', family.id);
    await set('الطفل', draft.child_id);
    await set('المدرس', teacher.id);
    await set('الباقة', pkg.id);
    await set('تاريخ البداية', draft.start_date);
    await set('المنطقة الزمنية', draft.tz);
    await set('عملة الاشتراك', 'EGP');
    for (let i = 0; i < slots.length; i++) {
      await click('إضافة موعد');
      const row = host.querySelectorAll('.booking-slot')[i]!;
      const day = row.querySelector<HTMLSelectElement>('select')!,
        time = row.querySelector<HTMLInputElement>('input[type=time]')!;
      await act(async () => {
        day.value = String(slots[i]!.weekday);
        day.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(time, slots[i]!.start_local);
        time.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
  }
  const renderForm = () => render(<SubscriptionForm me={actor} labels={subLabels} onCancel={() => {}} onSaved={() => {}} />);

  it('نفس الطفل ونفس المدرس بباقة تانية: التحذير بيظهر (الحالة اللي كانت ساكتة)', async () => {
    loaders([sibling({ package: { ...otherPackage }, teacher_id: teacher.id })], []);
    await renderForm();
    await fillForm();
    const text = host.textContent ?? '';
    expect(text).toContain(WARNING_SUB);
    expect(text).toContain('نفس المدرس');
    expect(text).not.toContain('نفس الباقة');
  });

  it('تعارض مواعيد: التحذير بيظهر بنص بيسمّي المدرس واليوم والساعة، والزرار بيفضل شغال', async () => {
    loaders([], [{ slot: 0, weekday: 1, start_local: '12:00', side: 'teacher', source: 'schedules', date: null }]);
    await renderForm();
    await fillForm();
    const text = host.textContent ?? '';
    expect(text).toContain(teacher.name);
    expect(text).toContain(CLASH_TEACHER);
    expect(text).toContain('الاثنين');
    expect(text).toContain('12:00');
    // تحذير مش منع: زرار التأكيد مرسوم ومش متعطّل بسبب التحذير.
    const confirm = button('تأكيد إنشاء الاشتراك');
    expect(confirm).toBeDefined();
    expect(confirm!.disabled).toBe(false);
  });

  it('الحالة السليمة: مفيش تحذير تكرار ولا تعارض مواعيد', async () => {
    loaders([], []);
    await renderForm();
    await fillForm();
    const text = host.textContent ?? '';
    expect(text).not.toContain(WARNING_SUB);
    expect(text).not.toContain(CLASH_TEACHER);
    expect(text).not.toContain(CLASH_CHILD);
  });

  it('اشتراك شقيق بفترة مالهاش تداخل: مفيش تحذير (شرط التداخل مش وجود الاشتراك)', async () => {
    loaders([sibling({ start_date: '2026-09-01', end_date: '2026-10-01' })], []);
    await renderForm();
    await fillForm();
    expect(host.textContent ?? '').not.toContain(WARNING_SUB);
  });
});
