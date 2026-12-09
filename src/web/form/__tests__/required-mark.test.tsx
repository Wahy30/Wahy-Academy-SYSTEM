import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FormField, RequiredMark } from '../FormField';

describe('علامة الحقل الإجباري (نجمة واحدة دايمًا)', () => {
  let host: HTMLDivElement, root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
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
  const marks = () => host.querySelectorAll('.wahy-form-field-required').length;

  it('حقل إجباري جوّه FormField بيرسم نجمة واحدة', async () => {
    await mount(<FormField label="اسم ولي الأمر" htmlFor="family-name" required><input id="family-name" /></FormField>);
    expect(marks()).toBe(1);
  });

  it('حقل بيرسم النجمة بنفسه وهو جوّه FormField: النجمة بتفضل واحدة', async () => {
    // نفس حالة DateField: الحقل نفسه بيعلّم «إجباري» ويرسم نجمته، والشاشة حاطّاه جوّه FormField.
    await mount(<FormField label="موعد المتابعة" htmlFor="family-next" required>
      <div><RequiredMark /><input id="family-next" /></div>
    </FormField>);
    expect(marks()).toBe(1);
  });

  it('حقل إجباري برّه FormField بيرسم نجمة واحدة برضه', async () => {
    await mount(<label>موعد المتابعة<RequiredMark /><input id="bare-field" /></label>);
    expect(marks()).toBe(1);
  });

  it('الحقل اللي مش إجباري مابيرسمش نجمة', async () => {
    await mount(<FormField label="ملاحظات" htmlFor="family-notes"><input id="family-notes" /></FormField>);
    expect(marks()).toBe(0);
  });
});
