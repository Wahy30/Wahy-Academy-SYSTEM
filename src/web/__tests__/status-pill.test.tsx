// وسم الحالة الموحّد (StatusPill): النص من بره، والشكل واللون من (family, tone) — مش مربوط بنص معيّن.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { StatusPill } from '../ui/status/StatusPill';

let host: HTMLDivElement | null = null, root: Root | null = null;
const render = async (el: React.ReactElement) => {
  host ??= document.body.appendChild(document.createElement('div'));
  root ??= createRoot(host);
  await act(async () => { root!.render(el); });
  return host.querySelector('.status-pill')!;
};
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); host = null; root = null; });

describe('StatusPill', () => {
  it('النص اللي جاي من بره زي ما هو، والدرجة الموحّدة على العنصر', async () => {
    const el = await render(<StatusPill tone="success">مسددة بالكامل</StatusPill>);
    expect(el.textContent).toBe('مسددة بالكامل');
    expect(el.getAttribute('data-family')).toBeNull();
    expect(el.getAttribute('data-tone')).toBe('success');
  });
  it('«ملغاة» بتتحوّل لدرجة خطر من الخريطة الواحدة (قرار أحمد ٧ ديسمبر ٢٠٢٦)', async () => {
    const el = await render(<StatusPill tone="cancel">ملغاة</StatusPill>);
    expect(el.getAttribute('data-tone')).toBe('danger');
  });
  it('من غير درجة: الوسم الافتراضي محايد — مفيش حالة من غير درجة', async () => {
    const el = await render(<StatusPill>غير مسددة</StatusPill>);
    expect(el.getAttribute('data-tone')).toBe('neutral');
  });
  it('كل درجة ليها قاعدة لون في الـCSS، والـCSS متحمّل من الستايل الأساسي', () => {
    const css = readFileSync('src/web/ui/status/status-pill.css', 'utf8');
    for (const t of ['success', 'warning', 'danger', 'info', 'neutral']) expect(css).toContain(`data-tone=${t}`);
    // مفيش عائلات تانية في الـCSS: كل الحالات بتمر على الخمس درجات.
    expect(css).not.toContain('[data-family');
    expect(readFileSync('src/web/styles.css', 'utf8')).toContain("@import './ui/status/status-pill.css';");
  });
});
