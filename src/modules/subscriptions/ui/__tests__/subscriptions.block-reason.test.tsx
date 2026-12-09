// البند الرابع (٩ ديسمبر ٢٠٢٦): بداية في الماضي + خانة «سبب الإدخال بأثر رجعي» فاضية كانت بتطلع
// «راجع بيانات الاشتراك: الأسرة أو الطفل أو المدرس أو الباقة مش متطابقين مع اللي اتحمّل» والزرار شغال
// والضغط عليه بيبعت صفر طلبات. التستات دي هي الإعادة الحتمية لنفس الحالة على الفورم نفسه،
// + حالة لكل سبب من أسباب تعطيل الزرار، + إن نص «أربع حقول وأنا مش عارف أي واحد» مش بيرجع تاني.
import { act, type ReactNode } from 'react';
import { chooseSearchOption } from '../../../../web/__tests__/helpers/search-select';
import { pickDay } from '../../../../web/__tests__/date-picker-helpers';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import { SubscriptionForm } from '../SubscriptionForm';
import { bookingBlockReason, bookingDraft, bookingMissing } from '../validation';
import { bookingFields } from '../booking-fields';
import type { BookingDraft } from '../types';
import { me, subLabels } from './fixtures';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, bookingDraftFixture as draft, capacity, slots } from './fixtures.booking';

const actor = me('owner');
const GENERIC = 'راجع بيانات الاشتراك';
const BACKDATE = 'اكتب سبب الإدخال بأثر رجعي.';
const TODAY = '2026-12-01';
const PAST = '2026-11-15';
// الـfixtures نفسها بتستخدم fictional-* كمعرّفاتها، فالحالات دي لازم معرّفات تانية عشان تفرق.
const OTHER_FAMILY = 'other-family-1', OTHER_CHILD = 'other-child-1', OTHER_TEACHER = 'other-teacher-1', OTHER_PKG = 'other-pkg-1';

describe('سبب تعطيل الزرار بيسمّي الحالة والخطوة', () => {
  const ctx = (over: Record<string, unknown> = {}) => ({ family, teacher, pkg, today: TODAY, canBackdate: true, ...over });
  // 9 ديسمبر 2026 (قرار المالك): سبب الأثر الرجعي بقى خانة في العقد، مش سطر تعطيل مكتوب في الشاشة.
  it('البداية في الماضي: السبب خانة إجبارية في العقد، ومش سبب تعطيل مكرر', () => {
    expect(bookingBlockReason({ ...draft, start_date: PAST, backdate_reason: '' }, ctx()) ?? '').not.toContain('سبب الإدخال بأثر رجعي');
    const specs = bookingFields({ fixedFamily: false, slotsNeeded: 2, needsBackdate: true, capacityOverride: false, overrideAtLimit: false });
    expect(specs.find(spec => spec.name === 'backdate_reason')).toMatchObject({ required: true, id: 'booking-backdate' });
    expect(bookingFields({ fixedFamily: false, slotsNeeded: 2, needsBackdate: false, capacityOverride: false, overrideAtLimit: false }).some(spec => spec.name === 'backdate_reason')).toBe(false);
  });
  it('السبب مكتوب: رسالة الأثر الرجعي بتختفي', () => {
    const d = { ...draft, start_date: PAST, backdate_reason: 'تسجيل متأخر' };
    expect(bookingMissing(d, undefined, { today: TODAY, canBackdate: true })).toBeNull();
    expect(bookingBlockReason(d, ctx())).not.toBe(BACKDATE);
  });
  it('الباقة مش في القايمة المحمّلة', () => {
    expect(bookingBlockReason({ ...draft, package_id: OTHER_PKG }, ctx())).toBe('الباقة المختارة مش في القايمة المحمّلة. حمّل الصفحة تاني واختار الباقة.');
  });
  it('الباقة مش نشطة', () => {
    expect(bookingBlockReason(draft, ctx({ pkg: { ...pkg, active: false } }))).toBe('الباقة دي مش نشطة. اختار باقة نشطة.');
  });
  it('المدرس مش في القايمة المحمّلة', () => {
    expect(bookingBlockReason({ ...draft, teacher_id: OTHER_TEACHER }, ctx())).toBe('المدرس المختار مش في القايمة المحمّلة. حمّل الصفحة تاني واختار المدرس.');
  });
  it('المدرس مش قابل للحجز', () => {
    expect(bookingBlockReason(draft, ctx({ teacher: { ...teacher, active: false } }))).toBe('المدرس المختار مش قابل للحجز (موقوف أو من غير حساب). اختار مدرس تاني.');
  });
  it('الأسرة المحمّلة مش هي المختارة', () => {
    expect(bookingBlockReason({ ...draft, family_id: OTHER_FAMILY }, ctx())).toBe('الأسرة اللي اتحمّلت مش هي المختارة. حمّل الصفحة تاني واختار الأسرة من الأول.');
  });
  it('الطفل مش من أطفال الأسرة', () => {
    expect(bookingBlockReason({ ...draft, child_id: OTHER_CHILD }, ctx())).toBe('الطفل المختار مش من أطفال الأسرة دي. اختار الطفل من القايمة.');
  });
  it('الحقول الناقصة بقت خانات إجبارية في العقد، مش سطر تعطيل', () => {
    const specs = bookingFields({ fixedFamily: false, slotsNeeded: 2, needsBackdate: false, capacityOverride: false, overrideAtLimit: false });
    expect(specs.filter(spec => spec.required).map(spec => spec.name)).toEqual(['family_id', 'child_id', 'teacher_id', 'package_id', 'start_date', 'currency', 'tz']);
    // المنطقة الزمنية خانة بقاعدتها: الاسم اللي النطام مش عارفه بيترفض.
    const tz = specs.find(spec => spec.name === 'tz')!;
    expect(tz.rule?.('Africa/Cairo', draft)).toBeNull();
    expect(tz.rule?.('Cairo/Egypt', draft)).toBe('timezoneInvalid');
    expect(specs.find(spec => spec.name === 'schedules')).toMatchObject({ kind: 'group', id: 'booking-slot-0' });
  });
  it('مفيش حالة بترجع النص اللي بيسمّي أربع حقول', () => {
    const cases: BookingDraft[] = [
      { ...draft, start_date: PAST, backdate_reason: '' }, { ...draft, package_id: OTHER_PKG },
      { ...draft, teacher_id: OTHER_TEACHER }, { ...draft, child_id: OTHER_CHILD },
      { ...draft, family_id: OTHER_FAMILY }, { ...draft, currency: '' },
    ];
    for (const d of cases) expect(bookingBlockReason(d, ctx()) ?? '').not.toContain(GENERIC);
  });
});

describe('الفورم: البداية في الماضي والسبب فاضي', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(bookingNow); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const render = async (node: ReactNode) => { await act(async () => root.render(node)); };
  const button = (s: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === s);
  const click = async (s: string) => { const b = button(s); expect(b).toBeDefined(); await act(async () => b!.click()); };
  function input(label: string) { return fieldByLabel<HTMLInputElement | HTMLSelectElement>(host, label, 'input,select') ?? undefined; }
  async function set(label: string, value: string) {
    const trig = [...host.querySelectorAll<HTMLButtonElement>('button[data-date-field]')].find(b => (b.getAttribute('aria-label') ?? '') === label || (b.closest('label')?.textContent ?? '').includes(label));
    if (trig && /^\d{4}-\d{2}-\d{2}/.test(value)) { await pickDay(host, trig, value.slice(0, 10)); return; }
    const el = input(label); expect(el).toBeDefined();
    if (el instanceof HTMLInputElement && el.getAttribute('role') === 'combobox') { await chooseSearchOption(host, el, value); return; }
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
    expect(el!.value).toBe(value);
  }
  function loaders() {
    vi.spyOn(client, 'bookingFamilies').mockResolvedValue({ families: [{ id: family.id, parent_name: family.parent_name }], next_cursor: null });
    vi.spyOn(client, 'bookingFamily').mockResolvedValue(family);
    vi.spyOn(client, 'bookingTeachers').mockResolvedValue([teacher]);
    vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]);
    vi.spyOn(client, 'getBookingCapacity').mockResolvedValue(capacity);
    vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false });
  }
  async function fillForm(startDate: string) {
    await set('الأسرة', family.id); await set('الطفل', draft.child_id); await set('المدرس', teacher.id); await set('الباقة', pkg.id);
    await set('تاريخ البداية', startDate); await set('المنطقة الزمنية', draft.tz); await set('عملة الاشتراك', 'EGP');
    for (let i = 0; i < slots.length; i++) {
      await click('إضافة موعد');
      const row = host.querySelectorAll('.booking-slot')[i]!;
      const day = row.querySelector<HTMLSelectElement>('select')!, time = row.querySelector<HTMLInputElement>('input[type=time]')!;
      await act(async () => { day.value = String(slots[i]!.weekday); day.dispatchEvent(new Event('change', { bubbles: true })); });
      await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(time, slots[i]!.start_local); time.dispatchEvent(new Event('input', { bubbles: true })); });
    }
  }
  it('الزرار شغّال، والضغطة بتطلّع ملخص بسبب الأثر الرجعي ومابتبعتش أي طلب', async () => {
    loaders();
    const write = vi.spyOn(client, 'writeSubscription');
    await render(<SubscriptionForm me={actor} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
    await fillForm(PAST);
    // 9 ديسمبر 2026 (قرار المالك، B8-01 اتلغى): الزرار مابقىش مقفول على خانة ناقصة؛
    // الضغطة بتطلّع ملخص بكل الناقص وبتودّي الفوكس على أول خانة، ومابتبعتش طلب.
    const confirm = button('تأكيد إنشاء الاشتراك')!;
    expect(confirm.disabled).toBe(false);
    await act(async () => { confirm.click(); });
    const summary = host.querySelector('[data-wahy-form-error-summary]');
    expect(summary?.textContent).toContain(BACKDATE);
    expect(host.textContent).not.toContain(GENERIC);
    expect(write).not.toHaveBeenCalled();
  });
  it('أول ما يكتب السبب الزرار بيفتح ويبعت طلب واحد', async () => {
    loaders();
    const write = vi.spyOn(client, 'writeSubscription').mockResolvedValue({ subscription: { ...draft } as never, capacity });
    await render(<SubscriptionForm me={actor} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
    await fillForm(PAST);
    // ٩ ديسمبر ٢٠٢٦ (قرار المالك): المدرس هنا واصل الحد، فخانة استثناء السعة بقت إجبارية في العقد.
    // التست ده عن **سبب الأثر الرجعي**، فبنملأ الاستثناء الأول عشان نقيس اللي جايين نقيسه.
    await set('سبب تجاوز سعة المدرس', 'temporary_coverage');
    // والملاحظة الحرة كمان — عند الحد الخانتين إجباريين في العقد، والتست ده بيقيس سبب الأثر الرجعي.
    await set('اكتب سبب تجاوز حد الساعات', 'تغطية مؤقتة');
    const reason = fieldByLabel<HTMLTextAreaElement>(host, 'سبب الإدخال بأثر رجعي', 'textarea')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(reason, 'تسجيل متأخر'); reason.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(host.textContent).not.toContain(BACKDATE);
    expect(button('تأكيد إنشاء الاشتراك')!.disabled).toBe(false);
    await click('تأكيد إنشاء الاشتراك');
    expect(write).toHaveBeenCalledTimes(1);
  });
});
