// بالِت الفاتورة المطبوعة مقفول: الورقة بتوصل لأهل، فممنوع لون فيها يتغيّر.
// لو حد عدّل قيمة في tokens.css، التست ده بيفشل ويقول أي توكن اتغيّر.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const FROZEN: Record<string, string> = {
  '--c-print-brand': '#004335',
  '--c-print-ink-strong': '#172b26',
  '--c-print-ink': '#374151',
  '--c-print-label': '#5a6b66',
  '--c-print-paper': '#ffffff',
  '--c-print-note-bg': '#f3f4f6',
  '--c-print-paid-bg': '#e6f3ee',
  '--c-print-alert': '#b42318',
  '--c-print-gold-ink': '#f1d9a0',
  '--c-print-hairline': '#e3e8e6',
  '--c-print-rule': '#b8892f',
};

const css = readFileSync(new NodeURL('../tokens.css', import.meta.url), 'utf8');
const declared = new Map<string, string>();
for (const m of css.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) declared.set(m[1], m[2].trim().toLowerCase());

it('the printed invoice palette keeps its exact colours', () => {
  for (const [name, value] of Object.entries(FROZEN)) expect(declared.get(name), name).toBe(value);
});

it('has no print token outside the frozen palette', () => {
  for (const name of declared.keys()) if (name.startsWith('--c-print-')) expect(FROZEN[name], `${name} مش في البالِت المقفول`).toBeDefined();
});
