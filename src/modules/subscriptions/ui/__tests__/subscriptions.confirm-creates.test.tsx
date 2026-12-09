// ٨ ديسمبر ٢٠٢٦ — حاجز يوم التشغيل (تقرير QA ٤:٥٤ م): «تأكيد إنشاء الاشتراك» بيفضّي الفورم وبيعمل صفر اشتراك.
// العقد اللي التست بيثبته، بالكلام اللي أحمد طلبه:
//   ١) الضغطة اللي بتنجح بتعمل **اشتراك واحد** — مش صفر.
//   ٢) محاولة السيرفر بيرفضها مابتقفلش الفورم: السبب بيتقال، والفورم بيفضل ببياناته، والضغطة اللي بعدها بتبعت تاني.
//   ٣) ضغطتين ورا بعض والطلب لسه شغال = طلب واحد (مفيش اشتراكين).
import { act, type ReactNode } from 'react';
import { chooseSearchOption } from '../../../../web/__tests__/helpers/search-select';
import { pickDay } from '../../../../web/__tests__/date-picker-helpers';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HttpError, type Me } from '../../../../web/api';
import * as client from '../client';
import { SubscriptionForm } from '../SubscriptionForm';
import { me, subLabels } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, bookingDraftFixture as draft, createdSubscription as created, capacity, slots } from './fixtures.booking';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';
import { formatDate } from '../../../../web/format';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(bookingNow); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

const actor = me('owner');
const render = async (node: ReactNode) => { await act(async () => root.render(node)); };
const button = (s: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === s);
const click = async (s: string) => { const b = button(s); expect(b, s).toBeDefined(); await act(async () => b!.click()); };
const input = (label: string) => fieldByLabel<HTMLInputElement | HTMLSelectElement>(host, label, 'input,select') ?? undefined;
async function set(label: string, value: string) {
  const trig = [...host.querySelectorAll<HTMLButtonElement>('button[data-date-field]')].find(b => (b.getAttribute('aria-label') ?? '') === label || (b.closest('label')?.textContent ?? '').includes(label));
  if (trig && /^\d{4}-\d{2}-\d{2}/.test(value)) { await pickDay(host, trig, value.slice(0, 10)); return; }
  const el = input(label); expect(el, label).toBeDefined();
  if (el instanceof HTMLInputElement && el.getAttribute('role') === 'combobox') { await chooseSearchOption(host, el, value); return; }
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
  expect(el!.value).toBe(value);
}
function loaders() {
  return {
    families: vi.spyOn(client, 'bookingFamilies').mockResolvedValue({ families: [{ id: family.id, parent_name: family.parent_name }], next_cursor: null }),
    family: vi.spyOn(client, 'bookingFamily').mockResolvedValue(family),
    teachers: vi.spyOn(client, 'bookingTeachers').mockResolvedValue([teacher]),
    packages: vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]),
    capacity: vi.spyOn(client, 'getBookingCapacity').mockResolvedValue(capacity),
    price: vi.spyOn(client, 'bookingPrice').mockResolvedValue(null),
  };
}
/** نفس اللي الموظف بيعمله بالإيد: أسرة، طفل، مدرس، باقة، تاريخ، توقيت، عملة، موعدين. */
async function fill() {
  await set('الأسرة', family.id); await set('الطفل', draft.child_id); await set('المدرس', teacher.id); await set('الباقة', pkg.id);
  await set('تاريخ البداية', draft.start_date); await set('المنطقة الزمنية', draft.tz); await set('عملة الاشتراك', 'EGP');
  for (let i = 0; i < slots.length; i++) {
    await click('إضافة موعد');
    const row = host.querySelectorAll('.booking-slot')[i]!;
    const day = row.querySelector<HTMLSelectElement>('select')!, time = row.querySelector<HTMLInputElement>('input[type=time]')!;
    await act(async () => { day.value = String(slots[i]!.weekday); day.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(time, slots[i]!.start_local); time.dispatchEvent(new Event('input', { bubbles: true })); });
  }
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك، خيار أ): المدرس في الـfixture واصل الحد (at_limit)، فعقد الحقول بيطلب
  // سبب الاستثناء والملاحظة الحرة قبل أي إرسال — بنملأهم زي ما الموظف بيعملهم بالإيد.
  await set('سبب تجاوز سعة المدرس', 'temporary_coverage'); await set('اكتب سبب تجاوز حد الساعات', 'تغطية مؤقتة');
}
// اللي بيتبعت بقى فيه سبب الاستثناء وملاحظته، لأن الحالتين بقوا خانات في العقد مش سطر تعطيل.
const sentDraft = { ...draft, override_reason: 'temporary_coverage', override_note: 'تغطية مؤقتة' };
const reason = client.BOOKING_CONFLICTS['teacher_at_capacity'];

it('تلات ضغطات: رفضين بسبب السيرفر والتالتة بتعمل اشتراك واحد، والفورم مبيتمسحش', async () => {
  loaders();
  const save = vi.fn();
  const write = vi.spyOn(client, 'writeSubscription')
    .mockRejectedValueOnce(new HttpError(409, 'conflict', undefined, reason))
    .mockRejectedValueOnce(new HttpError(409, 'conflict', undefined, reason))
    .mockResolvedValueOnce({ subscription: created, capacity });
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false });
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={save} />);
  await fill();
  expect(button('تأكيد إنشاء الاشتراك')!.disabled).toBe(false);

  // الضغطة الأولى: السيرفر رفض — السبب بيتقال، والفورم بيفضل ببياناته، والزرار بيتفتح تاني.
  await click('تأكيد إنشاء الاشتراك');
  expect(write).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain('المدرس وصل لحد ساعاته الأسبوعية');
  expect(button('تأكيد إنشاء الاشتراك')!.disabled).toBe(false);
  // الحقل المشترك بيعرض اسم الأسرة مش الكود (٩ ديسمبر ٢٠٢٦) — الاختيار نفسه زي ما هو.
  expect(input('الأسرة')!.value).toBe(family.parent_name);
  expect(input('عملة الاشتراك')!.value).toBe('EGP');
  expect(save).not.toHaveBeenCalled();

  // الضغطة التانية: نفس الرفض، ونفس السلوك — الفورم لسه مفتوح ومحتفظ بالاختيارات.
  await click('تأكيد إنشاء الاشتراك');
  expect(write).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain('المدرس وصل لحد ساعاته الأسبوعية');
  expect(button('تأكيد إنشاء الاشتراك')!.disabled).toBe(false);
  // الحقل المشترك بيعرض اسم الأسرة مش الكود (٩ ديسمبر ٢٠٢٦) — الاختيار نفسه زي ما هو.
  expect(input('الأسرة')!.value).toBe(family.parent_name);

  // الضغطة التالتة: بتنجح — اشتراك واحد، واللي اتبعت هو نفس اللي الموظف اختاره.
  await click('تأكيد إنشاء الاشتراك');
  expect(write).toHaveBeenCalledTimes(3);
  expect(write.mock.calls[2]?.[1]).toEqual(sentDraft);
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(created, capacity);
});

it('ضغطتين والطلب لسه شغال = طلب واحد (مفيش اشتراكين)', async () => {
  loaders();
  const save = vi.fn();
  let release!: (v: { subscription: typeof created; capacity: typeof capacity }) => void;
  const pending = new Promise<{ subscription: typeof created; capacity: typeof capacity }>(resolve => { release = resolve; });
  const write = vi.spyOn(client, 'writeSubscription').mockReturnValue(pending);
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false });
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={save} />);
  await fill();
  await act(async () => { button('تأكيد إنشاء الاشتراك')!.click(); button('تأكيد إنشاء الاشتراك')!.click(); });
  expect(write).toHaveBeenCalledTimes(1);
  await act(async () => { release({ subscription: created, capacity }); });
  expect(write).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledTimes(1);
});

// D7 (٩ ديسمبر ٢٠٢٦): تنبيه فرق التوقيت الصيفي كان بيطلع مرتين جوه نفس الصندوق — نص القاموس العام فوق
// ونص السيرفر الحر بالمدينتين تحته. المطلوب: سبب واحد، بأسماء التوقيتين، مرة واحدة.
it('D7: تنبيه فرق التوقيت الصيفي بيطلع مرة واحدة وباسمَي التوقيتين', async () => {
  loaders();
  const serverText = 'الميعاد ده جوه إتاحة المدرس في جزء من السنة، وبرّاها في الأسابيع اللي فيها فرق توقيت صيفي بين توقيت الأسرة (شيكاغو) وتوقيت المدرس (القاهرة). اختار ميعاد يبعد عن حدود النافذة شوية، أو خلّي الإدارة توسّع إتاحة المدرس.';
  const write = vi.spyOn(client, 'writeSubscription').mockRejectedValue(
    new HttpError(409, 'conflict', undefined, undefined, serverText, undefined, 'teacher_availability_dst_gap', { family: 'شيكاغو', teacher: 'القاهرة' }),
  );
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false });
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
  await fill();
  await click('تأكيد إنشاء الاشتراك');
  expect(write).toHaveBeenCalledTimes(1);
  // المدينتين ظاهرين (الجملة الأدق، مش النص العام)
  expect(host.textContent).toContain('شيكاغو');
  expect(host.textContent).toContain('القاهرة');
  // ومرة واحدة بس
  expect(host.textContent!.split('فرق توقيت صيفي').length - 1).toBe(1);
});

it('رفض السيرفر بسبب مش في خريطة الشاشة: الفورم بيفضل شغال والضغطة اللي بعدها بتبعت تاني', async () => {
  // ده اللي QA شافه على الستيدج: السيرفر رفض الاشتراك بسبب منظم الشاشة مش عارف نصه،
  // فالكود القديم كان بيحط الطور `rejected` والقفل القديم (`phase !== 'idle'`) بيعطّل **كل** خانات الفورم
  // وزرار التأكيد وزرار الرجوع — من غير أي مخرج غير زرار المراجعة. الموظف بيشوف فورم ميت.
  loaders();
  const save = vi.fn();
  const serverReason = 'الميعاد ده جوه إتاحة المدرس في جزء من السنة، وبرّاها في أسابيع فرق التوقيت الصيفي. اختار ميعاد يبعد عن حدود النافذة شوية.';
  const write = vi.spyOn(client, 'writeSubscription').mockRejectedValue(new HttpError(409, 'conflict', undefined, undefined, serverReason));
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false });
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={save} />);
  await fill();
  await click('تأكيد إنشاء الاشتراك');
  expect(write).toHaveBeenCalledTimes(1);
  // السبب من السيرفر ظاهر زي ما هو
  expect(host.textContent).toContain('فرق التوقيت الصيفي');
  // والفورم لسه شغال: الزرار والرجوع والخانات مفتوحة، والاختيارات في مكانها
  expect(button('تأكيد إنشاء الاشتراك')!.disabled).toBe(false);
  expect(button('رجوع')!.disabled).toBe(false);
  expect(input('الأسرة')!.disabled).toBe(false);
  // الحقل المشترك بيعرض اسم الأسرة مش الكود (٩ ديسمبر ٢٠٢٦) — الاختيار نفسه زي ما هو.
  expect(input('الأسرة')!.value).toBe(family.parent_name);
  expect(input('عملة الاشتراك')!.value).toBe('EGP');
  // والضغطة اللي بعدها بتبعت تاني — مش زرار ميت
  await click('تأكيد إنشاء الاشتراك');
  expect(write).toHaveBeenCalledTimes(2);
});

// D6 (٩ ديسمبر ٢٠٢٦): الاشتراك كان بياخد تاريخ بداية بس. الخانة بقت موجودة وبتتبعت مع الطلب،
// والنهاية غير شاملة (النص اللي تحت الخانة بيقولها).
it('D6: تاريخ النهاية خانة اختيارية وبتتبعت مع الطلب', async () => {
  loaders();
  const save = vi.fn();
  const write = vi.spyOn(client, 'writeSubscription').mockResolvedValue({ subscription: created, capacity });
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false });
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={save} />);
  await fill();
  expect(host.textContent).toContain('تاريخ النهاية (اختياري)');
  expect(host.textContent).toContain('مفيش حصة هتتولد يوم النهاية أو بعده');
  await set('تاريخ النهاية (اختياري)', '2026-12-11');
  await click('تأكيد إنشاء الاشتراك');
  expect(write).toHaveBeenCalledTimes(1);
  expect(write.mock.calls[0]?.[1]).toEqual({ ...sentDraft, end_date: '2026-12-11' });
  expect(save).toHaveBeenCalledTimes(1);
});

// D1 (٩ ديسمبر ٢٠٢٦): قرار المالك — السعر يبان للعلم بس من قائمة الأسعار بمصدره، ومفيش خانة تعديل.
it('D1: السعر بيبان للعلم من قائمة الأسعار بمصدره، ومفيش خانة تعديل', async () => {
  const l = loaders();
  l.price.mockResolvedValue({ id: 'fictional-price', amount: 12000, currency: 'EGP', effective_from: '2026-01-01' });
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false });
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
  await fill();
  expect(l.price).toHaveBeenCalled();
  const [, packageId, currency, startDate] = l.price.mock.calls[0]!;
  expect([packageId, currency, startDate]).toEqual([pkg.id, 'EGP', draft.start_date]);
  expect(host.textContent).toContain('السعر من قائمة الأسعار');
  expect(host.textContent).toContain('120.00 EGP');
  expect(host.textContent).toContain('ساري من ' + formatDate('2026-01-01'));
  // مفيش خانة تعديل سعر: أي input/select/textarea ليبل بتاعه فيه «سعر» = صفر
  expect([...host.querySelectorAll('input,select,textarea')].filter(e => ((e.closest('label')?.textContent) ?? '').includes('سعر'))).toHaveLength(0);
});
it('D1: مفيش سعر ساري ← الكلام بيتقال صريح، ومفيش رقم مخترع', async () => {
  const l = loaders();
  l.price.mockResolvedValue(null);
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false });
  await render(<SubscriptionForm me={actor as Me} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
  await fill();
  expect(host.textContent).toContain('مفيش سعر ساري');
  expect(host.textContent).not.toContain('السعر من قائمة الأسعار');
});
