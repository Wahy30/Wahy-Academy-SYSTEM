// FilterInput: نفس شكل FilterSelect (label بيغلّف الحقل)، وكل حاجة بتمشي على الحقل نفسه — مش على الشاشة.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilterInput } from '../control-panel/FilterControls';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (node: ReactNode) => act(async () => root.render(node));
const input = () => host.querySelector('input')!;

describe('FilterInput', () => {
  it('اللابل بيغلّف الحقل زي FilterSelect، والقيمة والاتجاه على الحقل نفسه', async () => {
    await render(<FilterInput label="معرف الاشتراك" value="abc" dir="ltr" onChange={() => {}} />);
    expect(input().closest('label')?.textContent).toContain('معرف الاشتراك');
    expect(input().value).toBe('abc');
    expect(input().getAttribute('dir')).toBe('ltr');
    expect(input().type).toBe('text');
  });
  it('الكتابة بترجع نص للحقل الأب، وحد النتائج بياخد type و min/max', async () => {
    const seen: string[] = [];
    await render(<FilterInput label="حد النتائج" type="number" inputMode="numeric" min={1} max={200} value={1} onChange={(v) => seen.push(v)} />);
    expect(input().type).toBe('number');
    expect(input().getAttribute('inputmode')).toBe('numeric');
    expect(input().getAttribute('min')).toBe('1');
    expect(input().getAttribute('max')).toBe('200');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), '25'); input().dispatchEvent(new Event('input', { bubbles: true })); });
    expect(seen).toEqual(['25']);
  });
  it('الرابط: type و inputMode و id و required على الحقل، وinvalid بتعمل aria-invalid', async () => {
    await render(<FilterInput id="link-input-x" label="الرابط" type="url" inputMode="url" value="" required invalid onChange={() => {}} />);
    expect(input().id).toBe('link-input-x');
    expect(input().type).toBe('url');
    expect(input().getAttribute('inputmode')).toBe('url');
    expect(input().required).toBe(true);
    expect(input().getAttribute('aria-invalid')).toBe('true');
  });
  it('من غير invalid مفيش aria-invalid خالص', async () => {
    await render(<FilterInput label="الرابط" type="url" value="" onChange={() => {}} />);
    expect(input().hasAttribute('aria-invalid')).toBe(false);
  });
  it('معطّل بيعطّل الحقل نفسه، مش اللابل', async () => {
    await render(<FilterInput label="كود التصنيف" value="" maxLength={64} placeholder="كود" disabled onChange={() => {}} />);
    expect(input().disabled).toBe(true);
    expect(input().getAttribute('maxlength')).toBe('64');
    expect(input().getAttribute('placeholder')).toBe('كود');
  });
});
