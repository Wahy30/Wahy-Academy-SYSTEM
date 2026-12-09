import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REASON_TEXT } from '../../../shared/reason-text';
import { FormErrorSummary } from '../FormErrorSummary';
import { formMessage, noteHelpText } from '../messages';
import { TextArea } from '../TextArea';
import { useValidatedForm } from '../useValidatedForm';
import type { FieldSpec } from '../validation';

// خانة النص الحر في العقد (٩ ديسمبر ٢٠٢٦): الشاشة بتوصف الحد الأقصى بس، والعقد بيطبّق الطول ومنع
// أرقام التليفونات وبيبعت العدّاد والتحذير. التحذير اللي بيوعد بمنع أرقام لازم يبقى معاه منع فعلًا.

type Draft = { note: string };

const LABEL = 'ملاحظة الحجز';
const MAX = 500;
const specs: readonly FieldSpec<Draft>[] = [{ name: 'note', label: LABEL, note: { maxLength: MAX } }];

function Screen({ onValid }: { onValid: (values: Draft) => void }) {
  const [draft, setDraft] = useState<Draft>({ note: '' });
  const form = useValidatedForm(specs, draft, onValid);
  return <form onSubmit={form.onSubmit} noValidate>
    <FormErrorSummary {...form.summary} />
    <TextArea label={LABEL} value={draft.note} onChange={value => setDraft({ note: value })} {...form.field('note')} />
    <button type="submit">حفظ</button>
  </form>;
}

describe('خانة النص الحر في عقد الفورم (note)', () => {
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
  const setValue = async (value: string) => {
    const area = host.querySelector<HTMLTextAreaElement>('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, value);
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const inlineErrors = () => [...host.querySelectorAll('.wahy-form-field-error')].map(node => node.textContent);
  const help = () => host.querySelector<HTMLElement>('.wahy-form-field-help')?.textContent ?? null;

  it('العداد والتحذير من العقد، والخانة فاضية', async () => {
    await mount();
    expect(help()).toBe(noteHelpText(0, MAX));
    expect(help()).toBe('ممنوع كتابة أسماء أو أرقام تليفونات · ٠ / ٥٠٠');
    expect(inlineErrors()).toHaveLength(0);
    // الحد الأقصى على الخانة نفسها هو نفس رقم القاعدة.
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.maxLength).toBe(MAX);
  });

  it('العداد بيتحرك مع الكتابة', async () => {
    await mount();
    await setValue('سبب');
    expect(help()).toBe(noteHelpText(3, MAX));
    expect(help()).toContain('٣ / ٥٠٠');
  });

  it('رقم تليفون في النص الحر: رسالة عند الخانة قبل أي حفظ — نفس نص السيرفر', async () => {
    await mount();
    await setValue('01012345678');
    expect(inlineErrors()).toEqual([REASON_TEXT.phone_in_note]);
    expect(host.querySelector('textarea')!.getAttribute('aria-invalid')).toBe('true');
    await submit();
    expect(saved).toHaveLength(0);
  });

  it('الرقم بيتشال والرسالة بتختفي أول ما النص يتصلّح', async () => {
    await mount();
    await setValue('01012345678');
    await setValue('اتفقنا مع الأسرة');
    expect(inlineErrors()).toHaveLength(0);
    await submit();
    expect(saved).toEqual([{ note: 'اتفقنا مع الأسرة' }]);
  });

  it('أطول من الحد: رسالة الطول من الكتالوج، والحفظ بيقف', async () => {
    await mount();
    await setValue('x'.repeat(MAX + 1));
    expect(inlineErrors()).toEqual([formMessage('maxLength', { label: LABEL, value: '', params: { max: MAX } })]);
    await submit();
    expect(saved).toHaveLength(0);
  });

  it('على الحد بالظبط بيمشي', async () => {
    await mount();
    await setValue('x'.repeat(MAX));
    expect(inlineErrors()).toHaveLength(0);
    await submit();
    expect(saved).toHaveLength(1);
  });
});
