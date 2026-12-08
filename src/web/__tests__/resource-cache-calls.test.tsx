import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useResource } from '../useResource';
import { clearResourceCache, setResourceScope } from '../resource-cache';

// قياس قرار 5 ديسمبر (بند staleTime): كم نداء بيتعمل لما الشاشة تترمي وتترجع بنفس المفتاح خلال 1.5 ثانية؟
// نفس السكربت يتشغّل قبل/بعد أي تعديل على الكاش، والرقم هو الدليل.
const KEY = JSON.stringify([{ screen: 'invoices', page: 0 }]);
describe('قياس نداءات useResource عند الرجوع لنفس الشاشة', () => {
  let host: HTMLDivElement;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); clearResourceCache(); setResourceScope('fictional-user-a|["owner",["billing.read"]]'); host = document.createElement('div'); document.body.append(host); });
  afterEach(() => { host.remove(); vi.unstubAllGlobals(); clearResourceCache(); setResourceScope(''); });
  function Screen({ load }: { load: (s: AbortSignal) => Promise<unknown> }) {
    const { resource } = useResource(KEY, load, 5_000);
    return <div data-status={resource.status} />;
  }
  const mountOnce = async (load: (s: AbortSignal) => Promise<unknown>) => {
    const root = createRoot(host);
    await act(async () => { root.render(<Screen load={load} />); });
    await act(async () => { await Promise.resolve(); });
    await act(async () => { root.unmount(); });
  };
  it('مفتاح واحد: نداء واحد في الرحلة والرجوع', async () => {
    const load = vi.fn(async () => ({ rows: [] }));
    await mountOnce(load);           // أول زيارة
    await mountOnce(load);           // رجوع لنفس الشاشة بعد < 1.5 ثانية
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('تلات تركيبات متزامنة لنفس المفتاح = نداء واحد (منع التكرار في التحميل البارد)', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const load = vi.fn(async () => { await gate; return { rows: [] }; });
    const a = createRoot(host), b = document.createElement('div'), c = document.createElement('div');
    document.body.append(b, c);
    const rb = createRoot(b), rc = createRoot(c);
    await act(async () => { a.render(<Screen load={load} />); rb.render(<Screen load={load} />); rc.render(<Screen load={load} />); });
    await act(async () => { release(); await Promise.resolve(); });
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => { a.unmount(); rb.unmount(); rc.unmount(); });
    b.remove(); c.remove();
  });
  it('نفس المفتاح بمستخدم بصلاحيات مختلفة بيعمل نداءه الخاص (مفيش تسريب من الكاش)', async () => {
    const load = vi.fn(async () => ({ rows: [] }));
    await mountOnce(load);
    setResourceScope('fictional-user-b|["viewer",[]]');
    await mountOnce(load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
