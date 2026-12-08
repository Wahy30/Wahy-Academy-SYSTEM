import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { RadioField } from '../form/RadioField';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const opts = [{ value: 'event_date', label: 'بتاريخ الحدث' }, { value: 'first_conversation', label: 'بتاريخ أول محادثة' }];

describe('RadioField — الحقل المشترك للراديو', () => {
  it('الليبل ملك FormField: المجموعة بتتسمّى بيه، والنجمة بتظهر مع required', () => {
    act(() => root.render(<RadioField label="طريقة الحساب" name="basis" value="event_date" options={opts} onChange={() => {}} required />));
    const group = host.querySelector<HTMLElement>('[role=group]')!;
    const labelId = group.getAttribute('aria-labelledby')!;
    expect(host.querySelector('#' + labelId)?.textContent).toContain('طريقة الحساب');
    expect(host.querySelector('.wahy-form-field-required')?.textContent).toBe('\u00a0*');
  });
  it('سبب التعطيل بيتقال وبيتوصل بكل راديوهات المجموعة، والمجموعة معطّلة', () => {
    act(() => root.render(<RadioField label="طريقة الحساب" name="basis" value="event_date" options={opts} onChange={() => {}} reason="مقفولة: التقرير ده بيحسب بتاريخ الحدث بس." disabled />));
    const wrap = host.querySelector<HTMLElement>('.wahy-radio-field')!;
    expect(wrap.hasAttribute('data-disabled')).toBe(true);
    const radios = [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(radios).toHaveLength(2);
    for (const r of radios) {
      expect(r.disabled).toBe(true);
      const ids = r.getAttribute('aria-describedby')!.split(' ');
      expect(host.querySelector('#' + ids[0])?.textContent).toBe('مقفولة: التقرير ده بيحسب بتاريخ الحدث بس.');
      expect(r.getAttribute('title')).toBeNull();
    }
    // سبب واحد معروض مرة واحدة، مش مكرر مع كل خيار.
    expect(host.querySelectorAll('.wahy-radio-field-reason')).toHaveLength(1);
  });
  it('help و error بيتولاهم FormField على المجموعة', () => {
    act(() => root.render(<RadioField label="طريقة الحساب" name="basis" value="" options={opts} onChange={() => {}} help="بيغيّر أساس المقارنة." error="اختار طريقة." />));
    const group = host.querySelector<HTMLElement>('[role=group]')!;
    const ids = group.getAttribute('aria-describedby')!.split(' ');
    expect(ids.map((i) => host.querySelector('#' + i)?.textContent)).toEqual(['بيغيّر أساس المقارنة.', 'اختار طريقة.']);
  });
  it('الضغط بيبلّغ بقيمة الخيار، والليبل ملفوف حوالين الحقل، والمجموعة واحدة', () => {
    const seen: string[] = [];
    act(() => root.render(<RadioField label="طريقة الحساب" name="basis" value="event_date" options={opts} onChange={(v) => seen.push(v)} />));
    const radios = [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(radios.map((r) => r.name)).toEqual(['basis', 'basis']);
    expect(radios.map((r) => r.checked)).toEqual([true, false]);
    for (const r of radios) expect(r.closest('label')?.querySelector('input')).toBe(r);
    act(() => radios[1].click());
    expect(seen).toEqual(['first_conversation']);
  });
  it('هدف اللمس ٤٤px على اللمس بس، ومفيش قاعدة تانية بتنافسها، ومفيش لون أو font-size بإيد', () => {
    const css = readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8');
    // التعليقات بتتشال قبل المطابقة: الكلمة نفسها بتظهر في تعليق الكتلة، وده بيخلي التست يكدب.
    const block = css.slice(css.indexOf('/* حقل الراديو المشترك'), css.indexOf('.wahy-radio-field[data-disabled]')).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(block).toMatch(/\.wahy-radio-field-label \{[^}]*min-block-size: 32px/);
    expect(block).toMatch(/@media \(pointer: coarse\) \{\s*\.wahy-radio-field-label \{ min-block-size: 44px; min-inline-size: 44px; \}/);
    expect(block.match(/min-block-size:\s*[^;]+/g)).toEqual(['min-block-size: 32px', 'min-block-size: 44px', 'min-block-size: auto']);
    expect(block).not.toMatch(/font-size/);
    // `accent-color: var(--brand)` توكين زي CheckField — ممنوع اللون المكتوب بإيد.
    expect(block).not.toMatch(/(?<!accent-)color\s*:/);
  });
});
