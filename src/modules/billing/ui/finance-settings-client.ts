// Finance settings (registered class-2 settings in group finance). Owner/admin with settings.manage.
import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
export { canEditFinanceSettings, loadFinanceSettings, saveFinanceSetting, type ConfigItem } from '../../core/ui/config-settings-client';
const bad = () => new HttpError(500, 'internal');
// Ledger source switches (A05). Owner only; the server re-checks the owner session and the version stamp.
export interface LedgerSource { code: string; active: boolean; updated_at: string }
/** العرض بالصلاحية (المالك والمحاسب)؛ التشغيل والإقفال للمالك بس — زي السيرفر (قراءة Gate AC، كتابة Gate L). */
export const canReadLedgerSources = (me: Me) => permissionScope(me, 'billing.recordPayment') === 'all';
export const canSwitchLedgerSources = (me: Me) => me.user.role === 'owner' && canReadLedgerSources(me);
export async function loadLedgerSources(me: Me, signal: AbortSignal): Promise<LedgerSource[]> {
  if (!canReadLedgerSources(me)) throw new HttpError(403, 'forbidden');
  const r = await api<{ sources?: unknown }>('GET', '/billing/ledger/sources', undefined, signal);
  if (!r || !Array.isArray(r.sources)) throw bad();
  return r.sources.map((x: Record<string, unknown>) => {
    if (typeof x.code !== 'string' || !/^[a-z0-9_]{1,64}$/.test(x.code) || typeof x.active !== 'boolean' || typeof x.updated_at !== 'string') throw bad();
    return { code: x.code, active: x.active, updated_at: x.updated_at };
  });
}
export function setLedgerSource(me: Me, source: LedgerSource, active: boolean) {
  if (!canSwitchLedgerSources(me)) throw new HttpError(403, 'forbidden');
  return api('POST', '/billing/ledger/sources/' + encodeURIComponent(source.code), { active, expected_updated_at: source.updated_at });
}
