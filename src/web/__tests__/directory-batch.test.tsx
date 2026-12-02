// The directory resolves list names with ONE batched call (no per-row /families/:id), and ids the server leaves out stay unresolved. Fictional data.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useDirectory } from '../directory';
import { me, response } from '../../modules/subscriptions/ui/__tests__/fixtures';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const ids = Array.from({ length: 40 }, (_, i) => 'fam' + i);
function Probe({ who }: { who: ReturnType<typeof me> }) {
  const d = useDirectory(who, ids, false);
  return <ul>{ids.slice(0, 3).map(i => <li key={i} data-id={i}>{d.family(i)?.parent_name ?? 'أسرة أخرى'}</li>)}</ul>;
}
it('40 rows = one names request, zero per-family requests; out-of-scope id shows the neutral label', async () => {
  const f = vi.fn(async (_u: string) => response({ names: { fam0: { parent_name: 'اسمأول', children: {} }, fam2: { parent_name: 'اسمثالث', children: {} } } }));
  vi.stubGlobal('fetch', f);
  await act(async () => root.render(<Probe who={me('sales', 'fictional-sales-batch')} />)); await act(async () => {});
  const urls = f.mock.calls.map(c => String(c[0]));
  expect(urls.filter(u => u.includes('/families/names'))).toHaveLength(1);
  expect(urls.filter(u => /\/families\/(?!names)/.test(u))).toHaveLength(0);
  expect([...host.querySelectorAll('li')].map(l => l.textContent)).toEqual(['اسمأول', 'أسرة أخرى', 'اسمثالث']);
});
