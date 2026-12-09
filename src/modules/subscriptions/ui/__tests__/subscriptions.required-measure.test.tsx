// قياس QA (٩ ديسمبر ٢٠٢٦، شاشة #/subscriptions/new، بيلد قديم): ٧ حقول إجبارية مقابل رسالة واحدة،
// ومفيش نجمة على ولا واحد، والزرار معطّل. التست ده بيقيس نفس التلاتة بعد العقد برقم:
// النجمة على كل إجباري · رسالة واحدة لكل خانة ناقصة · مفيش نص مكرر تحت أكتر من خانة.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Me } from '../../../../web/api';
import * as client from '../client';
import { SubscriptionForm } from '../SubscriptionForm';
import { me, subLabels } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, capacity } from './fixtures.booking';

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

const render = async (node: ReactNode) => { await act(async () => root.render(node)); };
const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => {}); };
const confirmButton = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === 'تأكيد إنشاء الاشتراك')!;

function loaders() {
  vi.spyOn(client, 'bookingFamilies').mockResolvedValue({ families: [{ id: family.id, parent_name: family.parent_name }], next_cursor: null } as never);
  vi.spyOn(client, 'bookingFamily').mockResolvedValue(family);
  vi.spyOn(client, 'bookingTeachers').mockResolvedValue([teacher]);
  vi.spyOn(client, 'bookingPackages').mockResolvedValue([pkg]);
  vi.spyOn(client, 'getBookingCapacity').mockResolvedValue(capacity);
  vi.spyOn(client, 'bookingPrice').mockResolvedValue(null);
  vi.spyOn(client, 'bookingSnapshot').mockResolvedValue({ rows: [], limitReached: false } as never);
}

it('قياس: ٧ إجباري = ٧ نجوم = ٧ رسايل، ومفيش نص مكرر، والزرار شغّال', async () => {
  loaders();
  await render(<SubscriptionForm me={me('owner') as Me} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()} />);
  await flush();

  // الزرار شغّال والفورم فاضي (كان معطّل قبل العقد، فمفيش رسالة كانت بتظهر أصلًا).
  expect(confirmButton().disabled).toBe(false);

  const required = [...host.querySelectorAll('[required], [aria-required="true"]')];
  // النجمة على كل إجباري — مش على شوية منهم. بنمشي لفوق من الخانة لحد ما نلاقي النجمة في غلافها.
  const hasStar = (el: Element) => { let n: Element | null = el; for (let i = 0; i < 6 && n; i++, n = n.parentElement) if (n.querySelector('.wahy-form-field-required')) return true; return false; };
  expect(required.filter(el => !hasStar(el)).map(el => (el as HTMLElement).id)).toEqual([]);

  await act(async () => { confirmButton().click(); });

  const summaryItems = [...host.querySelectorAll('[data-wahy-form-error-summary] li')].map(el => el.textContent?.trim() ?? '').filter(Boolean);
  // الرسايل تحت الخانات بتترسم بكلاسين حسب الكومبوننت (`field-error` و`wahy-form-field-error`) — بنجمع الاتنين.
  const inline = [...new Set([...host.querySelectorAll('.field-error, .wahy-form-field-error')].map(el => el.textContent?.trim() ?? '').filter(Boolean))];

  // الأرقام اللي بتتقال في التقرير — مربوطة ببعضها مش مكتوبة بالإيد.
  expect(required.length).toBe(7);
  expect(summaryItems.length).toBe(required.length);
  expect(inline.length).toBe(required.length);
  // خانة واحدة = رسالة واحدة، ومفيش نفس النص تحت أكتر من خانة.
  expect(new Set(summaryItems).size).toBe(summaryItems.length);
  expect(new Set(inline).size).toBe(inline.length);
  // ونفس النص اللي في الملخص هو اللي تحت الخانة (الملخص بيضيف اسم الخانة قبله).
  for (const text of inline) expect(summaryItems.some(item => item.endsWith(text))).toBe(true);
});
