// مرحلة D — حوار التأكيد والسبب: بديل window.confirm/window.prompt جوه الشاشة.
// اللي بيتأكد: الحوار بيرجع وعد (true/false أو النص/‏null)، والسبب إجباري قبل التأكيد،
// والإلغاء (Esc أو رجوع) بيرجّع «لأ» من غير أثر، والشاشة اللي اتقفلت مش بتسيب وعد معلّق.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useConfirm } from '../ui/dialog';
import { expectArabicControlNames } from './arabic-control-names';

let host: HTMLDivElement, root: Root;
const proto = HTMLDialogElement.prototype;
let showDescriptor: PropertyDescriptor | undefined, closeDescriptor: PropertyDescriptor | undefined;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  showDescriptor = Object.getOwnPropertyDescriptor(proto, 'showModal'); closeDescriptor = Object.getOwnPropertyDescriptor(proto, 'close');
  Object.defineProperty(proto, 'showModal', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(proto, 'close', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  if (showDescriptor) Object.defineProperty(proto, 'showModal', showDescriptor); else Reflect.deleteProperty(proto, 'showModal');
  if (closeDescriptor) Object.defineProperty(proto, 'close', closeDescriptor); else Reflect.deleteProperty(proto, 'close');
  vi.unstubAllGlobals();
});

function Harness({ answers }: { answers: unknown[] }) {
  const { ask, askReason, node } = useConfirm();
  return <>
    <button type="button" onClick={() => { void ask({ title: 'إيقاف حساب Fake User', body: 'المبيعات · هيتقفل فورًا', confirmLabel: 'إيقاف الحساب' }).then(v => answers.push(v)); }}>افتح تأكيد</button>
    <button type="button" onClick={() => { void askReason({ title: 'السماح بالتواصل', body: 'الرجوع لازم يتسجل بدليل.', label: 'دليل الرجوع', confirmLabel: 'رجوع الموافقة' }).then(v => answers.push(v)); }}>افتح سبب</button>
    {node}
  </>;
}
const button = (text: string, scope: ParentNode = host) => Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === text);
const dialog = () => host.querySelector('dialog');
const answers: unknown[] = [];

it('تأكيد: الحوار بيعرض الاسم، والتأكيد بيرجّع true ويقفل الحوار', async () => {
  answers.length = 0;
  await act(async () => root.render(<Harness answers={answers} />));
  await act(async () => button('افتح تأكيد')!.click());
  expect(dialog()).not.toBeNull();
  expect(dialog()!.hasAttribute('open')).toBe(true);
  expect(dialog()!.textContent).toContain('Fake User');
  await act(async () => button('إيقاف الحساب', dialog()!)!.click());
  await act(async () => {});
  expect(answers).toEqual([true]);
  expect(dialog()).toBeNull();
});

it('تأكيد: «رجوع» بيرجّع false، وEsc كمان بيرجّع false ويقفل', async () => {
  answers.length = 0;
  await act(async () => root.render(<Harness answers={answers} />));
  await act(async () => button('افتح تأكيد')!.click());
  await act(async () => button('رجوع', dialog()!)!.click());
  await act(async () => {});
  expect(answers).toEqual([false]);
  await act(async () => button('افتح تأكيد')!.click());
  await act(async () => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); });
  await act(async () => {});
  expect(answers).toEqual([false, false]);
  expect(dialog()).toBeNull();
});

it('السبب: التأكيد مقفول لحد ما يتكتب نص، وبعدها بيرجّع النص مقصوص', async () => {
  answers.length = 0;
  await act(async () => root.render(<Harness answers={answers} />));
  await act(async () => button('افتح سبب')!.click());
  const confirm = () => button('رجوع الموافقة', dialog()!)!;
  expect(confirm().disabled).toBe(true);
  const input = dialog()!.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '  اتصل بولي الأمر ووافق  ');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(confirm().disabled).toBe(false);
  await act(async () => confirm().click());
  await act(async () => {});
  expect(answers).toEqual(['اتصل بولي الأمر ووافق']);
  expect(dialog()).toBeNull();
});

it('السبب: «رجوع» بيرجّع null، ومفيش نص مكتوب بيتجاهل', async () => {
  answers.length = 0;
  await act(async () => root.render(<Harness answers={answers} />));
  await act(async () => button('افتح سبب')!.click());
  expectArabicControlNames(host, 1);
  await act(async () => button('رجوع', dialog()!)!.click());
  await act(async () => {});
  expect(answers).toEqual([null]);
});

it('سؤالين ورا بعض: الأول بيترجع «لأ» والثاني هو اللي بيتفتح (مفيش وعد معلّق)', async () => {
  answers.length = 0;
  await act(async () => root.render(<Harness answers={answers} />));
  await act(async () => button('افتح تأكيد')!.click());
  await act(async () => button('افتح سبب')!.click());
  await act(async () => {});
  expect(answers).toEqual([false]);
  expect(dialog()!.textContent).toContain('السماح بالتواصل');
});

it('لو الشاشة اتقفلت والسؤال مفتوح، الوعد بيرجع «لأ» بدل ما يفضل معلّق', async () => {
  answers.length = 0;
  await act(async () => root.render(<Harness answers={answers} />));
  await act(async () => button('افتح تأكيد')!.click());
  await act(async () => root.unmount());
  await act(async () => {});
  expect(answers).toEqual([false]);
  root = createRoot(host); // للتنظيف في afterEach
});
