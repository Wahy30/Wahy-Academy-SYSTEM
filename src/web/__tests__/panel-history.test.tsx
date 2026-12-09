// عيب 7 ديسمبر 2026: البانل كان محلي، فالرجوع بيطلع من الشاشة بدل ما يقفل البانل.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { markRoutePop, usePanelHistory } from '../use-panel-history';

let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); });
const render = (n: ReactNode) => act(async () => { root.render(n); });
const pop = () => act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state })); });

function Harness() {
  const { open, openPanel, closePanel } = usePanelHistory();
  return <div>
    <button type="button" onClick={() => openPanel('row-1')}>التفاصيل</button>
    <button type="button" onClick={closePanel}>إغلاق</button>
    {open ? <p role="status">البانل مفتوح: {open}</p> : <p role="status">مقفول</p>}
  </div>;
}
const text = () => host.querySelector('[role="status"]')?.textContent;

describe('usePanelHistory', () => {
  it('الفتح بيحط مدخل في الهيستوري من غير ما يغيّر الرابط', async () => {
    const before = window.location.href;
    await render(<Harness />);
    await act(async () => { host.querySelectorAll('button')[0].click(); });
    expect(text()).toBe('البانل مفتوح: row-1');
    expect(window.location.href).toBe(before);
    expect((window.history.state as { panel?: string }).panel).toBe('row-1');
  });

  it('الرجوع من المتصفح بيقفل البانل ويسيب الشاشة زي ما هي', async () => {
    await render(<Harness />);
    await act(async () => { host.querySelectorAll('button')[0].click(); });
    await pop();
    expect(text()).toBe('مقفول');
  });

  it('زرار الإغلاق بيقفل البانل', async () => {
    await render(<Harness />);
    await act(async () => { host.querySelectorAll('button')[0].click(); });
    await act(async () => { host.querySelectorAll('button')[1].click(); });
    expect(text()).toBe('مقفول');
  });

  it('onClose بيتنادى لما الرجوع يقفل البانل (للشاشات اللي بتحتفظ ببيانات البانل)' , async () => {
    let closed = 0;
    function WithClose() {
      const { open, openPanel } = usePanelHistory(() => { closed += 1; });
      return <button type="button" onClick={() => openPanel('row-9')}>{open ?? 'مقفول'}</button>;
    }
    await render(<WithClose />);
    await act(async () => { host.querySelector('button')!.click(); });
    expect(host.querySelector('button')!.textContent).toBe('row-9');
    await pop();
    expect(host.querySelector('button')!.textContent).toBe('مقفول');
    expect(closed).toBe(1);
  });

  it('popstate من غير بانل مفتوح مبيغيّرش حاجة', async () => {
    await render(<Harness />);
    await pop();
    expect(text()).toBe('مقفول');
  });
  it('does not treat a route-owned pop as a local close after the shell restores the URL', async () => {
    let blocked = 0;
    function DirtyPanel() {
      const panel = usePanelHistory(undefined, { isDirty: () => true, onBlocked: () => { blocked++; } });
      return <button onClick={() => panel.openPanel('edit')}>{panel.open ?? 'closed'}</button>;
    }
    await render(<DirtyPanel />);
    await act(async () => host.querySelector('button')!.click());
    const evt = new PopStateEvent('popstate');
    markRoutePop(evt);
    await act(async () => window.dispatchEvent(evt));
    expect(host.textContent).toBe('edit');
    expect(blocked).toBe(0);
    await pop();
    expect(blocked).toBe(1);
    expect((window.history.state as {panel?: string}).panel).toBe('edit');
    expect(host.textContent).toBe('edit');
  });

  it('does not consume a different URL as a panel-local history event', async () => {
    const before = window.location.href;
    try {
      await render(<Harness />);
      await act(async () => host.querySelector('button')!.click());
      window.history.replaceState(null, '', '#/unrelated-route');
      await pop();
      expect(text()).toBe('البانل مفتوح: row-1');
    } finally {
      window.history.replaceState(null, '', before);
    }
  });
});
