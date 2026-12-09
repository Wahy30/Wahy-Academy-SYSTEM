// ٩ ديسمبر ٢٠٢٦ (QA): لينك فيه معرّف مش بتاع اشتراك كان بيرجع ٤٠٠ ويتعرض كخطأ عام «مش قادر أعرض البيانات
// دلوقتي» بدل «مش موجود». القراءة بمعرّف واحد: ٤٠٠/٤٠٤ معناها الرابط مش بيشاور على سجل.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Subscriptions } from '../Subscriptions';
import { fakeBackend, me, response, urlPath } from './fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('معرّف مش موجود في اللينك بيقول «مش موجود» مش خطأ عام', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const p = urlPath(url);
    if (p.startsWith('/api/subscriptions/')) return response({ error: { code: 'validation', message: 'invalid id' } }, 400);
    return fakeBackend(url);
  }));
  await act(async () => root.render(<Subscriptions me={me()} record="not-a-subscription" onOpen={vi.fn()} onCreate={vi.fn()} onTab={vi.fn()} onBack={vi.fn()} />));
  expect(host.textContent).toContain('السجل المطلوب مش موجود في النظام');
  expect(host.textContent).not.toContain('مش قادر أعرض البيانات دلوقتي');
});
