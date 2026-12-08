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
    ['c-primary', '#0f5c4b'], ['c-primary-dark', '#004335'], ['c-nav', '#1f4038'],
    ['c-canvas', '#f8f9ff'], ['c-surface', '#ffffff'], ['c-tray', '#eff4ff'],
    ['c-border', '#e5eeff'], ['c-text-strong', '#0b1c30'], ['c-muted', '#6f7975'],
    ['c-gold', '#7d5700'], ['c-gold-container', '#fcc666'], ['c-gold-on-container', '#755100'],
    ['c-gold-soft', '#ffdeaa'], ['c-gold-line', '#f3be5f'], ['c-gold-ink', '#271900'],
    ['c-paid-text', '#0f5c4b'], ['c-paid-bg', '#c6eadf'], ['c-paid-border', '#abf1da'],
    ['c-pending-text', '#7d5700'], ['c-pending-bg', '#ffdeaa'], ['c-pending-border', '#f3be5f'],
    ['c-critical-text', '#93000a'], ['c-critical-bg', '#ffdad6'], ['c-critical-border', '#ba1a1a'],
    ['c-info-text', '#3f4945'], ['c-info-bg', '#eff4ff'], ['c-info-border', '#cbdbf5'],
    ['c-error', '#ba1a1a'], ['c-error-container', '#ffdad6'],
  ]) expect(tokens).toMatch(new RegExp(`--${k}:\\s*${v};`, 'i'));
});
// الذهبي: ٦ توكنات، كلها مسافة صفر من بالِت Sanctuary Precision (secondary/secondary-container/…).
// ده الحارس اللي بيمنع أي قيمة ذهبية تدخل من برّه البالِت — كان بيشتغل باستثناءات، بقى من غيرها.
it('كل توكنات الذهبي قيمها من البالِت الرسمي بالحرف', () => {
  for (const [k, v] of [
    ['c-gold', '#7d5700'], ['c-gold-container', '#fcc666'], ['c-gold-on-container', '#755100'],
    ['c-gold-soft', '#ffdeaa'], ['c-gold-line', '#f3be5f'], ['c-gold-ink', '#271900'],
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
  const brand = /#(004335|0f5c4b|7d5700|ffdeaa|e5eeff|ffdad6|b8892f|8a6420|0d2f28|1f4038|123b33|11634f|12644c|12705b|c49a49)/i;
  const offenders = files(root).filter((f) => !f.endsWith('tokens.css') && brand.test(readFileSync(f, 'utf8')));
  expect(offenders).toEqual([]);
});
it('semantic variables point at the tokens', () => {
  const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  for (const v of ['--brand: var(--wahy-primary)', '--gold: var(--wahy-gold)', '--gold-soft: var(--wahy-gold-light)', '--sidebar: var(--wahy-primary)', '--danger-soft: var(--wahy-error-notice)', '--info-soft: var(--wahy-surface-tint)']) expect(css).toContain(v);
});
