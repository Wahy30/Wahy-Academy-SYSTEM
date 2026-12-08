import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextArea } from '../form/TextArea';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('TextArea — نفس شكل TextField', () => {
  it('الليبل مربوط بالحقل، والتلميح والخطأ والسبب موصولين، وrows بتتنقل', () => {
    act(() => root.render(<TextArea label="نص الرسالة" value="x" onChange={() => {}} rows={8} help="بيتبعت زي ما هو." error="النص مطلوب." reason="مقفول: القالب مؤرشف." disabled />));
    const el = host.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(el.tagName).toBe('TEXTAREA');
    expect(el.rows).toBe(8);
    expect(host.querySelector('label')?.getAttribute('for')).toBe(el.id);
    const ids = el.getAttribute('aria-describedby')!.split(' ');
    expect(ids.map((i) => host.querySelector('#' + i)?.textContent)).toEqual(['مقفول: القالب مؤرشف.', 'بيتبعت زي ما هو.', 'النص مطلوب.']);
    expect(el.getAttribute('aria-invalid')).toBe('true');
    expect(el.disabled).toBe(true);
  });
  it('الكتابة بتبلّغ بالقيمة', () => {
    const seen: string[] = [];
    act(() => root.render(<TextArea label="ملاحظات" value="" onChange={(v) => seen.push(v)} />));
    const el = host.querySelector<HTMLTextAreaElement>('textarea')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    act(() => { setter.call(el, 'سطر'); el.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(seen).toEqual(['سطر']);
  });
  it('readOnly من غير onChange بيرندر كحقل قراءة', () => {
    act(() => root.render(<TextArea label="النص المحفوظ" value="ثابت" readOnly />));
    const el = host.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(el.readOnly).toBe(true);
    expect(el.value).toBe('ثابت');
  });
  it('readOnly مع onChange مرفوض في الـtypes', () => {
    // @ts-expect-error — حقل قراءة مايستقبلش هاندلر كتابة
    const bad = <TextArea label="النص" value="x" readOnly onChange={() => {}} />;
    expect(bad).toBeTruthy();
  });
  it('حقل قابل للكتابة من غير onChange مرفوض في الـtypes', () => {
    // @ts-expect-error — حقل مفتوح من غير هاندلر = حقل ميت
    const bad = <TextArea label="النص" value="x" />;
    expect(bad).toBeTruthy();
  });
  it('inputRef بتوصّل الفوكس للحقل فعلًا', () => {
    const ref = { current: null as HTMLTextAreaElement | null };
    act(() => root.render(<TextArea label="سبب العكس" value="" onChange={() => {}} inputRef={ref} />));
    const el = host.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(ref.current).toBe(el);
    act(() => ref.current!.focus());
    expect(document.activeElement).toBe(el);
  });
  it('ariaLabel لوحده كفاية ومفيش ليبل ظاهر', () => {
    act(() => root.render(<TextArea ariaLabel="محتوى الملف" value="" onChange={() => {}} />));
    const el = host.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(el.getAttribute('aria-label')).toBe('محتوى الملف');
    expect(host.querySelector('.wahy-form-field-label')).toBeNull();
  });
});
