import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControlPanel } from '../shell/ControlPanel';

// بند 3 (شكل أودو 19): مسار القسم/القائمة/السجل، مبدّل عرض قائمة/كانبان/نموذج بالأيقونات،
// وشرائح الفلاتر النشطة جوه خانة البحث نفسها بدل سطر منفصل تحتها.
describe('control panel — Odoo 19 shape', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it('puts the active-filter chips inside the search field, not on a separate row', async () => {
    const removeStatus = vi.fn();
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
      search: { label: 'بحث برقم الفاتورة', value: '', onChange: () => {} },
      facets: [{ id: 'status', label: 'حالة السداد', value: 'مسددة', onRemove: removeStatus }],
    }} />));
    const field = host.querySelector('.cp-search-field')!;
    expect(field.querySelector('input[type=search]')).toBeTruthy();
    expect(field.querySelector('.cp-facets')?.textContent).toContain('مسددة');
    // مفيش شرائح بره الخانة
    expect(host.querySelectorAll('.cp-facets')).toHaveLength(1);
    await act(async () => (field.querySelector('.cp-facet-x') as HTMLButtonElement).click());
    expect(removeStatus).toHaveBeenCalledTimes(1);
  });

  it('draws the chips on their own when the screen has no search box', async () => {
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
      facets: [{ id: 'status', label: 'حالة السداد', value: 'مسددة', onRemove: () => {} }],
    }} />));
    expect(host.querySelector('.cp-search-field .cp-facets')?.textContent).toContain('مسددة');
  });

  it('switches between list and kanban with icon buttons that carry the Arabic view names', async () => {
    const onChange = vi.fn();
    await act(async () => root.render(<ControlPanel page="families" args={{}} onNavigate={() => {}} cfg={{
      view: { mode: 'list', available: ['list', 'kanban'], onChange },
    }} />));
    const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('.cp-views button')];
    expect(buttons().map(b => b.getAttribute('aria-label'))).toEqual(['قائمة', 'كانبان']);
    // المبدّل أيقونات زي أودو: مفيش نص جوه الزرار
    expect(buttons().every(b => (b.textContent ?? '').trim() === '')).toBe(true);
    expect(buttons()[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(buttons()[1]!.getAttribute('aria-pressed')).toBe('false');
    await act(async () => buttons()[1]!.click());
    expect(onChange).toHaveBeenCalledWith('kanban');
  });

  it('shows the form view on a record screen and keeps a way back to the list', async () => {
    const onChange = vi.fn();
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
      record: { label: 'INV-Q69G5FAX' },
      view: { mode: 'form', available: ['form', 'list'], onChange },
    }} />));
    const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('.cp-views button')];
    expect(buttons().map(b => b.getAttribute('aria-label'))).toEqual(['قائمة', 'نموذج']);
    expect(buttons().find(b => b.getAttribute('aria-label') === 'نموذج')!.getAttribute('aria-pressed')).toBe('true');
    await act(async () => buttons().find(b => b.getAttribute('aria-label') === 'قائمة')!.click());
    expect(onChange).toHaveBeenCalledWith('list');
    // المسار: القسم › القائمة › السجل
    expect(host.querySelector('.cp-crumbs')?.textContent).toContain('INV-Q69G5FAX');
  });

  it('leaves the switcher out when the screen offers a single view', async () => {
    await act(async () => root.render(<ControlPanel page="billing" args={{}} onNavigate={() => {}} cfg={{
      view: { mode: 'list', available: ['list'], onChange: () => {} },
    }} />));
    expect(host.querySelector('.cp-views')).toBeNull();
  });
});
