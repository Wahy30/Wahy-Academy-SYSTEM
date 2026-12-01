// Finance settings (registered class-2 settings in group finance). Owner/admin with settings.manage.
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
  return r.settings.map((x: Record<string, unknown>) => {
    if (typeof x.key !== 'string' || !x.key.startsWith(group + '.') || !int(x.min) || !int(x.max) || !int(x.default) || !int(x.value) || typeof x.customized !== 'boolean') throw bad();
    return { key: x.key, min: x.min, max: x.max, default: x.default, value: x.value, customized: x.customized };
  });
}
export function saveFinanceSetting(me: Me, item: ConfigItem, value: number, reason: string) {
  if (!canEditFinanceSettings(me)) throw new HttpError(403, 'forbidden');
  return api('PATCH', '/settings/config/' + encodeURIComponent(item.key), { value, expected_value: item.value, reason });
}
// Ledger source switches (A05). Owner only; the server re-checks the owner session and the version stamp.
export interface LedgerSource { code: string; active: boolean; updated_at: string }
export const canManageLedgerSources = (me: Me) => me.user.role === 'owner' && permissionScope(me, 'billing.recordPayment') === 'all';
export async function loadLedgerSources(me: Me, signal: AbortSignal): Promise<LedgerSource[]> {
  if (!canManageLedgerSources(me)) throw new HttpError(403, 'forbidden');
  const r = await api<{ sources?: unknown }>('GET', '/billing/ledger/sources', undefined, signal);
  if (!r || !Array.isArray(r.sources)) throw bad();
  return r.sources.map((x: Record<string, unknown>) => {
    if (typeof x.code !== 'string' || !/^[a-z0-9_]{1,64}$/.test(x.code) || typeof x.active !== 'boolean' || typeof x.updated_at !== 'string') throw bad();
    return { code: x.code, active: x.active, updated_at: x.updated_at };
  });
}
export function setLedgerSource(me: Me, source: LedgerSource, active: boolean) {
  if (!canManageLedgerSources(me)) throw new HttpError(403, 'forbidden');
  return api('POST', '/billing/ledger/sources/' + encodeURIComponent(source.code), { active, expected_updated_at: source.updated_at });
}
