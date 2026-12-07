// م٣.٥: حارس التنقّل. الشاشة اللي عندها تغييرات مش محفوظة بتسجّل نفسها، والشل بيسأل قبل أي تنقّل —
// بما فيه زرار رجوع المتصفح وإغلاق التاب. الاختبار ده بيقيس عقد الحارس نفسه.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NavGuardProvider, useNavGuard, useUnsavedGuard } from '../nav-guard';
import { UNSAVED_QUESTION } from '../unsaved-prompt';

function Screen({ dirty, save, discard, onNavigated }: { dirty: boolean; save?: () => Promise<boolean>; discard?: () => void; onNavigated: () => void }) {
  const nav = useNavGuard();
  useUnsavedGuard({ dirty, save, discard });
  return <button type="button" onClick={() => nav.ask(() => onNavigated())}>انتقل</button>;
}

describe('حارس التنقّل (م٣.٥)', () => {
  let root: Root, host: HTMLDivElement;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label);
  const text = () => host.textContent ?? '';

  it('شاشة نضيفة: التنقّل بيمشي على طول من غير سؤال', async () => {
    let went = 0;
    await act(async () => root.render(<NavGuardProvider><Screen dirty={false} onNavigated={() => went++} /></NavGuardProvider>));
    await act(async () => button('انتقل')!.click());
    expect(went).toBe(1);
    expect(text()).not.toContain(UNSAVED_QUESTION);
  });

  it('تغييرات مش محفوظة: بيسأل، و«فضل هنا» مابينقلش', async () => {
    let went = 0;
    await act(async () => root.render(<NavGuardProvider><Screen dirty onNavigated={() => went++} /></NavGuardProvider>));
    await act(async () => button('انتقل')!.click());
    expect(text()).toContain(UNSAVED_QUESTION);
    expect(went).toBe(0);
    await act(async () => button('فضل هنا')!.click());
    expect(went).toBe(0);
    expect(text()).not.toContain(UNSAVED_QUESTION);
  });

  it('«انتقال من غير حفظ» بينفّذ الانتقال وبينضّف الشاشة', async () => {
    let went = 0; const discard = vi.fn();
    await act(async () => root.render(<NavGuardProvider><Screen dirty discard={discard} onNavigated={() => went++} /></NavGuardProvider>));
    await act(async () => button('انتقل')!.click());
    await act(async () => button('انتقال من غير حفظ')!.click());
    expect(discard).toHaveBeenCalledTimes(1);
    expect(went).toBe(1);
  });

  it('«حفظ وانتقال» بيحفظ الأول، ولو الحفظ فشل مابينقلش', async () => {
    let went = 0;
    const saveFail = vi.fn(async () => false);
    await act(async () => root.render(<NavGuardProvider><Screen dirty save={saveFail} onNavigated={() => went++} /></NavGuardProvider>));
    await act(async () => button('انتقل')!.click());
    await act(async () => button('حفظ وانتقال')!.click());
    expect(saveFail).toHaveBeenCalledTimes(1);
    expect(went).toBe(0);
    expect(text()).toContain(UNSAVED_QUESTION);
  });

  it('«حفظ وانتقال» بينقل لما الحفظ ينجح', async () => {
    let went = 0;
    const saveOk = vi.fn(async () => true);
    await act(async () => root.render(<NavGuardProvider><Screen dirty save={saveOk} onNavigated={() => went++} /></NavGuardProvider>));
    await act(async () => button('انتقل')!.click());
    await act(async () => button('حفظ وانتقال')!.click());
    expect(saveOk).toHaveBeenCalledTimes(1);
    expect(went).toBe(1);
  });

  it('إغلاق التاب/ريفريش: beforeunload بيتمنع لما فيه تغييرات، وبيسيب لما الشاشة نضيفة', async () => {
    const fire = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    await act(async () => root.render(<NavGuardProvider><Screen dirty onNavigated={() => {}} /></NavGuardProvider>));
    expect(fire()).toBe(true);
    await act(async () => root.render(<NavGuardProvider><Screen dirty={false} onNavigated={() => {}} /></NavGuardProvider>));
    expect(fire()).toBe(false);
  });
});
