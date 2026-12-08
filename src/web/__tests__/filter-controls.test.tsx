// C-02: shared list filter + active-filter chips. Same <label><select> markup the screens used before,
// and chips in the shared panel that remove one filter only.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { PanelHost, useToolbar } from '../shell/ControlPanel';
import { FilterSelect, filterFacets, optionLabel, type FilterOption } from '../control-panel/FilterControls';

let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); });

const OPTIONS: FilterOption[] = [{ value: 'open', label: 'مفتوحة' }, { value: 'done', label: 'مكتملة' }];

it('renders the same label/select markup with an optional "all" choice and per-option direction', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const change = vi.fn();
  await act(async () => root.render(<FilterSelect label="الحالة" value="" options={[...OPTIONS, { value: 't1', label: 'Teacher', dir: 'auto' }]} allLabel="كل الحالات" onChange={change}/>));
  const label = host.querySelector('label')!, select = label.querySelector('select')!;
  expect(label.firstChild?.textContent).toBe('الحالة');
  expect([...select.options].map(o => [o.value, o.textContent])).toEqual([['', 'كل الحالات'], ['open', 'مفتوحة'], ['done', 'مكتملة'], ['t1', 'Teacher']]);
  expect(select.options[3].getAttribute('dir')).toBe('auto');
  await act(async () => { select.value = 'done'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(change).toHaveBeenCalledWith('done');
  await act(async () => root.render(<FilterSelect label="الحالة" value="open" options={OPTIONS} onChange={change} disabled/>));
  expect(host.querySelector('select')!.disabled).toBe(true);
  expect(host.querySelectorAll('option')).toHaveLength(2);
});

it('only non-default filters become facets, with readable values', () => {
  const noop = () => {};
  const facets = filterFacets([
    { id: 'status', label: 'الحالة', value: 'open', defaultValue: 'open', onRemove: noop },
    { id: 'scope', label: 'النطاق', value: 'family', display: 'أسرة', onRemove: noop },
    { id: 'teacher', label: 'المدرس', value: '', onRemove: noop },
  ]);
  expect(facets.map(f => [f.id, f.value])).toEqual([['scope', 'أسرة']]);
  expect(optionLabel(OPTIONS, 'done')).toBe('مكتملة');
  expect(optionLabel(OPTIONS, 'unknown')).toBe('unknown');
});

function Screen() {
  const [status, setStatus] = useState('open'), [scope, setScope] = useState('');
  const filters = <><FilterSelect label="الحالة" value={status} options={OPTIONS} onChange={setStatus}/>
    <FilterSelect label="النطاق" value={scope} options={[{ value: 'family', label: 'أسرة' }]} allLabel="الكل" onChange={setScope}/></>;
  const facets = filterFacets([
    { id: 'status', label: 'الحالة', value: status, defaultValue: 'open', display: optionLabel(OPTIONS, status), onRemove: () => setStatus('open') },
    { id: 'scope', label: 'النطاق', value: scope, display: 'أسرة', onRemove: () => setScope('') },
  ]);
  useToolbar({ filters, facets }, JSON.stringify([status, scope]));
  return <p data-state={status + '|' + scope}>شاشة</p>;
}

it('a chip in the shared panel removes only its own filter', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<PanelHost page="tasks" args={{}} onNavigate={() => {}}><Screen/></PanelHost>));
  expect(host.querySelectorAll('.cp-facet')).toHaveLength(0);
  const [status, scope] = [...host.querySelectorAll<HTMLSelectElement>('select')].filter(s => s.closest('label')?.textContent?.match(/الحالة|النطاق/));
  await act(async () => { status.value = 'done'; status.dispatchEvent(new Event('change', { bubbles: true })); });
  await act(async () => { scope.value = 'family'; scope.dispatchEvent(new Event('change', { bubbles: true })); });
  expect([...host.querySelectorAll('.cp-facet')].map(f => f.textContent)).toEqual(['الحالةمكتملة×', 'النطاقأسرة×']);
  await act(async () => host.querySelector<HTMLButtonElement>('.cp-facet-x')!.click());
  expect(host.querySelector('[data-state]')!.getAttribute('data-state')).toBe('open|family');
  expect(host.querySelectorAll('.cp-facet')).toHaveLength(1);
});

it('lessons: the required date range is never a removable chip; status chip re-applies a still-valid query', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const { LessonFilters } = await import('../../modules/subscriptions/ui/LessonList');
  const { defaultLessons, validLessonQuery } = await import('../../modules/subscriptions/ui/validation');
  const applied: unknown[] = [];
  const query = { ...defaultLessons(new Date('2026-12-06T10:00:00Z')), status: 'scheduled' };
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const labels = { lesson_statuses: [] } as never;
  await act(async () => root.render(<PanelHost page="lessons" args={{}} onNavigate={() => {}}><LessonFilters query={query} labels={labels} own={false} onApply={q => applied.push(q)}/></PanelHost>));
  const chips = [...host.querySelectorAll('.cp-facet-label')].map(f => f.textContent);
  expect(chips).toEqual(['الحالة']);
  await act(async () => host.querySelector<HTMLButtonElement>('.cp-facet-x')!.click());
  expect(applied).toHaveLength(1);
  expect(validLessonQuery(applied[0] as never)).toBe(true);
});
