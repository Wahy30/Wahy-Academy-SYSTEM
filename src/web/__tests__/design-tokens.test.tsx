// ألوان Stitch (أحمد، ٣٠ نوفمبر ٢٠٢٦): مكان واحد للألوان — tokens.css. باقي ملفات الـ CSS مبتكتبش ألوان الهوية بإيدها.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { URL as NodeURL, fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new NodeURL('../../', import.meta.url));
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.css') ? [p] : []; });
const tokens = readFileSync(new NodeURL('../tokens.css', import.meta.url), 'utf8');

it('tokens.css has the six Stitch colors', () => {
  for (const [k, v] of [['primary', '#004335'], ['container', '#0f5c4b'], ['gold', '#7d5700'], ['gold-light', '#ffdeaa'], ['surface-tint', '#e5eeff'], ['error-notice', '#ffdad6']])
    expect(tokens).toMatch(new RegExp(`--wahy-${k}:\\s*${v};`, 'i'));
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
