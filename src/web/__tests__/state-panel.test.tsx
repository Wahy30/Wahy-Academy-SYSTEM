// StatePanel: أربع حالات، والخطأ مستحيل يتكتب من غير سبب وخطوة إصلاح (النوع بيمنعه، مش المراجعة).
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatePanel } from '../StatePanel';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (node: ReactNode) => act(async () => root.render(node));

describe('StatePanel', () => {
  it('empty: عنوان ووصف وإجراء اختياري', async () => {
    const seen: number[] = [];
    await render(<StatePanel state="empty" title="مفيش حصص" description="ابدأ بحجز حصة." action={{ label: 'احجز حصة', onClick: () => seen.push(1) }} />);
    expect(host.querySelector('[data-state="empty"]')?.textContent).toContain('مفيش حصص');
    const button = host.querySelector('button')!;
    expect(button.textContent).toBe('احجز حصة');
    await act(async () => { button.click(); });
    expect(seen).toEqual([1]);
  });
  it('error: role=alert بسبب وخطوات إصلاح مرقّمة', async () => {
    await render(<StatePanel state="error" title="مش قدرنا نحفظ" cause="الاتصال قطع" fixSteps={['جرّب تاني', 'لو كرر، كلّم الدعم']} />);
    const panel = host.querySelector('[data-state="error"]')!;
    expect(panel.getAttribute('role')).toBe('alert');
    expect(panel.textContent).toContain('الاتصال قطع');
    expect([...panel.querySelectorAll('ol li')].map((li) => li.textContent)).toEqual(['جرّب تاني', 'لو كرر، كلّم الدعم']);
  });
  it('loading: role=status وaria-busy وهيكل عظمي مخفي عن قارئ الشاشة', async () => {
    await render(<StatePanel state="loading" title="بيتم التحميل" />);
    const panel = host.querySelector('[data-state="loading"]')!;
    expect(panel.getAttribute('role')).toBe('status');
    expect(panel.getAttribute('aria-busy')).toBe('true');
    expect(panel.querySelector('.wahy-state-skeleton')?.getAttribute('aria-hidden')).toBe('true');
    expect(panel.textContent).toContain('بيتم التحميل');
  });
  it('unavailable: بيقول مين يقدر يدّي الصلاحية', async () => {
    await render(<StatePanel state="unavailable" title="مش متاح" description="محتاج صلاحية الاشتراكات." whoCanGrant="المالك أو الأدمن" />);
    expect(host.textContent).toContain('المالك أو الأدمن');
  });
  it('النوع بيمنع خطأ من غير سبب وخطوات', () => {
    // @ts-expect-error حالة الخطأ لازم يكون معاها cause و fixSteps
    const bad = { state: 'error', title: 'مش قدرنا نحفظ' } satisfies Parameters<typeof StatePanel>[0];
    expect(bad.state).toBe('error');
  });
});
