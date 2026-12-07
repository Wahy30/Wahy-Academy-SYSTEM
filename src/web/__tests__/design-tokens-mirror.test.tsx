// مرآة الألوان: src/web/design-tokens.ts لازم يطابق src/web/tokens.css توكن بتوكن.
// الكانفس مش بيقبل var()، فالصورة المطبوعة بتاخد القيم من الملف ده — ولو اتنين منهم اختلفوا،
// الفاتورة المطبوعة هتطلع بلون غير اللي على الشاشة. التست ده بيمنع ده.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';
import { TOKENS } from '../design-tokens';

const css = readFileSync(new NodeURL('../tokens.css', import.meta.url), 'utf8');
const declared = new Map<string, string>();
for (const match of css.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) declared.set(match[1], match[2].trim());

/** --c-primary-dark → primaryDark · --wahy-gold → wahyGold */
const camel = (name: string) => name.replace(/^--/, '').replace(/^c-/, '').replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** الألوان بس: أي توكن قيمته لون فعلي (مش مقاس ولا ظل ولا alias). */
const colourTokens = [...declared].filter(([name, value]) => /^--c-/.test(name) && /^(#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\()/.test(value));
const aliasTokens = [...declared].filter(([name, value]) => /^--wahy-/.test(name) && /^var\(--c-/.test(value));

it('every colour token has a mirror entry with the same value', () => {
  for (const [name, value] of colourTokens) {
    const key = camel(name) as keyof typeof TOKENS;
    expect(TOKENS[key], `${name} مش موجود في design-tokens.ts`).toBeDefined();
    expect(TOKENS[key], name).toBe(value);
  }
});

it('old --wahy-* aliases mirror the token they point at', () => {
  for (const [name, value] of aliasTokens) {
    const target = value.replace(/^var\((--[a-z0-9-]+)\)$/, '$1');
    expect(TOKENS[camel(name) as keyof typeof TOKENS], name).toBe(declared.get(target));
  }
});

it('the mirror has no entry that tokens.css does not declare', () => {
  const known = new Set([...colourTokens, ...aliasTokens].map(([name]) => camel(name)));
  for (const key of Object.keys(TOKENS)) expect(known.has(key), `${key} في design-tokens.ts ومش في tokens.css`).toBe(true);
});
