// قرار المالك ٨ ديسمبر ٢٠٢٦: الموجات ميكانيكية وبصفر فرق بصري.
// `shape="legacy"` = الكومبوننت بيملك السلوك، والشكل لسه من كلاس الشاشة (مفيش .wahy-action*).
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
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

it('shape=legacy: الكلاس القديم بيفضل، ومفيش كلاس .wahy-action، والوسم data-shape موجود', async () => {
  await mount(async () => { const { ActionButton } = await import('../ui/actions/ActionButton');
    return <ActionButton shape="legacy" action={{ visible: true, allowed: true }} label="تأكيد" className="billing-secondary" onClick={() => {}} />; });
  const b = host.querySelector('button')!;
  expect(b.className).toContain('billing-secondary');
  expect(b.className).toContain('wahy-action-legacy');
  expect(b.className).not.toContain('wahy-action ');
  expect(b.className).not.toContain('wahy-action-secondary');
  expect(b.getAttribute('data-shape')).toBe('legacy');
  expect(b.getAttribute('data-tone')).toBe('secondary');
});

it('shape=legacy + reasonVisible=false: السبب في الـARIA بس، مفيش سطر ظاهر', async () => {
  await mount(async () => { const { ActionButton } = await import('../ui/actions/ActionButton');
    return <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: false, reason: 'الكتابة للمالك بس' }} label="حفظ" onClick={() => {}} />; });
  const b = host.querySelector('button')!;
  expect(b.disabled).toBe(true);
  expect(b.getAttribute('title')).toBe('الكتابة للمالك بس');
  const described = b.getAttribute('aria-describedby')!;
  expect(described).toBeTruthy();
  expect(host.querySelector('.disabled-reason')).toBeNull();
  expect(host.querySelector(`[id="${described}"]`)?.className).toContain('visually-hidden');
});

it('بدون shape: السلوك القديم ما اتغيّرش — كلاسات .wahy-action* زي ما هي', async () => {
  await mount(async () => { const { ActionButton } = await import('../ui/actions/ActionButton');
    return <ActionButton action={{ visible: true, allowed: true }} label="حفظ" tone="primary" onClick={() => {}} />; });
  const b = host.querySelector('button')!;
  expect(b.className).toContain('wahy-action');
  expect(b.className).toContain('wahy-action-primary');
  expect(b.getAttribute('data-shape')).toBeNull();
});

it('actions.css: الـlegacy marker موجود ومفيش عليه تنسيق', () => {
  const css = readFileSync(new NodeURL('../ui/actions/actions.css', import.meta.url), 'utf8');
  expect(css).toContain('.wahy-action-legacy');
  expect(css).toContain('شرط الشيل');
  // الغلاف لازم يختفي من التخطيط في legacy، وإلا الزرار بيتحوّل من عنصر شبكة لعنصر جوه span (مقيس: PSNR 21.7 و34.5).
  expect(css).toContain('.reasoned-button:has(> .wahy-action-legacy) { display: contents; }');
});
