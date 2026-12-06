// Packages and prices screen client. Owner/admin only; confirming a price stays owner-only on the server.
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';

export interface PackageView { id: string; key: string; lesson_minutes: number; lessons_per_week: number; active: boolean; updated_at: string | null }
export type PriceState = 'current' | 'scheduled' | 'past';
export interface PriceView { id: string; package_id: string; currency: Currency; amount: number; effective_from: string; updated_at: string; confirmed: boolean; confirmed_at: string | null; in_use: boolean; state: PriceState }
export interface PricesData { today: string; packages: PackageView[]; rows: PriceView[] }

export const canManagePrices = (me: Me) => (me.user.role === 'owner' || me.user.role === 'admin') && permissionScope(me, 'billing.read') === 'all' && permissionScope(me, 'billing.recordPayment') === 'all';
export const canConfirmPrices = (me: Me) => me.user.role === 'owner' && canManagePrices(me);
export const canTogglePackages = (me: Me) => canManagePrices(me) && permissionScope(me, 'settings.manage') === 'all';
const denied = () => new HttpError(403, 'forbidden'), malformed = () => new HttpError(500, 'internal');
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const day = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const STATES: readonly string[] = ['current', 'scheduled', 'past'];

export async function loadPrices(me: Me, signal: AbortSignal): Promise<PricesData> {
  if (!canManagePrices(me)) throw denied();
  const raw = await api<Record<string, unknown>>('GET', '/billing/prices', undefined, signal);
  if (!raw || !day(raw.today) || !Array.isArray(raw.packages) || !Array.isArray(raw.rows)) throw malformed();
  const packages = raw.packages.map((x: Record<string, unknown>) => {
    if (!str(x.id) || !str(x.key) || typeof x.lesson_minutes !== 'number' || typeof x.lessons_per_week !== 'number' || typeof x.active !== 'boolean' || !(x.updated_at === null || str(x.updated_at))) throw malformed();
    return { id: x.id, key: x.key, lesson_minutes: x.lesson_minutes, lessons_per_week: x.lessons_per_week, active: x.active, updated_at: x.updated_at as string | null };
  });
  const rows = raw.rows.map((x: Record<string, unknown>) => {
    if (!str(x.id) || !str(x.package_id) || !(CURRENCIES as readonly unknown[]).includes(x.currency) || typeof x.amount !== 'number' || !Number.isSafeInteger(x.amount) || x.amount <= 0 || !day(x.effective_from) || !str(x.updated_at) || typeof x.confirmed !== 'boolean' || typeof x.in_use !== 'boolean' || !STATES.includes(x.state as string)) throw malformed();
    return { id: x.id, package_id: x.package_id, currency: x.currency as Currency, amount: x.amount, effective_from: x.effective_from, updated_at: x.updated_at, confirmed: x.confirmed, confirmed_at: (x.confirmed_at as string | null) ?? null, in_use: x.in_use, state: x.state as PriceState };
  });
  return { today: raw.today, packages, rows };
}
export function createPrice(me: Me, body: { package_id: string; currency: Currency; amount: number; effective_from: string }) {
  if (!canManagePrices(me)) throw denied();
  return api('POST', '/billing/prices', body);
}
export function confirmPrice(me: Me, p: PriceView) {
  if (!canConfirmPrices(me)) throw denied();
  return api('POST', '/billing/prices/' + encodeURIComponent(p.id) + '/confirm', { package_id: p.package_id, currency: p.currency, amount: p.amount, effective_from: p.effective_from, expected_updated_at: p.updated_at });
}
export function withdrawPrice(me: Me, p: PriceView) {
  if (!canManagePrices(me)) throw denied();
  return api('POST', '/billing/prices/' + encodeURIComponent(p.id) + '/withdraw', { expected_updated_at: p.updated_at });
}
export function setPackageActive(me: Me, pkg: PackageView, active: boolean) {
  if (!canTogglePackages(me) || pkg.updated_at === null) throw denied();
  return api('PATCH', '/subscriptions/packages/' + encodeURIComponent(pkg.id), { active, expected_updated_at: pkg.updated_at });
}
/** إنشاء باقة جديدة (طلب أحمد 5 ديسمبر): الشكل الجديد = باقة جديدة، والباقة القديمة تتوقف عن البيع. */
export function createPackage(me: Me, body: { lesson_minutes: number; lessons_per_week: number }) {
  if (!canTogglePackages(me)) throw denied();
  return api('POST', '/subscriptions/packages', body);
}
