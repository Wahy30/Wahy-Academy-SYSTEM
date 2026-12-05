import './control-panel.css';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';
import { mountControlPanel, type OdooSlots } from './odoo-control-panel/mount';
import { DisabledReason, reasonAttrs } from './disabled-reason';
import { SearchInput, useDebouncedValue } from './search';

type Option = { value: string; label: string };
type Filter = { key: string; label: string; options: readonly Option[]; emptyLabel?: string };
export type ControlPanelConfig = {
  search?: { label: string; placeholder?: string };
  filters?: readonly Filter[];
  groups?: readonly Option[];
  views?: readonly Option[];
  /** Optional per-user, per-screen key. Favorites store configured options only. */
  favoritesKey?: string;
};

type Selection = { filters: Record<string, string>; groupBy: string; view: string };
type Favorite = { name: string; selection: Selection };
const defaultSelection: Selection = { filters: {}, groupBy: '', view: '' };

function readFavorites(key: string): Favorite[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.flatMap(item => {
      const selection = item?.selection;
      return typeof item?.name === 'string' && selection?.filters &&
        typeof selection.filters === 'object' && typeof selection.groupBy === 'string' &&
        typeof selection.view === 'string' ? [{ name: item.name, selection }] : [];
    });
  } catch {
    return [];
  }
}

/**
 * Call once per list. Use search, selection.filters and cursor in the loader's
 * request key. While searchPending is true, wait before issuing the next request.
 * Use selection.groupBy and selection.view when rendering the returned rows.
 */
export function useControlPanel(config: ControlPanelConfig) {
  const [searchInput, setSearchInput] = useState('');
  const [options, setOptions] = useState<Selection>(defaultSelection);
  const [history, setHistory] = useState<string[]>([]);
  const debounced = useDebouncedValue(searchInput.trim());
  const search = config.search ? debounced : '';
  const searchPending = Boolean(config.search && searchInput.trim() !== search);

  function validate(selection: Selection): Selection {
    return {
      filters: Object.fromEntries((config.filters ?? []).map(field => {
        const value = selection.filters[field.key];
        return [field.key, field.options.some(option => option.value === value) ? value : ''];
      })),
      groupBy: config.groups?.some(option => option.value === selection.groupBy) ? selection.groupBy : '',
      view: config.views?.find(option => option.value === selection.view)?.value ?? config.views?.[0]?.value ?? '',
    };
  }

  const selection = validate(options);
  function apply(next: Selection) {
    if (next.groupBy !== selection.groupBy || JSON.stringify(next.filters) !== JSON.stringify(selection.filters)) {
      setHistory([]);
    }
    setOptions(next);
  }

  return {
    config, selection, searchInput, search, searchPending,
    cursor: searchPending ? undefined : history.at(-1),
    page: history.length + 1,
    setSearch(value: string) {
      if (value.trim() !== searchInput.trim()) setHistory([]);
      setSearchInput(value);
    },
    setFilter(key: string, value: string) {
      apply(validate({ ...selection, filters: { ...selection.filters, [key]: value } }));
    },
    setGroupBy(groupBy: string) {
      apply(validate({ ...selection, groupBy }));
    },
    setView(view: string) {
      apply(validate({ ...selection, view }));
    },
    resetPage() {
      setHistory([]);
    },
    previous() {
      setHistory(current => current.slice(0, -1));
    },
    next(cursor: string) {
      setHistory(current => current.includes(cursor) ? current : [...current, cursor]);
    },
    applyFavorite(saved: Selection) {
      apply(validate(saved));
      if (searchInput) setHistory([]);
      setSearchInput('');
    },
  };
}

export function groupControlPanelRows<Row, Key>(rows: readonly Row[], keyOf: (row: Row) => Key) {
  const groups = new Map<Key, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups];
}

type Panel = ReturnType<typeof useControlPanel>;
export function ControlPanel({ panel, label, title, actions, pagination, onFocusResults }: {
  panel: Panel;
  label: string;
  title?: string;
  actions?: ReactNode;
  onFocusResults?: () => void;
  pagination?: { nextCursor: string | null; loading?: boolean };
}) {
  const { config, selection } = panel;
  const [slots, setSlots] = useState<OdooSlots>();
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<ReturnType<typeof mountControlPanel> | null>(null);
  const state = useRef({ layout: { title, view: selection.view, views: config.views ?? [] }, setView: panel.setView, onFocusResults });
  state.current = { layout: { title, view: selection.view, views: config.views ?? [] }, setView: panel.setView, onFocusResults };

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    const mounted = mountControlPanel(element, state.current.layout, {
      switchView: value => state.current.setView(value),
      focusView: () => state.current.onFocusResults?.(),
    });
    instance.current = mounted;
    void mounted.ready.then(targets => {
      if (!disposed) setSlots(targets);
    }, error => {
      if (disposed) return;
      console.error('Could not mount the Odoo control panel', error);
      setFailed(true);
    });
    return () => {
      disposed = true;
      instance.current = null;
      mounted.destroy();
    };
  }, []);

  useEffect(() => {
    instance.current?.update(state.current.layout);
  }, [title, selection.view, config.views]);

  const activeFilters = Object.values(selection.filters).filter(Boolean).length + Number(Boolean(selection.groupBy));
  const search = <>
    {config.search && <SearchInput {...config.search} value={panel.searchInput} onChange={panel.setSearch} />}
    {(!!config.filters?.length || !!config.groups?.length || config.favoritesKey) && <details className="control-panel-filter-menu">
      <summary title="الفلاتر والتجميع والمفضلة" aria-label="الفلاتر والتجميع والمفضلة">
        <Icon name="funnel" size={16} />
        <span>فلاتر</span>
        {activeFilters > 0 && <span className="control-panel-filter-count" aria-label={`${activeFilters} مفعّلة`}>{activeFilters}</span>}
      </summary>
      <div className="control-panel-filter-options">
        {config.filters?.map(field => <Select key={field.key} label={field.label} options={field.options}
          value={selection.filters[field.key] ?? ''} emptyLabel={field.emptyLabel ?? 'الكل'}
          onChange={value => panel.setFilter(field.key, value)} />)}
        {!!config.groups?.length && <Select label="تجميع حسب" options={config.groups} value={selection.groupBy}
          emptyLabel="بدون تجميع" onChange={panel.setGroupBy} />}
        {config.favoritesKey && <Favorites key={config.favoritesKey} storageKey={config.favoritesKey} panel={panel} />}
      </div>
    </details>}
  </>;
  const pager = pagination && <ControlPanelPager page={panel.page} nextCursor={pagination.nextCursor}
    loading={pagination.loading} onPrevious={panel.previous} onNext={panel.next} />;

  return <section className="control-panel" aria-label={label}>
    <div ref={host} />
    {slots ? <>
      {createPortal(actions, slots.actions)}
      {createPortal(search, slots.search)}
      {createPortal(pager, slots.pager)}
    </> : failed ? <div className="control-panel-fallback">
      {title && <h2>{title}</h2>}{actions}{search}{pager}
      {!!config.views?.length && <Select label="طريقة العرض" options={config.views} value={selection.view}
        onChange={panel.setView} />}
    </div> : null}
  </section>;
}

function Select({ label, value, options, emptyLabel, onChange }: {
  label: string; value: string; options: readonly Option[]; emptyLabel?: string; onChange: (value: string) => void;
}) {
  return <label>{label}<select value={value} onChange={event => onChange(event.target.value)}>
    {emptyLabel && <option value="">{emptyLabel}</option>}
    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select></label>;
}

function Favorites({ panel, storageKey }: { panel: Panel; storageKey: string }) {
  const [name, setName] = useState('');
  const [favorites, setFavorites] = useState(() => readFavorites(storageKey));

  function save(next: Favorite[]) {
    setFavorites(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Favorites remain usable while the panel is open if browser storage is unavailable.
    }
  }
  return <details className="control-panel-favorites">
    <summary>المفضلة</summary>
    <p className="hint">بتحفظ الفلاتر والتجميع وطريقة العرض في المتصفح ده.</p>
    {favorites.length > 0 && <ul>{favorites.map(favorite => <li key={favorite.name}>
      <button type="button" className="link" onClick={() => panel.applyFavorite(favorite.selection)}>{favorite.name}</button>
      <button type="button" className="secondary" aria-label={`حذف ${favorite.name} من المفضلة`}
        onClick={() => save(favorites.filter(item => item.name !== favorite.name))}>حذف</button>
    </li>)}</ul>}
    <form onSubmit={event => {
      event.preventDefault();
      const trimmed = name.trim();
      if (!trimmed) return;
      save([...favorites.filter(favorite => favorite.name !== trimmed), { name: trimmed, selection: panel.selection }]);
      setName('');
    }}>
      <label>اسم المفضلة<input value={name} maxLength={60} onChange={event => setName(event.target.value)} /></label>
      <button className="secondary" disabled={!name.trim()}>حفظ</button>
    </form>
  </details>;
}

function ControlPanelPager({ page, nextCursor, loading, onPrevious, onNext }: {
  page: number; nextCursor: string | null; loading?: boolean; onPrevious: () => void; onNext: (cursor: string) => void;
}) {
  const id = useId();
  const previousReason = page === 1 ? 'دي أول صفحة.' : null;
  const nextReason = !nextCursor ? 'مفيش صفحة تالية.' : null;
  const why = loading ? 'جاري تحميل الصفحة…' : page === 1 && !nextCursor ? 'مفيش صفحات تانية.' : previousReason ?? nextReason;
  return <nav className="control-panel-pager" aria-label="التنقل بين الصفحات" aria-busy={loading}>
    <button type="button" className="secondary control-panel-previous" aria-label="السابقة" disabled={loading || page === 1}
      {...reasonAttrs(loading || page === 1 ? why : null, id)} onClick={onPrevious}><span aria-hidden="true" /></button>
    <span>صفحة {page.toLocaleString('ar-EG-u-nu-latn')}</span>
    <button type="button" className="secondary control-panel-next" aria-label="التالية" disabled={loading || !nextCursor}
      {...reasonAttrs(loading || !nextCursor ? why : null, id)} onClick={() => { if (nextCursor) onNext(nextCursor); }}><span aria-hidden="true" /></button>
    {why && <DisabledReason id={id}>{why}</DisabledReason>}
  </nav>;
}
