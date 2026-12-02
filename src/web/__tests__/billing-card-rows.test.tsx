// QA v3 (real 390px browser): `.billing-scroll tbody tr { height: 60px }` stayed on the overdue card rows, so the 7 stacked cells overflowed a 60px grid row and overlapped the next section.
// jsdom does not lay out, so check the CSS: on mobile the card rows must reset the fixed row height.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';
const css = readFileSync(new NodeURL('../../modules/billing/ui/billing.css', import.meta.url), 'utf8');
it('mobile card rows of billing tables reset the fixed desktop row height', () => {
  const style = document.createElement('style'); style.textContent = css; document.head.append(style);
  try {
    const rules: CSSStyleRule[] = [];
    for (const r of Array.from(style.sheet!.cssRules)) {
      if (r.type !== 4) continue;
      const m = r as CSSMediaRule, match = /^\(max-width:\s*(\d+)px\)$/.exec(m.conditionText);
      if (match && 390 <= Number(match[1])) for (const x of Array.from(m.cssRules)) if (x.type === 1) rules.push(x as CSSStyleRule);
    }
    const reset = rules.filter((r) => r.selectorText.split(',').map((s) => s.trim()).includes('.billing-scroll.mobile-cards tbody tr')).at(-1);
    expect(reset?.style.getPropertyValue('height').trim()).toBe('auto');
  } finally { style.remove(); }
});
