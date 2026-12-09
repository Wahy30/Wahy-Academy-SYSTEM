// ٨ ديسمبر ٢٠٢٦ — QA على الستيدج: بعد إنشاء ناجح الشاشة فضلت على الفورم بتقول «الاشتراك مقفول بعد محاولة إرسال سابقة»
// مع شريط «في تغييرات لسه ما اتحفظتش»، والاشتراك اتعمل فعلاً. السبب: `onOpen` كان بيتنادى قبل ما الحارس يعرف إن الفورم اتحفظ.
// العقد: بعد النجاح الانتقال لصفحة الاشتراك بيحصل من غير أي سؤال.
import { act, type ReactNode } from 'react';
import { chooseSearchOption } from '../../../../web/__tests__/helpers/search-select';
import { pickDay } from '../../../../web/__tests__/date-picker-helpers';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HttpError, type Me } from '../../../../web/api';
import * as client from '../client';
import { Subscriptions } from '../Subscriptions';
import { NavGuardProvider, useNavGuard } from '../../../../web/nav-guard';
import { me, subLabels } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, bookingDraftFixture as draft, createdSubscription as created, capacity, slots } from './fixtures.booking';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';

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
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك، خيار أ): المدرس واصل الحد، فسبب الاستثناء والملاحظة إجباريين قبل الإرسال.
  await set('سبب تجاوز سعة المدرس', 'temporary_coverage'); await set('اكتب سبب تجاوز حد الساعات', 'تغطية مؤقتة');
}

function Harness({ opened }: { opened: (id: string) => void }) {
  const nav = useNavGuard();
  return <Subscriptions me={actor as Me} record="new" onOpen={id => nav.ask(() => opened(id))} onCreate={vi.fn()} onTab={vi.fn()} onBack={vi.fn()} />;
}
it('إنشاء ناجح بينقل لصفحة الاشتراك من غير سؤال «تغييرات ما اتحفظتش»', async () => {
  loaders();
  vi.spyOn(client, 'subscriptionLabels').mockResolvedValue(subLabels);
  vi.spyOn(client, 'listSubscriptions').mockResolvedValue({ rows: [], next_cursor: null } as never);
  vi.spyOn(client, 'writeSubscription').mockResolvedValue({ subscription: created, capacity });
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false });
  const opened = vi.fn();
  await render(<NavGuardProvider><Harness opened={opened} /></NavGuardProvider>);
  await fill();
  await click('تأكيد إنشاء الاشتراك');
  await act(async () => { await Promise.resolve(); });
  expect(opened).toHaveBeenCalledTimes(1);
  expect(opened).toHaveBeenCalledWith(created.id);
  expect(host.textContent).not.toContain('في تغييرات لسه ما اتحفظتش');
});
