import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIELD_HIGHLIGHT_ATTRIBUTE } from '../focus';
import { FormErrorSummary } from '../FormErrorSummary';
import { formMessage } from '../messages';
import { emptyValidation, validateFields, type FieldSpec } from '../validation';

type Draft = { name: string; phone: string };

const specs: readonly FieldSpec<Draft>[] = [
  { name: 'name', label: 'اسم ولي الأمر', required: true },
  { name: 'phone', label: 'رقم التواصل', required: true },
];

const invalid = validateFields(specs, { name: '', phone: '' });
const text = (label: string) => formMessage('requiredText', { label, value: '' });

describe('ملخص أخطاء الفورم', () => {
  let host: HTMLDivElement, root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    (Element.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = vi.fn();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const mount = async (element: React.ReactNode) => { await act(async () => root.render(element)); };
  const summary = () => host.querySelector<HTMLElement>('[data-wahy-form-error-summary]');

  it('مابيرسمش حاجة لما الفورم سليم', async () => {
    await mount(<FormErrorSummary result={emptyValidation} />);
    expect(summary()).toBeNull();
    expect(host.textContent).toBe('');
  });

  it('بيظهر كتنبيه واحد بالظبط، بعنوانه من الكتالوج، وكل خانة باسمها', async () => {
    await mount(<FormErrorSummary result={invalid} />);
    const box = summary()!;
    expect(box).not.toBeNull();
    // منطقة تنبيه واحدة في الصفحة كلها: اللي بيرسمها `FormNotices` جوه الملخص. لو بقوا اتنين يبقى
    // فيه منطقة تانية جانبها، والتست ده بيفشل.
    const alerts = [...document.querySelectorAll('[role="alert"]')];
    expect(alerts).toHaveLength(1);
    expect(box.contains(alerts[0])).toBe(true);
    expect(box.getAttribute('role')).toBeNull();
    expect(box.textContent).toContain(formMessage('summaryTitle', { label: '', value: '' }));
    const links = [...box.querySelectorAll('a')];
    expect(links.map(link => link.textContent)).toEqual([
      'اسم ولي الأمر: ' + text('اسم ولي الأمر'),
      'رقم التواصل: ' + text('رقم التواصل'),
    ]);
    expect(links.map(link => link.getAttribute('href'))).toEqual(['#name', '#phone']);
  });

  it('الضغط على سطر في الملخص بيفوكس على الخانة ويبرزها', async () => {
    await mount(<>
      <FormErrorSummary result={invalid} />
      <form><input id="name" /><input id="phone" /></form>
    </>);
    const link = [...summary()!.querySelectorAll('a')].find(a => a.getAttribute('href') === '#phone')!;
    await act(async () => link.click());
    const phone = document.getElementById('phone')!;
    // مش «اللينك موجود» — الفوكس نفسه لازم يكون على الخانة بعد الضغط.
    expect(document.activeElement).toBe(phone);
    expect(phone.hasAttribute(FIELD_HIGHLIGHT_ATTRIBUTE)).toBe(true);
  });

  it('مابيسحبش الفوكس من مكانه لما يظهر — الفوكس بيروح للخانة الغلط', async () => {
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();
    await mount(<FormErrorSummary result={invalid} />);
    expect(document.activeElement).toBe(elsewhere);
  });
});
