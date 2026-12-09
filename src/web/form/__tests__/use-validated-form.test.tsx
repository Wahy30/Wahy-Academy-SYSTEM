import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIELD_HIGHLIGHT_ATTRIBUTE } from '../focus';
import { FormErrorSummary } from '../FormErrorSummary';
import { formMessage } from '../messages';
import { TextField } from '../TextField';
import { useValidatedForm } from '../useValidatedForm';
import type { FieldSpec } from '../validation';

type Draft = { name: string; phone: string };

const text = (label: string) => formMessage('requiredText', { label, value: '' });

const specs: readonly FieldSpec<Draft>[] = [
  { name: 'name', label: 'اسم ولي الأمر', required: true, live: true, rule: value => value.length > 30 ? { key: 'maxLength', params: { max: 30 } } : null },
  { name: 'phone', label: 'رقم التواصل', required: true, rule: value => /^\d+$/.test(value) ? null : 'choiceSingle' },
];

function Screen({ onValid }: { onValid: (values: Draft) => void }) {
  const [draft, setDraft] = useState<Draft>({ name: '', phone: '' });
  const form = useValidatedForm(specs, draft, onValid);
  return <form onSubmit={form.onSubmit} noValidate>
    <FormErrorSummary {...form.summary} />
    <TextField {...form.field('name')} label="اسم ولي الأمر" value={draft.name} onChange={value => setDraft(d => ({ ...d, name: value }))} />
    <TextField {...form.field('phone')} label="رقم التواصل" value={draft.phone} onChange={value => setDraft(d => ({ ...d, phone: value }))} />
    <button type="submit">حفظ</button>
  </form>;
}

describe('ربط الشاشة بالعقد (useValidatedForm)', () => {
  let host: HTMLDivElement, root: Root, saved: Draft[];

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    (Element.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = vi.fn();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    saved = [];
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const mount = async () => { await act(async () => root.render(<Screen onValid={values => saved.push(values)} />)); };
  const submit = async () => { await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); };
  const setValue = async (id: string, value: string) => {
    const input = host.querySelector<HTMLInputElement>('#' + id)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const summary = () => host.querySelector<HTMLElement>('[data-wahy-form-error-summary]');
  const inlineErrors = () => [...host.querySelectorAll('.wahy-form-field-error')].map(node => node.textContent);

  it('قبل أي محاولة حفظ مفيش أخطاء معروضة', async () => {
    await mount();
    expect(summary()).toBeNull();
    expect(inlineErrors()).toHaveLength(0);
  });

  it('حفظ ناقص: الملخص بيظهر، والفوكس بيروح لأول خانة ناقصة', async () => {
    await mount();
    await submit();
    expect(saved).toHaveLength(0);
    expect(summary()).not.toBeNull();
    expect(summary()!.textContent).toContain('اسم ولي الأمر');
    const first = host.querySelector<HTMLElement>('#name')!;
    expect(document.activeElement).toBe(first);
    expect(first.hasAttribute(FIELD_HIGHLIGHT_ATTRIBUTE)).toBe(true);
    // والرسالة تحت كل خانة، من نفس الكتالوج.
    expect(inlineErrors()).toEqual([text('اسم ولي الأمر'), text('رقم التواصل')]);
  });

  it('بعد التصحيح: الرسالة بتختفي أول ما الخانة تتملى، والحفظ بيمشي', async () => {
    await mount();
    await submit();
    await setValue('name', 'ولي أمر تجريبي');
    expect(inlineErrors()).toEqual([text('رقم التواصل')]);
    await setValue('phone', '01000000000');
    expect(inlineErrors()).toHaveLength(0);
    expect(summary()).toBeNull();
    await submit();
    expect(saved).toEqual([{ name: 'ولي أمر تجريبي', phone: '01000000000' }]);
  });

  it('قاعدة الخانة بتمنع الحفظ برسالة من الكتالوج', async () => {
    await mount();
    await setValue('name', 'ولي أمر تجريبي');
    await setValue('phone', 'مش رقم');
    await submit();
    expect(saved).toHaveLength(0);
    expect(host.querySelector('.wahy-form-field-error')!.textContent)
      .toBe(formMessage('choiceSingle', { label: 'رقم التواصل', value: 'مش رقم' }));
  });

  it('القاعدة المعلّمة live بتظهر والخانة لسه بتتكتب، قبل أي حفظ', async () => {
    await mount();
    await setValue('name', 'اسم طويل جدًا جدًا جدًا جدًا جدًا جدًا جدًا');
    expect(saved).toHaveLength(0);
    expect(inlineErrors()).toEqual([formMessage('maxLength', { label: 'اسم ولي الأمر', value: '', params: { max: 30 } })]);
    // والخانة الفاضية التانية مابتعرضش «مطلوب» قبل الحفظ.
    expect(host.textContent).not.toContain(text('رقم التواصل'));
  });
});
