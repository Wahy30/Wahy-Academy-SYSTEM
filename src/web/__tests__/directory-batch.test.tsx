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

it('a later answer that leaves an id out removes its old name (no stale names after access is lost)', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const f = vi.fn(async (_u: string) => response({ names: { fam0: { parent_name: 'اسمأول', children: {} } } }));
  vi.stubGlobal('fetch', f);
  const ids2 = ['fam0'];
  function P({ who }: { who: ReturnType<typeof me> }) { const d = useDirectory(who, ids2, false); return <p>{d.family('fam0')?.parent_name ?? 'x'}</p>; }
  const who = me('sales', 'fictional-sales-stale');
  await act(async () => root.render(<P who={who} />)); await act(async () => {});
  expect(host.textContent).toBe('اسمأول');
  f.mockImplementation(async () => response({ names: {} }));
  vi.setSystemTime(Date.now() + 31_000);
  await act(async () => root.render(<P who={{ ...who }} />)); await act(async () => {});
  expect(host.textContent).toBe('x');
  vi.useRealTimers();
});

it('one malformed id does not make the server reject the whole batch: it is dropped before the call', async () => {
  const f = vi.fn(async (_u: string) => response({ names: { good1: { parent_name: 'اسم', children: {} } } }));
  vi.stubGlobal('fetch', f);
  const list = ['good1', 'bad id!', 'x'.repeat(80)];
  function P({ who }: { who: ReturnType<typeof me> }) { const d = useDirectory(who, list, false); return <p>{d.family('good1')?.parent_name ?? 'x'}</p>; }
  await act(async () => root.render(<P who={me('owner', 'fictional-owner-bad-id')} />)); await act(async () => {});
  expect(String(f.mock.calls[0]![0])).toMatch(/ids=good1$/);
  expect(host.textContent).toBe('اسم');
});

it('after a remount (e.g. list reload after a reschedule) known names show on the first render, not the fallback', async () => {
  vi.resetModules(); vi.stubEnv('MODE', 'production');
  const { useDirectory: use } = await import('../directory');
  const f = vi.fn(async (_u: string) => response({ names: { fam0: { parent_name: 'اسمأول', children: {} } } }));
  vi.stubGlobal('fetch', f);
  const seen: string[] = [];
  function P({ who }: { who: ReturnType<typeof me> }) { const d = use(who, ['fam0'], false); const t = d.family('fam0')?.parent_name ?? 'أسرة أخرى'; seen.push(t); return <p>{t}</p>; }
  const who = me('sales', 'fictional-sales-remount');
  await act(async () => root.render(<P who={who} />)); await act(async () => {});
  await act(async () => root.unmount()); root = createRoot(host); seen.length = 0;
  await act(async () => root.render(<P who={who} />));
  expect(seen[0]).toBe('اسمأول');
  vi.unstubAllEnvs();
});

it('an empty or fully filtered family batch makes no request and exposes no cached names', async () => {
  const fetch=vi.fn(async (_url:string)=>response({names:{empty_test_family:{parent_name:'اسم تجريبي',children:{empty_test_child:'طفل تجريبي'}}}}));
  vi.stubGlobal('fetch',fetch);
  const who=me('owner','fictional-empty-directory');
  function P({ids}:{ids:(string|null|undefined)[]}) {const d=useDirectory(who,ids,false);return <p>{d.family('empty_test_family')?.parent_name??'empty'}|{d.child('empty_test_family','empty_test_child')??'empty'}</p>;}
  const render=async(ids:(string|null|undefined)[])=>{await act(async()=>root.render(<P ids={ids}/>));await act(async()=>{});};
  await render([]); expect(fetch).not.toHaveBeenCalled(); expect(host.textContent).toBe('empty|empty');
  await render([null,undefined,'bad id!']); expect(fetch).not.toHaveBeenCalled(); expect(host.textContent).toBe('empty|empty');
  await render(['empty_test_family']); expect(fetch).toHaveBeenCalledTimes(1); expect(String(fetch.mock.calls[0]![0])).toMatch(/ids=empty_test_family$/); expect(host.textContent).toBe('اسم تجريبي|طفل تجريبي');
  await render([]); expect(fetch).toHaveBeenCalledTimes(1); expect(host.textContent).toBe('empty|empty');
});
