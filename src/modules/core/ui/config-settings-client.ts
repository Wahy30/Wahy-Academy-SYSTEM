// Registered configuration settings, shared by all settings groups. Owner/admin with settings.manage.
import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
export interface ConfigItem { key: string; min: number; max: number; default: number; value: number; customized: boolean }
/** إعداد مش رقمي (bool/enum/string_list) — بيتعرض في الشاشة للعلم، مش بيتعدّل من محرر الأرقام. */
export interface ConfigFlag { key: string; type: 'bool'|'enum'|'string_list'; value: boolean|string|string[]; customized: boolean }
export interface SettingsGroup { ints: ConfigItem[]; flags: ConfigFlag[]; invalidKeys: string[] }
export const canEditFinanceSettings = (me: Me) => (me.user.role === 'owner' || me.user.role === 'admin') && permissionScope(me, 'settings.manage') === 'all';
const bad = () => new HttpError(500, 'internal');
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
export async function loadFinanceSettings(me: Me, signal: AbortSignal, group = 'finance'): Promise<ConfigItem[]> {
  return (await loadSettingsGroup(me, signal, group)).ints;
}
/**
 * ٩ ديسمبر ٢٠٢٦ (أحمد ٦:٠٢ ص): البنود غير الرقمية مكانتش بتتعرض خالص (كانت بتوقّع الشاشة قبل الإصلاح،
 * وبعديه بقت بتتخطى بهدوء) — و`finance.refunds_enabled` مفتاح حقيقي مالوش أي واجهة.
 * دلوقتي بترجع مع البنود الرقمية، ومعاها `invalid_keys` اللي السيرفر بيقول فيها أي صف محفوظ بايظ
 * (القاعدة: صف بايظ ميكسرش المجموعة، لكنه بيتقال للموظف بدل ما يفتكر القسم كله بايظ).
 */
export async function loadSettingsGroup(me: Me, signal: AbortSignal, group = 'finance'): Promise<SettingsGroup> {
  if (!canEditFinanceSettings(me)) throw new HttpError(403, 'forbidden');
  const r = await api<{ settings?: unknown; invalid_keys?: unknown }>('GET', '/settings/config?group=' + encodeURIComponent(group), undefined, signal);
  if (!r || !Array.isArray(r.settings)) throw bad();
  // ٩ ديسمبر ٢٠٢٦: بند واحد مش رقمي (زي `finance.refunds_enabled` bool) كان بيرمي 500 ويضيّع القسم كله.
  // الشاشة دي محرر أرقام، فبنود غير int بتتخطى بهدوء — والعقد الرقمي بيتحقق على بنود int بس.
  const items: ConfigItem[] = [], flags: ConfigFlag[] = [];
  for (const x of r.settings as Record<string, unknown>[]) {
    if (typeof x.key !== 'string' || !x.key.startsWith(group + '.') || typeof x.customized !== 'boolean') throw bad();
    const type = x.type === undefined ? 'int' : x.type; // ردود قديمة مكانت بتبعت نوع
    if (type === 'bool' || type === 'enum' || type === 'string_list') {
      if (type === 'bool' && typeof x.value !== 'boolean') throw bad();
      if (type === 'enum' && typeof x.value !== 'string') throw bad();
      if (type === 'string_list' && !Array.isArray(x.value)) throw bad();
      flags.push({ key: x.key, type, value: x.value as ConfigFlag['value'], customized: x.customized });
      continue;
    }
    if (type !== 'int') throw bad();
    if (!int(x.min) || !int(x.max) || !int(x.default) || !int(x.value)) throw bad();
    items.push({ key: x.key, min: x.min, max: x.max, default: x.default, value: x.value, customized: x.customized });
  }
  const invalidKeys = Array.isArray(r.invalid_keys) ? (r.invalid_keys as unknown[]).filter((k): k is string => typeof k === 'string') : [];
  return { ints: items, flags, invalidKeys };
}
export function saveFinanceSetting(me: Me, item: ConfigItem, value: number, reason: string) {
  if (!canEditFinanceSettings(me)) throw new HttpError(403, 'forbidden');
  return api('PATCH', '/settings/config/' + encodeURIComponent(item.key), { value, expected_value: item.value, reason });
}
