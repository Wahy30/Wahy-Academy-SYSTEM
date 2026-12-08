// قرار المالك ٨ ديسمبر ٢٠٢٦: كومبوننت واحد للزرار واللينك — الوسم بيتحدد من وجود `href`،
// والصنف السياقي بيتـمرّر عبر `className` عشان الشكل ميتغيّرش.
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

it('من غير href بيرندر <button> بصنف link', async () => {
  await mount(async () => { const { LinkButton } = await import('../ui/actions');
    return <LinkButton onClick={() => {}}>فتح</LinkButton>; });
  const el = host.firstElementChild as HTMLElement;
  expect(el.tagName).toBe('BUTTON');
  expect(el.className).toBe('link');
  expect(el.getAttribute('type')).toBe('button');
});

it('بـhref بيرندر <a> بنفس الصنف — الوسم هو اللي بيتغيّر بس', async () => {
  await mount(async () => { const { LinkButton } = await import('../ui/actions');
    return <LinkButton href="/invoices/1" className="billing-invoice-link">الفاتورة</LinkButton>; });
  const el = host.firstElementChild as HTMLElement;
  expect(el.tagName).toBe('A');
  expect(el.getAttribute('href')).toBe('/invoices/1');
  expect(el.className).toBe('link billing-invoice-link');
});

it('الأصناف السياقية والخصائص بتوصل زي ما هي', async () => {
  await mount(async () => { const { LinkButton } = await import('../ui/actions');
    return <LinkButton className="row-link" disabled title="عرض الفاتورة" aria-label="عرض" aria-pressed data-id={7}>عرض</LinkButton>; });
  const el = host.firstElementChild as HTMLElement;
  expect(el.className).toBe('link row-link');
  expect(el.hasAttribute('disabled')).toBe(true);
  expect(el.getAttribute('title')).toBe('عرض الفاتورة');
  expect(el.getAttribute('aria-label')).toBe('عرض');
  expect(el.getAttribute('aria-pressed')).toBe('true');
  expect(el.getAttribute('data-id')).toBe('7');
});

it('type="submit" بيتحفظ لما الشاشة تطلبه', async () => {
  await mount(async () => { const { LinkButton } = await import('../ui/actions');
    return <LinkButton type="submit">حفظ</LinkButton>; });
  expect((host.firstElementChild as HTMLElement).getAttribute('type')).toBe('submit');
});
