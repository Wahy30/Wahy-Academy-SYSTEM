import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { CheckField } from '../form/CheckField';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('CheckField — الحقل المشترك للـcheckbox', () => {
  it('الاسم والسبب موصولين: aria-label + aria-describedby على نفس العنصر', () => {
    act(() => root.render(<CheckField ariaLabel="دور المبيعات — عرض الأسعار" checked={false} onChange={() => {}} label="عرض الأسعار" reason="مقفولة: الصلاحية مش ضمن باقة الدور." disabled />));
    const box = host.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(box.getAttribute('aria-label')).toBe('دور المبيعات — عرض الأسعار');
    const describedBy = box.getAttribute('aria-describedby')!.split(' ');
    expect(describedBy).toHaveLength(1);
    expect(host.querySelector('#' + describedBy[0])?.textContent).toBe('مقفولة: الصلاحية مش ضمن باقة الدور.');
    expect(box.disabled).toBe(true);
    // السبب مش مخفي في `title` بس.
    expect(box.getAttribute('title')).toBeNull();
  });
  it('help و error بياخدوا معرّفين مختلفين وبيتضافوا للوصف', () => {
    act(() => root.render(<CheckField ariaLabel="تحديد" checked onChange={() => {}} help="بيتفعل مع الدور." error="لازم تختار واحدة." />));
    const box = host.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    const ids = box.getAttribute('aria-describedby')!.split(' ');
    expect(ids).toHaveLength(2);
    expect(ids.map((i) => host.querySelector('#' + i)?.textContent)).toEqual(['بيتفعل مع الدور.', 'لازم تختار واحدة.']);
    expect(box.getAttribute('aria-invalid')).toBe('true');
  });
  it('الضغط بيبلّغ بالقيمة الجديدة، والليبل مربوط بالمربع', () => {
    const seen: boolean[] = [];
    act(() => root.render(<CheckField ariaLabel="تفعيل" checked={false} label="مفعّل" onChange={(v) => seen.push(v)} />));
    const box = host.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(host.querySelector('label')?.getAttribute('for')).toBe(box.id);
    act(() => box.click());
    expect(seen).toEqual([true]);
  });
  it('هدف اللمس ٤٤px في CSS المشترك', () => {
    const css = readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.wahy-check-field-label \{[^}]*min-block-size: 44px[^}]*min-inline-size: 44px/);
    expect(css).toMatch(/\.wahy-check-field-label input\[type="checkbox"\] \{[^}]*min-block-size: auto/);
  });
  // ٨ ديسمبر ٢٠٢٦: صفوف جدول الصلاحيات كانت ٤٦/٥٤px بسبب الـ32px على اللابل جوه الخلية.
  // القرار: الخلية جدول سياق كثيف — اللابل مالوش min-block-size على المؤشر الدقيق،
  // وهدف اللمس ٤٤px يفضل على coarse (والقاعدة اللي فوق بتثبته).
  it('اللابل جوه خلية جدول: مفيش min-block-size على الماوس، و٤٤px بتفضل على اللمس', () => {
    const css = readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8');
    expect(css).toMatch(/@media \(pointer: fine\) \{\s*:is\(td, th\) \.wahy-check-field-label \{ min-block-size: 0; \}/);
    // الـ٤٤px لسه في بلوك اللمس، ومفيش قاعدة تانية بتلغيها.
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*\.wahy-check-field-label \{ min-block-size: 44px; min-inline-size: 44px; \}/);
    // ومفيش حشو زيادة على الخلية نفسها في القاعدة دي.
    const fine = css.slice(css.indexOf('@media (pointer: fine)'));
    expect(fine.slice(0, fine.indexOf('}') + 2)).not.toMatch(/padding/);
  });
});

describe('CheckField — layout', () => {
  it('الافتراضي block، والوضع inline بيتعلّم على الحاوية', () => {
    act(() => root.render(<CheckField ariaLabel="الدور — القراءة" checked={false} onChange={() => {}} label="القراءة" />));
    expect(host.querySelector('.wahy-check-field')!.getAttribute('data-layout')).toBe('block');
    act(() => root.render(<CheckField ariaLabel="الدور — القراءة" checked={false} onChange={() => {}} label="القراءة" layout="inline" />));
    expect(host.querySelector('.wahy-check-field')!.getAttribute('data-layout')).toBe('inline');
  });
  it('في الوضع inline السبب بيفضل نص ظاهر وموصول بالحقل', () => {
    act(() => root.render(<CheckField ariaLabel="الدور — القراءة" checked={false} onChange={() => {}} reason="مقفولة على حسابك." disabled layout="inline" />));
    const input = host.querySelector('input')!;
    const id = input.getAttribute('aria-describedby')!;
    expect(host.querySelector('#' + id)!.textContent).toBe('مقفولة على حسابك.');
    expect(host.querySelector('#' + id)!.className).toBe('wahy-check-field-reason');
  });
});
