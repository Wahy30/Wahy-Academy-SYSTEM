import type { Facet } from './types';

/** One filter choice: `value` is the domain key, `label` is what staff read. */
export type FilterOption = { value: string; label: string; dir?: 'auto' };

/**
 * Shared list filter (C-02). Same markup every screen already used — `<label>` + `<select>` with an
 * explicit "all" choice — so filters look, read and submit the same everywhere. The domain keeps its
 * own keys, defaults, reset rules and server query.
 */
export function FilterSelect({ label, value, options, allLabel, onChange, disabled, className }: {
  label: string; value: string; options: readonly FilterOption[]; allLabel?: string;
  onChange: (value: string) => void; disabled?: boolean; className?: string;
}) {
  return <label className={className}>{label}<select value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
    {allLabel !== undefined && <option value="">{allLabel}</option>}
    {options.map(o => <option key={o.value} dir={o.dir} value={o.value}>{o.label}</option>)}
  </select></label>;
}

/**
 * Shared free-text filter (0023) — نفس شكل `FilterSelect`: `<label>` + حقل، في نفس صف الفلاتر، من غير أي ستايل بإيد.
 * `dir` للحقول اللي محتواها معرّفات لاتينية، و`type`/`inputMode`/`min`/`max` لحد النتائج.
 */
export function FilterInput({ label, value, onChange, id, type = 'text', inputMode, maxLength, min, max, placeholder, dir, disabled, invalid, required, className }: {
  label: string; value: string | number; onChange: (value: string) => void; id?: string; type?: 'text' | 'number' | 'url';
  inputMode?: 'numeric' | 'text' | 'url'; maxLength?: number; min?: number; max?: number; placeholder?: string;
  dir?: 'ltr' | 'rtl' | 'auto'; disabled?: boolean;
  /** الحقل فيه قيمة مرفوضة — `aria-invalid` بس، مفيش تحقق خاص جوه الحقل. */
  invalid?: boolean;
  required?: boolean; className?: string;
}) {
  return <label className={className}>{label}<input id={id} type={type} value={value} dir={dir} inputMode={inputMode} maxLength={maxLength}
    min={min} max={max} placeholder={placeholder} disabled={disabled} required={required} aria-invalid={invalid || undefined}
    onChange={e => onChange(e.target.value)} /></label>;
}

/** A filter that should appear as a removable chip in the shared panel while it is active. */
export type ActiveFilter = { id: string; label: string; value: string; display?: string; defaultValue?: string; onRemove: () => void };

/** Active (non-default) filters become panel facets; × removes only that filter. */
export function filterFacets(filters: readonly ActiveFilter[]): Facet[] {
  return filters
    .filter(f => f.value !== '' && f.value !== (f.defaultValue ?? ''))
    .map(f => ({ id: f.id, label: f.label, value: f.display ?? f.value, onRemove: f.onRemove }));
}

export const optionLabel = (options: readonly FilterOption[], value: string): string => options.find(o => o.value === value)?.label ?? value;
