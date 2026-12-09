import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DateField } from '../../ui/components';
import { FormErrorSummary } from '../FormErrorSummary';
import { formMessage } from '../messages';
import { TextField } from '../TextField';
import { useValidatedForm } from '../useValidatedForm';
import { validateFields, type FieldSpec } from '../validation';

/**
 * رسالة الخانة المحددة بتحل محل رسالة العقد لنفس الخانة (قرار المنسق، ٩ ديسمبر ٢٠٢٦):
 * الحقل اللي بيرفض القيمة ويقول السبب (نطاق تاريخ مثلًا) بيبعت السبب للعقد، فالملخص يعرض السبب
 * الحقيقي، و«إجباري» تظهر بس لما الخانة فاضية فعلًا ومفيش سبب أحدث.
 */
type Draft = { phone: string; when: string };

const specs: readonly FieldSpec<Draft>[] = [
  { name: 'phone', label: 'رقم التواصل', required: true },
  { name: 'when', label: 'موعد المتابعة', required: true, kind: 'date' },
];

const requiredDate = formMessage('requiredDate', { label: 'موعد المتابعة', value: '' });

describe('رسالة محددة بدل رسالة العقد', () => {
  it('قاعدة العقد نفسها: مشكلة الخانة بتحل محل الإجبار والقاعدة', () => {
    const result = validateFields(specs, { phone: '', when: '' }, { when: 'التاريخ لازم يكون من ١ يناير ٢٠٩٩ أو بعده.' });
    expect(result.errors.map(error => [error.name, error.message])).toEqual([
      ['phone', formMessage('requiredText', { label: 'رقم التواصل', value: '' })],
      ['when', 'التاريخ لازم يكون من ١ يناير ٢٠٩٩ أو بعده.'],
    ]);
  });
});

describe('تاريخ برّه النطاق في الشاشة', () => {
  let host: HTMLDivElement, root: Root;

  function Screen() {
    const [draft, setDraft] = useState<Draft>({ phone: '', when: '' });
    const [bound, setBound] = useState<string | null>(null);
    // نفس اللي أي شاشة بتعمله: الحقل بيقول مشكلته، والشاشة بتمررها للعقد.
    const form = useValidatedForm(specs, draft, () => {}, bound ? { when: bound } : undefined);
    const when = form.field('when');
    return <form onSubmit={form.onSubmit} noValidate>
      <FormErrorSummary {...form.summary} />
      <TextField {...form.field('phone')} label="رقم التواصل" value={draft.phone} onChange={value => setDraft(d => ({ ...d, phone: value }))} />
      <DateField label="موعد المتابعة" id="when" required withTime min="2099-01-01" value={draft.when}
        onChange={value => setDraft(d => ({ ...d, when: value }))} onBoundIssue={setBound}
        invalid={when.invalid} error={bound ? undefined : when.error} />
      <button type="submit">حفظ</button>
    </form>;
  }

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

  it('الملخص بيقول سبب النطاق، ومفيش «إجباري» لنفس الخانة', async () => {
    await act(async () => root.render(<Screen />));
    // الموظف بيدخل وقت على يوم النهارده والنطاق بيبدأ ٢٠٩٩: الحقل بيرفض القيمة ويقول السبب.
    const time = host.querySelector<HTMLInputElement>('.date-field-time')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(time, '09:00');
      time.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });

    const summary = host.querySelector<HTMLElement>('[data-wahy-form-error-summary]')!;
    const lines = [...summary.querySelectorAll('a')].map(link => link.textContent ?? '');
    const bound = host.querySelector('#when-bound')!.textContent ?? '';
    expect(bound).toContain('التاريخ لازم يكون من');
    // الملخص بيقول نفس السبب اللي تحت الحقل بالحرف.
    expect(lines).toEqual(['رقم التواصل: ' + formMessage('requiredText', { label: 'رقم التواصل', value: '' }), 'موعد المتابعة: ' + bound]);
    // ومفيش سطر «إجباري» للتاريخ، ولا رسالتين تحت الحقل نفسه.
    expect(summary.textContent).not.toContain(requiredDate);
    expect(host.textContent).not.toContain(requiredDate);
    expect([...host.querySelectorAll('.field-error')].filter(node => node.textContent === bound)).toHaveLength(1);
    // ومنطقة تنبيه واحدة في الصفحة.
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });
});
