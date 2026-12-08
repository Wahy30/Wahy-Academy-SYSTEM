import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { TextField } from '../form/TextField';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('TextField — غلاف حوالى FormField', () => {
  it('الليبل مربوط بالحقل، والتلميح والخطأ والسبب موصولين بنفس الحقل', () => {
    act(() => root.render(<TextField label="اسم الحساب" value="x" onChange={() => {}} help="اسم يظهر في التقارير." error="الاسم مطلوب." reason="مقفول: الحساب مؤرشف." disabled />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(host.querySelector('label')?.getAttribute('for')).toBe(input.id);
    const ids = input.getAttribute('aria-describedby')!.split(' ');
    expect(ids).toHaveLength(3);
    expect(ids.map((i) => host.querySelector('#' + i)?.textContent)).toEqual(['مقفول: الحساب مؤرشف.', 'اسم يظهر في التقارير.', 'الاسم مطلوب.']);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.disabled).toBe(true);
  });
  it('بيمرّر نوع الحقل و dir، والكتابة بتبلّغ بالقيمة', () => {
    const seen: string[] = [];
    act(() => root.render(<TextField label="المبلغ" value="" onChange={(v) => seen.push(v)} type="number" inputMode="decimal" dir="ltr" />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.type).toBe('number');
    expect(input.getAttribute('inputmode')).toBe('decimal');
    expect(input.dir).toBe('ltr');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => { setter.call(input, '120'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(seen).toEqual(['120']);
  });
  it('بيمرّر minLength للمتصفح عشان التحقق الأصلي يفضل شغال', () => {
    act(() => root.render(<TextField label="الكود" value="" onChange={() => {}} required minLength={6} />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.getAttribute('minlength')).toBe('6');
  });
  it('بيمرّر pattern للمتصفح عشان التحقق الأصلي يفضل شغال', () => {
    act(() => root.render(<TextField label="الكود" value="" onChange={() => {}} inputMode="numeric" maxLength={6} pattern={"\\d{6}"} />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.getAttribute('pattern')).toBe('\\d{6}');
  });
  it('labelHidden: الليبل بيفضل في DOM وبيسمّي الحقل، والإخفاء بصري بس', () => {
    act(() => root.render(<TextField label="الاسم المعروض لـ خدمة" labelHidden value="x" onChange={() => {}} />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    const label = host.querySelector('label')!;
    expect(label.textContent).toBe('الاسم المعروض لـ خدمة');
    expect(label.className).toContain('wahy-form-field-label-hidden');
    expect(label.getAttribute('for')).toBe(input.id);
    const css = readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = css.match(/\.wahy-form-field-label-hidden \{[^}]*\}/)![0];
    expect(rule).toMatch(/position: absolute/);
    expect(rule).toMatch(/clip-path: inset\(50%\)/);
    // مخفي بصريًا بس — لو بقى `display:none` الحقل بيرجع أعمى.
    expect(rule).not.toMatch(/display: none/);
    expect(rule).not.toMatch(/visibility: hidden/);
  });
});

describe('TextField — حقل قراءة وref (٨ ديسمبر ٢٠٢٦)', () => {
  it('readOnly من غير onChange بيرندر كحقل قراءة', () => {
    act(() => root.render(<TextField label="العملة" value="EGP" readOnly />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.value).toBe('EGP');
    expect(input.readOnly).toBe(true);
    expect(input.disabled).toBe(false);
    expect(host.textContent).toContain('العملة');
  });
  it('readOnly بقيمة boolean مع onChange مسموح — الشاشات بتفتح وتقفل الحقل حسب الحالة', () => {
    act(() => root.render(<TextField label="العملة" value="EGP" readOnly={Boolean(1)} onChange={() => {}} />));
    expect(host.querySelector<HTMLInputElement>('input')!.readOnly).toBe(true);
  });
  it('حقل قابل للكتابة من غير onChange مرفوض في الـtypes', () => {
    // @ts-expect-error — حقل مفتوح من غير هاندلر = حقل ميت
    const bad = <TextField label="المبلغ" value="10" />;
    expect(bad).toBeTruthy();
  });
  it('inputRef بتوصّل الفوكس للحقل فعلًا', () => {
    const ref = { current: null as HTMLInputElement | null };
    act(() => root.render(<TextField label="الاسم" value="" onChange={() => {}} inputRef={ref} />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(ref.current).toBe(input);
    act(() => ref.current!.focus());
    expect(document.activeElement).toBe(input);
  });
});

describe('TextField — الاسم والنوع (٨ ديسمبر ٢٠٢٦)', () => {
  it('ariaLabel لوحده كفاية: الحقل بياخد الاسم، ومفيش ليبل ظاهر ولا عمود ليبل فاضي', () => {
    act(() => root.render(<TextField ariaLabel="بحث في الأسر" value="" onChange={() => {}} />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.getAttribute('aria-label')).toBe('بحث في الأسر');
    expect(host.querySelector('label')).toBeNull();
    expect(host.querySelector('.wahy-form-field-label')).toBeNull();
    expect(host.querySelector('.wahy-form-field')!.hasAttribute('data-no-label')).toBe(true);
  });
  it('من غير label ولا ariaLabel مرفوض في الـtypes', () => {
    // @ts-expect-error — حقل من غير اسم خالص مالوش معنى لقارئ الشاشة
    const bad = <TextField value="" onChange={() => {}} />;
    expect(bad).toBeTruthy();
  });
  it('type="url" وpattern وminLength بيتنقلوا للحقل', () => {
    act(() => root.render(<TextField label="الرابط" type="url" inputMode="url" pattern="https?://.+" minLength={3} maxLength={200} value="" onChange={() => {}} />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.type).toBe('url');
    expect(input.getAttribute('inputmode')).toBe('url');
    expect(input.getAttribute('pattern')).toBe('https?://.+');
    expect(input.getAttribute('minlength')).toBe('3');
    expect(input.getAttribute('maxlength')).toBe('200');
  });
});
