// إطار الصفحة اللازق: الكومبوننت بيعلن احتياجه، والشل بيرسم السمة. مفيش قاعدة شاشة على main.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FormSheet, FormViewLayout } from '../form';
import { resetFlushChromeForTests, useFlushChrome } from '../form/pageChrome';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); resetFlushChromeForTests(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); resetFlushChromeForTests(); host.remove(); vi.unstubAllGlobals(); });
const render = async (node: ReactNode) => { await act(async () => root.render(node)); };

/** شل مصغّر: بيرسم السمة على main و .content زي App.tsx. */
function Harness({ children }: { children: ReactNode }) {
  const flush = useFlushChrome();
  return <div className="content" data-chrome={flush ? 'flush' : undefined}><main data-chrome={flush ? 'flush' : undefined}>{children}</main></div>;
}
const chrome = () => ({
  main: host.querySelector('main')!.getAttribute('data-chrome'),
  content: host.querySelector('.content')!.getAttribute('data-chrome'),
});

it('شاشة السجل بتطلب الإطار اللازق والشل بيرسمه على main و .content', async () => {
  await render(<Harness><p>قايمة</p></Harness>);
  expect(chrome()).toEqual({ main: null, content: null });

  await render(<Harness><FormViewLayout record><FormSheet>سجل</FormSheet></FormViewLayout></Harness>);
  expect(chrome()).toEqual({ main: 'flush', content: 'flush' });

  await render(<Harness><p>قايمة</p></Harness>);
  expect(chrome()).toEqual({ main: null, content: null });
});

it('شريط الحالة أو الشاتر لوحدهم بيعملوا شاشة سجل، وفورم عادي من غيرهم مابيطلبش الإطار', async () => {
  await render(<Harness><FormViewLayout statusbar={<div>حالة</div>}><FormSheet>سجل</FormSheet></FormViewLayout></Harness>);
  expect(chrome().main).toBe('flush');

  await render(<Harness><FormViewLayout><FormSheet>فورم جديد</FormSheet></FormViewLayout></Harness>);
  expect(chrome().main).toBe(null);
});

it('أكتر من شاشة سجل مركّبة مع بعض بتتشال واحدة واحدة', async () => {
  await render(<Harness><FormViewLayout record><FormSheet>أول</FormSheet></FormViewLayout><FormViewLayout record><FormSheet>تاني</FormSheet></FormViewLayout></Harness>);
  expect(chrome().main).toBe('flush');
  await render(<Harness><FormViewLayout record><FormSheet>أول</FormSheet></FormViewLayout></Harness>);
  expect(chrome().main).toBe('flush');
  await render(<Harness><p>خلص</p></Harness>);
  expect(chrome().main).toBe(null);
});
