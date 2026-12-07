// وسم الحالة الموحّد (StatusPill): النص من بره، والشكل واللون من (family, tone) — مش مربوط بنص معيّن.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { StatusPill } from '../status/StatusPill';

let host: HTMLDivElement | null = null, root: Root | null = null;
const render = async (el: React.ReactElement) => {
  host ??= document.body.appendChild(document.createElement('div'));
  root ??= createRoot(host);
  await act(async () => { root!.render(el); });
  return host.querySelector('.status-pill')!;
};
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); host = null; root = null; });

describe('StatusPill', () => {
  it('النص اللي جاي من بره زي ما هو، والعائلة والتون على العنصر', async () => {
    const el = await render(<StatusPill tone="success">مسددة بالكامل</StatusPill>);
    expect(el.textContent).toBe('مسددة بالكامل');
    expect(el.getAttribute('data-family')).toBe('settlement');
    expect(el.getAttribute('data-tone')).toBe('success');
  });
  it('حالة المستند بتاخد عائلة document، والملغاة cancel', async () => {
    const el = await render(<StatusPill tone="cancel">ملغاة</StatusPill>);
    expect(el.getAttribute('data-family')).toBe('document');
    expect(el.getAttribute('data-tone')).toBe('cancel');
  });
  it('من غير درجة: الوسم الافتراضي ومفيش data-tone', async () => {
    const el = await render(<StatusPill>غير مسددة</StatusPill>);
    expect(el.hasAttribute('data-tone')).toBe(false);
    expect(el.getAttribute('data-family')).toBe('settlement');
  });
  it('كل درجة ليها قاعدة لون في الـCSS، والـCSS متحمّل من الستايل الأساسي', () => {
    const css = readFileSync('src/web/status/status-pill.css', 'utf8');
    for (const t of ['success', 'success-soft', 'info', 'danger', 'draft', 'posted', 'cancel']) expect(css).toContain(`data-tone=${t}`);
    expect(readFileSync('src/web/styles.css', 'utf8')).toContain("@import './status/status-pill.css';");
  });
});
