// شريط الحالة المايل المشترك (StateRibbon): عرض بس — النص والدرجة من بره، والمقاس بطول النص.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { StateRibbon, ribbonSize, RIBBON_TONES } from '../ui/ribbon/StateRibbon';

let host: HTMLDivElement | null = null, root: Root | null = null;
const render = async (el: React.ReactElement) => {
  host ??= document.body.appendChild(document.createElement('div'));
  root ??= createRoot(host);
  await act(async () => { root!.render(el); });
  return host.querySelector('.state-ribbon')!;
};
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); host = null; root = null; });

describe('StateRibbon', () => {
  it('النص والدرجة زي ما اتبعتوا، والوصف لقارئ الشاشة فيه العنوان والنص', async () => {
    const el = await render(<StateRibbon text="مسددة بالكامل" tone="success" />);
    expect(el.textContent).toBe('مسددة بالكامل');
    expect(el.getAttribute('data-tone')).toBe('success');
    expect(el.getAttribute('role')).toBe('note');
    expect(el.getAttribute('aria-label')).toBe('حالة الدفع: مسددة بالكامل');
  });

  it('العنوان قابل للتغيير لأي سجل تاني', async () => {
    const el = await render(<StateRibbon text="دفعة معكوسة" tone="danger" label="حالة الدفعة" />);
    expect(el.getAttribute('aria-label')).toBe('حالة الدفعة: دفعة معكوسة');
  });

  it('المقاس بطول النص: أطول نص بياخد أكبر ركن', () => {
    expect(ribbonSize('ملغاة')).toBe('sm');
    expect(ribbonSize('مسددة بالكامل')).toBe('md');
    expect(ribbonSize('مسددة جزئيًا بإشعار دائن')).toBe('lg');
  });

  it('كل درجة ليها لون في الـCSS، والـCSS متحمّل من الستايل الأساسي', () => {
    const css = readFileSync('src/web/ui/ribbon/state-ribbon.css', 'utf8');
    for (const t of RIBBON_TONES) expect(css).toContain(`[data-tone=${t}]`);
    expect(readFileSync('src/web/styles.css', 'utf8')).toContain("@import './ui/ribbon/state-ribbon.css';");
  });
});
