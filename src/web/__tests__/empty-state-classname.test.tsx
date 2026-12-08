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
  await mount(async () => { const { EmptyState } = await import('../ui/components');
    return <><EmptyState message="مفيش بيانات" /><EmptyState className="" message="مفيش قيود معروضة." /></>; });
  const [a, b] = [...host.querySelectorAll('p')];
  expect(a.className, 'الافتراضي لازم يفضل hint — كل الشاشات اللي بتستدعيه بلا صنف بتعتمد عليه').toBe('hint');
  expect(a.getAttribute('role')).toBe('status');
  expect(b.className, 'الصنف الفاضي لازم يفضل فاضي — الحالة الأصلية كانت <p> بلا صنف').toBe('');
  expect(b.getAttribute('role')).toBe('status');
  expect(b.textContent).toBe('مفيش قيود معروضة.');
});

it('EmptyState: صنف تاني بيتمرّر زي ما هو (reports-note)', async () => {
  await mount(async () => { const { EmptyState } = await import('../ui/components');
    return <EmptyState className="reports-note" message="مفيش صرف في الفترة دي." />; });
  const p = host.querySelector('p')!;
  expect(p.className).toBe('reports-note');
  expect(p.getAttribute('role')).toBe('status');
});

// الحالات اللي كانت inline (جوه خلية جدول أو جوه نص): الوسم لازم يفضل زي ما هو، مش `<p>`.
it('EmptyState: as="span" بيرسم span مش p', async () => {
  await mount(async () => { const { EmptyState } = await import('../ui/components');
    return <EmptyState as="span" className="muted" message="مفيش موعد جاي" />; });
  const el = host.firstElementChild!;
  expect(el.tagName).toBe('SPAN');
  expect(el.className).toBe('muted');
  expect(el.getAttribute('role')).toBe('status');
});

// LoadingState: الوضع الافتراضي بيرسم هيكل عظمي، و`variant="text"` بيرسم السطر بس بنفس الوسم والصنف.
it('LoadingState: skeleton افتراضيًا، وtext بيرسم السطر بس', async () => {
  await mount(async () => { const { LoadingState } = await import('../ui/components');
    return <><LoadingState /><LoadingState variant="text" as="main" label="جارٍ التحميل…" /></>; });
  const skeleton = host.querySelector('.loading-state')!;
  expect(skeleton, 'الافتراضي لازم يفضل هيكل عظمي — ٩٤ موقع بيعتمد عليه').not.toBeNull();
  expect(skeleton.querySelector('[role="status"]')!.textContent).toBe('جارٍ التحميل…');
  const main = host.querySelector('main')!;
  expect(main.tagName).toBe('MAIN');
  expect(main.getAttribute('role')).toBe('status');
  expect(main.textContent).toBe('جارٍ التحميل…');
  expect(host.querySelectorAll('.loading-state')).toHaveLength(1);
});
