// حارس شكل الكنترول بانل (قرار أحمد ٨ ديسمبر ٢٠٢٦، ١٢:٥٧): الصف الواحد `"actions search navigation"`
// بالترتيب ده هو الشكل النهائي. أي باتش بيرجّعه صفّين أو بيعيد ترتيب المناطق بيفشل هنا قبل النشر.
// ملاحظة قياس: jsdom مابيعملش layout (كل `getBoundingClientRect` بيرجع أصفار)، فالحارس بيثبّت
// **مصدر الحقيقة** اللي بيحدد الصفوف: `grid-template-areas` + ترتيب العناصر في الـDOM + ربط كل عنصر بمنطقته.
// قياس الـ`top` بالبكسل بيتعمل على الحيّ بعد كل نشرة (سجل النشر)، مش هنا.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { ControlPanel } from '../shell/ControlPanel';

const css = readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');

/** نص أي بلوك CSS بالـ at-rule والـ selector بتاعه (أول تطابق). */
function block(source: string, selector: string, atRule?: string): string {
  const scope = atRule ? source.slice(source.indexOf(atRule)) : source;
  expect(atRule ? scope.includes(atRule) : true, atRule ?? selector).toBe(true);
  const start = scope.indexOf(selector);
  expect(start, `${selector}${atRule ? ' داخل ' + atRule : ''}`).toBeGreaterThan(-1);
  const open = scope.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < scope.length; i += 1) {
    if (scope[i] === '{') depth += 1;
    if (scope[i] === '}') { depth -= 1; if (depth === 0) return scope.slice(open + 1, i); }
  }
  throw new Error('بلوك مش مقفول: ' + selector);
}

/** قيمة خاصية من نص بلوك. */
const decl = (body: string, property: string): string | null => {
  const m = body.match(new RegExp('(?:^|;|\\n)\\s*' + property + '\\s*:\\s*([^;]+);'));
  return m ? m[1].trim() : null;
};

/** مناطق الـgrid كقايمة صفوف، كل صف قايمة أسماء. */
const rows = (value: string): string[][] =>
  [...value.matchAll(/"([^"]+)"/g)].map(m => m[1].trim().split(/\s+/));

const MAIN = '.wahy-odoo-panel .o_control_panel_main';

describe('control panel — one grid row is the accepted shape', () => {
  it('wide screens (>=1200) are exactly one row: "actions search navigation"', () => {
    const wide = block(css, MAIN, '@container (min-width: 1200px)');
    const areas = decl(wide, 'grid-template-areas');
    expect(areas, 'المناطق على ١٢٠٠+').toBeTruthy();
    const grid = rows(areas!);
    expect(grid, 'عدد صفوف الشبكة على ١٢٠٠+').toHaveLength(1);
    expect(grid[0], 'ترتيب المناطق على ١٢٠٠+').toEqual(['actions', 'search', 'navigation']);
  });

  it('the base rule stacks the three areas in the same order (mobile/one column)', () => {
    const base = block(css, MAIN);
    const grid = rows(decl(base, 'grid-template-areas')!);
    expect(grid.map(r => r.join(' ')), 'الترتيب الرأسي').toEqual(['actions', 'search', 'navigation']);
  });

  it('each area is bound to its own element, and the toggle lives in the list bar', () => {
    for (const [area, selector] of [
      ['actions', '.o_control_panel_breadcrumbs'],
      ['search', '.o_control_panel_actions'],
      ['navigation', '.o_control_panel_navigation'],
    ] as const) {
      expect(block(css, `.wahy-odoo-panel ${selector}`), selector).toContain(`grid-area: ${area}`);
    }
    expect(block(css, '.wahy-odoo-panel .control-panel-listbar')).toContain('display: flex');
  });

  describe('rendered DOM keeps the area order', () => {
    let host: HTMLDivElement, root: Root;
    beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
    afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

    it('breadcrumbs → search → navigation, in that order, all inside one main grid', async () => {
      await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
        search: { label: 'بحث برقم الفاتورة', value: '', onChange: () => {} },
        view: { mode: 'list', onChange: () => {} },
        pager: { from: 1, to: 30, total: 90, canPrev: false, canNext: true, onPrev: () => {}, onNext: () => {} },
      }} />));
      await vi.waitFor(() => { expect(host.querySelector('.wahy-odoo-panel .o_control_panel_main')).not.toBeNull(); });
      const main = host.querySelector('.wahy-odoo-panel .o_control_panel_main')!;
      const order = [...main.children].map(el => (el.className || '').toString().split(' ')[0]);
      expect(order.slice(0, 3), 'ترتيب أبناء الشبكة في الـDOM').toEqual([
        'o_control_panel_breadcrumbs', 'o_control_panel_actions', 'o_control_panel_navigation',
      ]);
      const bar = main.querySelector('.control-panel-listbar');
      expect(bar, 'شريط القايمة جوه منطقة التنقل').not.toBeNull();
      expect(bar!.querySelector('.control-panel-pager'), 'الندّافة جوه الشريط').not.toBeNull();
      expect(bar!.querySelector('.o_cp_switch_buttons'), 'مفتاح العرض مش جزء من شريط الترقيم').toBeNull();
      expect(main.querySelector('.o_control_panel_navigation .o_cp_switch_buttons'), 'مفتاح العرض في خانة التنقل الأصلية').not.toBeNull();
    });
  });
});
