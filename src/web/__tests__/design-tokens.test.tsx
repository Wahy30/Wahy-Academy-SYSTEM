// ألوان Stitch (أحمد، 30 نوفمبر 2026): مكان واحد للألوان — tokens.css. باقي ملفات الـ CSS مبتكتبش ألوان الهوية بإيدها.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { URL as NodeURL, fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new NodeURL('../../', import.meta.url));
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.css') ? [p] : []; });
const tokens = readFileSync(new NodeURL('../tokens.css', import.meta.url), 'utf8');

it('tokens.css is the single source of the Sanctuary Precision palette', () => {
  for (const [k, v] of [
    ['c-primary', '#0f5c4b'], ['c-primary-dark', '#004335'], ['c-nav', '#0d2f28'],
    ['c-canvas', '#f8fafc'], ['c-surface', '#ffffff'], ['c-tray', '#f1f5f9'],
    ['c-border', '#e2e8f0'], ['c-text-strong', '#0f172a'], ['c-muted', '#64748b'],
    ['c-gold', '#7d5700'], ['c-gold-container', '#fcc666'], ['c-gold-on-container', '#755100'],
    ['c-gold-soft', '#ffdeaa'], ['c-gold-line', '#f3be5f'], ['c-gold-ink', '#271900'],
    ['c-paid-text', '#065f46'], ['c-paid-bg', '#ecfdf5'], ['c-paid-border', '#a7f3d0'],
    ['c-pending-text', '#92400e'], ['c-pending-bg', '#fffbeb'], ['c-pending-border', '#fde68a'],
    ['c-critical-text', '#991b1b'], ['c-critical-bg', '#fef2f2'], ['c-critical-border', '#fecaca'],
    ['c-info-text', '#1e40af'], ['c-info-bg', '#eff6ff'], ['c-info-border', '#bfdbfe'],
    ['c-error', '#ba1a1a'], ['c-error-container', '#ffdad6'],
  ]) expect(tokens).toMatch(new RegExp(`--${k}:\\s*${v};`, 'i'));
});
it('the six old --wahy-* names are aliases, not literal colors', () => {
  for (const k of ['primary', 'container', 'gold', 'gold-light', 'surface-tint', 'error-notice'])
    expect(tokens).toMatch(new RegExp(`--wahy-${k}:\\s*var\\(--c-`, 'i'));
});
it('main.tsx loads tokens before styles', () => {
  const main = readFileSync(new NodeURL('../main.tsx', import.meta.url), 'utf8');
  expect(main.indexOf("./tokens.css")).toBeGreaterThan(-1);
  expect(main.indexOf("./tokens.css")).toBeLessThan(main.indexOf("./styles.css"));
});
it('no other CSS file hard-codes a brand color (old or new)', () => {
  const brand = /#(004335|0f5c4b|7d5700|ffdeaa|e5eeff|ffdad6|b8892f|8a6420|0d2f28|123b33|11634f|12644c|12705b|c49a49)/i;
  const offenders = files(root).filter((f) => !f.endsWith('tokens.css') && brand.test(readFileSync(f, 'utf8')));
  expect(offenders).toEqual([]);
});
it('semantic variables point at the tokens', () => {
  const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  for (const v of ['--brand: var(--wahy-primary)', '--gold: var(--wahy-gold)', '--gold-soft: var(--wahy-gold-light)', '--sidebar: var(--wahy-primary)', '--danger-soft: var(--wahy-error-notice)', '--info-soft: var(--wahy-surface-tint)']) expect(css).toContain(v);
});
