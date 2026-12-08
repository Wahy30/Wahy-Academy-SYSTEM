// ErrorState بالكود: النص من السجل، ومفيش نص حر كسبب — الحر يبقى detail تحت السبب.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorState } from '../ui/components';
import { ERROR_CODE_TEXT } from '../../shared/error-text';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (node: ReactNode) => act(async () => root.render(node));

describe('ErrorState — كود مسجّل', () => {
  it('بيجيب النص من السجل، مش من الشاشة', async () => {
    await render(<ErrorState code="conflict" />);
    expect(host.textContent).toContain(ERROR_CODE_TEXT.conflict);
  });
  it('كود مش مسجّل → الكود العام، والنص الحر يبقى detail مش السبب', async () => {
    await render(<ErrorState code={'weird_code' as never} detail="Technical English text from server" />);
    expect(host.textContent).toContain(ERROR_CODE_TEXT.internal);
    const detail = host.querySelector('.screen-error-detail');
    expect(detail?.textContent).toBe('Technical English text from server');
    expect(host.querySelector('.screen-error > p')?.textContent).not.toContain('Technical English');
  });
  it('detail الطويل بيتقصّ عند ٣٠٠ حرف', async () => {
    await render(<ErrorState code="internal" detail={'x'.repeat(500)} />);
    const text = host.querySelector('.screen-error-detail')?.textContent ?? '';
    expect(text.length).toBeLessThanOrEqual(300);
    expect(text.endsWith('…')).toBe(true);
  });
});
