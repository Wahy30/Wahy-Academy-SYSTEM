// مرحلة D — حالات الانتظار المشتركة: الزر بيقول «بيتنفّذ…» وقت الشغل، والسكلتون صفوف قابلة للاستخدام لوحدها.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LoadingState } from '../ui/components';
import { Pending, SkeletonRows } from '../ui/pending';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async (node: ReactNode) => { await act(async () => root.render(node)); };
const button = () => host.querySelector('button')!;

it('Pending: الاسم العادي وقت السكون، و«بيتنفّذ…» وقت الشغل — نفس الزر ونفس المكان', async () => {
  await render(<button type="button" disabled={false}><Pending busy={false}>حفظ المسودة</Pending></button>);
  const idle = button();
  expect(idle.textContent).toBe('حفظ المسودة');
  expect(host.querySelector('[data-pending]')).toBeNull();
  await render(<button type="button" disabled><Pending busy>حفظ المسودة</Pending></button>);
  expect(button()).toBe(idle);
  expect(button().textContent).toBe('بيتنفّذ…');
  expect(host.querySelector('[data-pending="true"]')).not.toBeNull();
});

it('Pending: نص الانتظار قابل للتغيير من الشاشة، والأطفال مش بيتحسبوا وقت الشغل', async () => {
  await render(<button type="button"><Pending busy busyLabel="بنحفظ على السيرفر…">حفظ</Pending></button>);
  expect(button().textContent).toBe('بنحفظ على السيرفر…');
});

it('SkeletonRows: ٦ صفوف افتراضيًا، وعدد مخصص، ومفيش صفر ولا كسور', async () => {
  await render(<SkeletonRows />);
  expect(host.querySelectorAll('.skeleton-row')).toHaveLength(6);
  expect(host.querySelector('.skeleton')!.getAttribute('aria-hidden')).toBe('true');
  await render(<SkeletonRows rows={3} />);
  expect(host.querySelectorAll('.skeleton-row')).toHaveLength(3);
  await render(<SkeletonRows rows={0} />);
  expect(host.querySelectorAll('.skeleton-row')).toHaveLength(1);
  await render(<SkeletonRows rows={-5} />);
  expect(host.querySelectorAll('.skeleton-row')).toHaveLength(1);
  await render(<SkeletonRows rows={2.9} />);
  expect(host.querySelectorAll('.skeleton-row')).toHaveLength(2);
  await render(<SkeletonRows rows={Number.NaN} />);
  expect(host.querySelectorAll('.skeleton-row')).toHaveLength(1);
});

it('LoadingState لسه بنفس الشكل: نص حالة واحد + سكلتون مخفي عن قارئ الشاشة', async () => {
  await render(<LoadingState />);
  const status = host.querySelector('[role="status"]')!;
  expect(status.textContent).toBe('جارٍ التحميل…');
  expect(host.querySelectorAll('.skeleton-row')).toHaveLength(6);
  expect(host.querySelector('.skeleton')!.getAttribute('aria-hidden')).toBe('true');
  expect(host.textContent).toBe('جارٍ التحميل…');
});
