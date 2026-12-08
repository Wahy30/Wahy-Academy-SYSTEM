// قرار المالك ٨ ديسمبر ٢٠٢٦: توحيد حالة الفراغ على EmptyState من غير ما الشكل يتغير.
// الشاشات اللي بتكتب الحالة بلا صنف أو بصنف تاني (زي .reports-note) بتمرّر `className` صريح،
// فالمتحوّل بيرسم نفس الوسم بنفس الصنف — واللي بيتغيّر هو `role="status"` اللي كان ناقص.
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

let host: HTMLDivElement, root: Root;
async function mount(node: () => Promise<ReactElement>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const el = await node(); await act(async () => { root.render(el); });
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); });

it('EmptyState: الصنف الافتراضي hint، والصنف الفاضي بيفضل فاضي', async () => {
  await mount(async () => { const { EmptyState } = await import('../components');
    return <><EmptyState message="مفيش بيانات" /><EmptyState className="" message="مفيش قيود معروضة." /></>; });
  const [a, b] = [...host.querySelectorAll('p')];
  expect(a.className, 'الافتراضي لازم يفضل hint — كل الشاشات اللي بتستدعيه بلا صنف بتعتمد عليه').toBe('hint');
  expect(a.getAttribute('role')).toBe('status');
  expect(b.className, 'الصنف الفاضي لازم يفضل فاضي — الحالة الأصلية كانت <p> بلا صنف').toBe('');
  expect(b.getAttribute('role')).toBe('status');
  expect(b.textContent).toBe('مفيش قيود معروضة.');
});

it('EmptyState: صنف تاني بيتمرّر زي ما هو (reports-note)', async () => {
  await mount(async () => { const { EmptyState } = await import('../components');
    return <EmptyState className="reports-note" message="مفيش صرف في الفترة دي." />; });
  const p = host.querySelector('p')!;
  expect(p.className).toBe('reports-note');
  expect(p.getAttribute('role')).toBe('status');
});
