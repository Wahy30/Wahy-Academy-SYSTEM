// 9 ديسمبر 2026: فورم الاشتراك على عقد الحقول — الخانات موصوفة في `booking-fields.ts`، والشاشة بتربط بس.
// التستات دي بتثبت اللي اتغيّر بقرار المالك (B8-01 اتلغى):
//   ١) الحفظ الفاضي بيطلّع ملخص فيه **كل** خانة ناقصة بنصها من الكتالوج، ومفيش رسالة عامة، ومفيش طلب.
//   ٢) عدد المواعيد الغلط ليه نصه الخاص (`scheduleSlotCount`) تحت الجدول وفي الملخص.
//   ٣) المنطقة الزمنية خانة بقاعدتها: الاسم اللي النظام مش عارفه بيترفض بـ`timezoneInvalid`.
import { act, type ReactNode } from 'react';
import { chooseSearchOption } from '../../../../web/__tests__/helpers/search-select';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Me } from '../../../../web/api';
import { formMessage } from '../../../../web/form';
import * as client from '../client';
import { SubscriptionForm } from '../SubscriptionForm';
import { me, subLabels } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, bookingDraftFixture as draft, capacity, slots } from './fixtures.booking';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(bookingNow);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

const actor = me('owner');
const render = async (node: ReactNode) => { await act(async () => root.render(node)); };
const button = (s: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === s);
const click = async (s: string) => { const b = button(s); expect(b, s).toBeDefined(); await act(async () => b!.click()); };
const summary = () => host.querySelector('[data-wahy-form-error-summary]');
// تحميل الموارد (الأسرة/المدرس/الباقة/السعة) بيحصل في تكات — بنستنى لين ما الشاشة تهدى.
const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => {}); };

function loaders() {
  vi.spyOn(client, 'bookingFamilies').mockResolvedValue({ families: [{ id: family.id, parent_name: family.parent_name }], next_cursor: null } as never);
  vi.spyOn(client, 'bookingFamily').mockResolvedValue(family);
  vi.spyOn(client, 'bookingTeachers').mockResolvedValue([teacher]);
  vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]);
  vi.spyOn(client, 'getBookingCapacity').mockResolvedValue(capacity);
  vi.spyOn(client, 'bookingPrice').mockResolvedValue(null);
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false } as never);
}

async function set(label: string, value: string) {
  const el = fieldByLabel<HTMLInputElement | HTMLSelectElement>(host, label, 'input,select')!;
  expect(el, label).toBeDefined();
  if (el instanceof HTMLInputElement && el.getAttribute('role') === 'combobox') { await chooseSearchOption(host, el, value); return; }
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}

it('حفظ فاضي: الملخص فيه كل خانة ناقصة بنصها من الكتالوج، والزرار شغّال، ومفيش طلب', async () => {
  loaders();
  const write = vi.spyOn(client, 'writeSubscription');
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
  await flush();
  // الزرار مابقاش مقفول على خانة ناقصة — ده اللي اتغيّر بقرار المالك.
  expect(button('تأكيد إنشاء الاشتراك')!.disabled).toBe(false);
  await click('تأكيد إنشاء الاشتراك');

  const text = summary()?.textContent ?? '';
  for (const expected of [
    'اختار الأسرة.',
    'اختار الطفل.',
    'اختار المدرس.',
    'اختار الباقة.',
    'اختار تاريخ البداية (القاهرة) من التقويم.',
    'اختار عملة الاشتراك.',
    'اكتب المنطقة الزمنية.',
  ]) expect(text).toContain(expected);
  // مفيش الرسالة العامة القديمة، ومفيش طلب اتبعت.
  expect(text).not.toContain('راجع بيانات الاشتراك والجدول.');
  expect(write).not.toHaveBeenCalled();
  // الملخص بيربط على الخانة نفسها، والفوكس راح لأول خانة ناقصة.
  expect(host.querySelector('#booking-family')).not.toBeNull();
  expect(summary()!.querySelectorAll('a,button').length).toBeGreaterThan(0);
  expect(document.activeElement?.id).toBe('booking-family');
});

it('عدد المواعيد مش مطابق للباقة: نص `scheduleSlotCount` تحت الجدول وفي الملخص', async () => {
  loaders();
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
  await set('الأسرة', family.id);
  await set('الطفل', draft.child_id);
  await set('المدرس', teacher.id);
  await set('الباقة', pkg.id);
  await set('المنطقة الزمنية', draft.tz);
  await click('إضافة موعد');
  const row = host.querySelectorAll('.booking-slot')[0]!;
  const day = row.querySelector<HTMLSelectElement>('select')!, time = row.querySelector<HTMLInputElement>('input[type=time]')!;
  await act(async () => { day.value = String(slots[0]!.weekday); day.dispatchEvent(new Event('change', { bubbles: true })); });
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(time, slots[0]!.start_local); time.dispatchEvent(new Event('input', { bubbles: true })); });
  await click('تأكيد إنشاء الاشتراك');

  const expected = formMessage('scheduleSlotCount', { label: 'مواعيد الحصص', value: '', params: { need: slots.length, have: 1 } });
  expect(host.textContent).toContain(expected);
  expect(summary()?.textContent).toContain(expected);
});

it('المنطقة الزمنية خانة بقاعدة: الاسم اللي النظام مش عارفه بيتقال سببه', async () => {
  loaders();
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
  await flush();
  await set('المنطقة الزمنية', 'Cairo/Egypt');
  await click('تأكيد إنشاء الاشتراك');
  expect(summary()?.textContent).toContain(formMessage('timezoneInvalid', { label: 'المنطقة الزمنية', value: 'Cairo/Egypt' }));
});
