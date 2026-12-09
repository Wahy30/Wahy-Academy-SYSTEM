import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DateField } from '../../ui/components';
import { FormErrorSummary } from '../FormErrorSummary';
import { TextField } from '../TextField';
import { useValidatedForm } from '../useValidatedForm';
import type { FieldSpec } from '../validation';

/**
 * منطقة تنبيه واحدة في الصفحة: الملخص هو اللي بيرسم `role="alert"`، وكل أخطاء الخانات —
 * بما فيها مشكلة نطاق التاريخ جوّه `DateField` — بترسم تحت الحقل بـ`aria-describedby`.
 */
type Draft = { name: string; when: string };

const specs: readonly FieldSpec<Draft>[] = [
  { name: 'name', label: 'اسم ولي الأمر', required: true },
  { name: 'when', label: 'موعد المتابعة', required: true, kind: 'date' },
];

function Screen({ onValid }: { onValid: (values: Draft) => void }) {
  const [draft, setDraft] = useState<Draft>({ name: '', when: '' });
  const form = useValidatedForm(specs, draft, onValid);
  const when = form.field('when');
  return <form onSubmit={form.onSubmit} noValidate>
    <FormErrorSummary {...form.summary} />
    <TextField {...form.field('name')} label="اسم ولي الأمر" value={draft.name} onChange={value => setDraft(d => ({ ...d, name: value }))} />
    {/* النطاق في المستقبل عشان أي تاريخ النهارده يبقى برّه النطاق */}
    <DateField label="موعد المتابعة" id="when" required withTime min="2099-01-01" value={draft.when} onChange={value => setDraft(d => ({ ...d, when: value }))} error={when.error} invalid={when.invalid} />
    <button type="submit">حفظ</button>
  </form>;
}

describe('منطقة تنبيه واحدة', () => {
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

  it('تاريخ خارج النطاق + خانة ناقصة = تنبيه واحد بس في الصفحة', async () => {
    await act(async () => root.render(<Screen onValid={() => {}} />));
    await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    // الملخص ظاهر (رسالة الإجبار على التاريخ لسه، لأن القيمة فاضية).
    expect(host.querySelector('[data-wahy-form-error-summary]')).not.toBeNull();
    // وقيمة تاريخ برّه النطاق بتيجي من برّه (وقت/استرجاع): الحقل بيرفضها ويعرض السبب تحت نفسه.
    const time = host.querySelector<HTMLInputElement>('.date-field-time')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(time, '09:00');
      time.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const bound = [...host.querySelectorAll('.field-error')].map(node => node.textContent ?? '');
    expect(bound.some(text => text.includes('التاريخ لازم يكون من'))).toBe(true);
    // والشرط: واحد بالظبط، مش اتنين.
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });
});
