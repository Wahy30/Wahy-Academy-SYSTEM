// Registered configuration settings, shared by all settings groups. Owner/admin with settings.manage.
import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
export interface ConfigItem { key: string; min: number; max: number; default: number; value: number; customized: boolean }
export const canEditFinanceSettings = (me: Me) => (me.user.role === 'owner' || me.user.role === 'admin') && permissionScope(me, 'settings.manage') === 'all';
const bad = () => new HttpError(500, 'internal');
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
export async function loadFinanceSettings(me: Me, signal: AbortSignal, group = 'finance'): Promise<ConfigItem[]> {
  if (!canEditFinanceSettings(me)) throw new HttpError(403, 'forbidden');
  const r = await api<{ settings?: unknown }>('GET', '/settings/config?group=' + encodeURIComponent(group), undefined, signal);
  if (!r || !Array.isArray(r.settings)) throw bad();
  // ٩ ديسمبر ٢٠٢٦: بند واحد مش رقمي (زي `finance.refunds_enabled` bool) كان بيرمي 500 ويضيّع القسم كله.
  // الشاشة دي محرر أرقام، فبنود غير int بتتخطى بهدوء — والعقد الرقمي بيتحقق على بنود int بس.
  const items: ConfigItem[] = [];
  for (const x of r.settings as Record<string, unknown>[]) {
    if (typeof x.key !== 'string' || !x.key.startsWith(group + '.') || typeof x.customized !== 'boolean') throw bad();
    const type = x.type === undefined ? 'int' : x.type; // ردود قديمة مكانت بتبعت نوع
    if (type !== 'int') continue;
    if (!int(x.min) || !int(x.max) || !int(x.default) || !int(x.value)) throw bad();
    items.push({ key: x.key, min: x.min, max: x.max, default: x.default, value: x.value, customized: x.customized });
  }
  return items;
}
export function saveFinanceSetting(me: Me, item: ConfigItem, value: number, reason: string) {
  if (!canEditFinanceSettings(me)) throw new HttpError(403, 'forbidden');
  return api('PATCH', '/settings/config/' + encodeURIComponent(item.key), { value, expected_value: item.value, reason });
}
