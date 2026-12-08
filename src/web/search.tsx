// كومبوننت البحث المشترك (قرار المالك 2026-12-04): أي شاشة فيها بحث بتستخدمه، مفيش input بحث بره المكوّن.
import { useEffect, useState } from 'react';
import { normalizeDigits } from '../shared/search';
import { TextField } from './form/TextField';

export const SEARCH_DEBOUNCE_MS = 350;
export const SEARCH_INPUT_MARK = 'data-search-input';

/** debounce واحد لكل الشاشات — القيمة بترجع بعد ما الكتابة تهدى. */
export function useDebouncedValue<T>(value: T, ms = SEARCH_DEBOUNCE_MS): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const t = setTimeout(() => setSettled(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return settled;
}

/** input بحث واحد: لابل عربي، RTL، تحويل الأرقام، ومسح سريع. */
export function SearchInput({ label, value, onChange, placeholder, numeric = false, disabled }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; numeric?: boolean; disabled?: boolean;
}) {
  const clean = (raw: string) => (numeric ? normalizeDigits(raw).replace(/[^\d+]/g, '') : raw);
  // العنوان مخفي بصريًا زي باقي شاشات البحث (`.cp-search-label`): الـplaceholder هو اللي بيتقرا،
  // وكان الاتنين بيظهروا فوق بعض في شريط أودو (ملاحظة أحمد 5 ديسمبر).
  // ٨ ديسمبر ٢٠٢٦: على `TextField` المشترك بـ`layout="inline"`. الليبل مخفي بصريًا بنفس كلاس الشاشة،
  // والـ`data-search-input` بينزل على الحقل نفسه من `inputAttrs`.
  return <TextField layout="inline" label={label} labelClassName="cp-search-label" inputAttrs={{ [SEARCH_INPUT_MARK]: '' }}
    value={value} disabled={disabled} dir={numeric ? 'ltr' : undefined} inputMode={numeric ? 'numeric' : undefined}
    type={numeric ? 'tel' : 'search'} placeholder={placeholder} autoComplete="off" onChange={(v) => onChange(clean(v))} />;
}
