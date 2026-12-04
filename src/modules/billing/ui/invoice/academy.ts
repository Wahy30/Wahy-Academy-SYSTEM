import { api } from '../../../../web/api';
import { NO_ACADEMY, type AcademyInfo } from './invoice-image';
const KEYS = (Object.keys(NO_ACADEMY) as (keyof AcademyInfo)[]).filter(k => k !== 'logo_has_name');
/** بيانات الأكاديمية من الإعدادات. أي قيمة مش نص بتتحول لفاضي (والفاضي مش بيظهر في المستندات). */
export function normalizeAcademy(v: unknown): AcademyInfo {
  const o = typeof v === 'object' && v !== null ? v as Record<string, unknown> : {}, out = { ...NO_ACADEMY };
  for (const k of KEYS) { const x = o[k]; if (typeof x === 'string') out[k] = x; }
  if (typeof o.logo_has_name === 'boolean') out.logo_has_name = o.logo_has_name;
  if (!out.logo_url.startsWith('/') || out.logo_url.startsWith('//')) out.logo_url = NO_ACADEMY.logo_url;
  return out;
}
export async function loadAcademy(signal?: AbortSignal): Promise<AcademyInfo> { return normalizeAcademy(await api<unknown>('GET', '/settings/academy', undefined, signal)); }
/** اللوجو من إعدادات الأكاديمية (مسار على نفس الموقع بس). فشل التحميل ← الفاتورة تتبني من غير لوجو. */
export const loadLogo = (url: string) => new Promise<HTMLImageElement | null>(r => { const i = new Image(), t = setTimeout(() => r(null), 3000); i.onload = () => { clearTimeout(t); r(i); }; i.onerror = () => { clearTimeout(t); r(null); }; i.src = url; });
