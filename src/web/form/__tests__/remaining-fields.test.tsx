import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextField } from '../TextField';
import { useValidatedForm } from '../useValidatedForm';
import type { FieldSpec } from '../validation';

// عدّاد الخانات الناقصة (قرار أحمد، ٩ ديسمبر ٢٠٢٦): «ناقص ٣ حقول» جنب الزرار، بيتحدّث مع كل خانة،
// وبيختفي عند الصفر. الصياغة من الكتالوج، مش من الشاشة.

type Draft = { a: string; b: string; c: string; note: string; rows: readonly { value: string }[] };

const specs: readonly FieldSpec<Draft>[] = [
  { name: 'a', label: 'أ', required: true },
  { name: 'b', label: 'ب', required: true },
  { name: 'c', label: 'ج', required: true },
  { name: 'note', label: 'ملاحظة', },
  // صف جوه مجموعة: الإجبار على قيمة الصف نفسها، مش على المفتاح.
  { name: 'rows', id: 'row-0', label: 'صف ١', required: true, value: values => values.rows[0]?.value ?? '' },
];

function Screen({ onValid }: { onValid: (values: Draft) => void }) {
  const [draft, setDraft] = useState<Draft>({ a: '', b: '', c: '', note: '', rows: [{ value: '' }] });
  const form = useValidatedForm(specs, draft, onValid);
  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));
  return <form onSubmit={form.onSubmit} noValidate>
    {form.remainingText && <span data-counter="">{form.remainingText}</span>}
    <TextField label="أ" value={draft.a} onChange={v => set({ a: v })} {...form.field('a')} />
    <TextField label="ب" value={draft.b} onChange={v => set({ b: v })} {...form.field('b')} />
    <TextField label="ج" value={draft.c} onChange={v => set({ c: v })} {...form.field('c')} />
    <TextField label="ملاحظة" value={draft.note} onChange={v => set({ note: v })} {...form.field('note')} />
    <TextField label="صف ١" value={draft.rows[0]!.value} onChange={v => set({ rows: [{ value: v }] })} id="row-0" />
    <button type="submit">حفظ</button>
  </form>;
}

describe('عدّاد الخانات الناقصة (remaining)', () => {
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
  const setValue = async (id: string, value: string) => {
    const input = host.querySelector<HTMLInputElement>('#' + id)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const counter = () => host.querySelector('[data-counter]')?.textContent ?? null;

  it('بيعدّ الإجباري الفاضي بس — الاختياري مش داخل العدّ', async () => {
    await mount();
    expect(counter()).toBe('ناقص ٤ حقول');
  });

  it('الصياغة بتتصرّف مع العدد: حقول ← حقلين ← حقل واحد', async () => {
    await mount();
    await setValue('a', 'x');
    expect(counter()).toBe('ناقص ٣ حقول');
    await setValue('b', 'x');
    await setValue('c', 'x');
    expect(counter()).toBe('ناقص حقل واحد');
  });

  it('صف جوه مجموعة بيتعدّ بالحالة بتاعته', async () => {
    await mount();
    await setValue('a', 'x');
    await setValue('b', 'x');
    await setValue('c', 'x');
    expect(counter()).toBe('ناقص حقل واحد');
    await setValue('row-0', 'x');
    expect(counter()).toBeNull();
  });

  it('بيختفي عند الصفر ومفيش «كل الحقول تمام»', async () => {
    await mount();
    for (const id of ['a', 'b', 'c', 'row-0']) await setValue(id, 'x');
    expect(counter()).toBeNull();
    expect(host.textContent).not.toContain('تمام');
  });
});
