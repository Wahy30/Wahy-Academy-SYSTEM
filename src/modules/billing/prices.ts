// Packages and prices screen (Ahmed, 29 Nov 2026: "prices are confirmed inside the system, with a place to set packages and prices").
// price_list stays the only home of prices. A price row is never edited: a new price = a new row with its own effective_from.
// Unconfirmed rows can be withdrawn (soft delete) while no subscription uses them; confirmation stays owner-only (price-confirmation.ts).
import { CURRENCIES, type Currency } from '../../contracts/types';
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError } from '../../contracts/api';
import { ulid } from '../../shared/ulid';
import { cairoToday, isIsoDate } from '../../shared/time';
import type { Ctx } from './service';
import { fields, ledgerAuth, guardActor } from './ledger-common';
import { conflict, invalid } from './validation';
import { listPackages } from '../subscriptions/queries';

export const MAX_PRICE_MINOR = 100_000_000; // 1,000,000.00 per month: a typing guard, not a business limit.
const LIST_SQL = `SELECT p.id,p.package_id,k.key AS package_key,k.lesson_minutes,k.lessons_per_week,k.active AS package_active,p.currency,p.amount,p.effective_from,p.created_at,p.created_by,p.updated_at,p.confirmed_by,p.confirmed_at,
  (SELECT COUNT(*) FROM subscriptions s WHERE s.price_list_id=p.id) AS used_by
 FROM price_list p JOIN packages k ON k.id=p.package_id AND k.deleted_at IS NULL WHERE p.deleted_at IS NULL ORDER BY k.lesson_minutes,k.lessons_per_week,p.currency,p.effective_from DESC LIMIT 501`;
interface PriceRow { id: string; package_id: string; package_key: string; lesson_minutes: number; lessons_per_week: number; package_active: number; currency: Currency; amount: number; effective_from: string; created_at: string; created_by: string | null; updated_at: string; confirmed_by: string | null; confirmed_at: string | null; used_by: number }

/** All live price rows, with which one is current per (package, currency) on today's Cairo date. */
export async function listPrices(ctx: Ctx) {
  await ledgerAuth(ctx);
  const rows = (await ctx.db.prepare(LIST_SQL).all<PriceRow>()).results;
  if (rows.length > 500) return conflict('price list exceeds 500 rows');
  const today = cairoToday(ctx.now), current = new Map<string, string>();
  for (const r of rows) { const k = r.package_id + ':' + r.currency; if (r.effective_from <= today && !current.has(k)) current.set(k, r.id); }
  const packages = (await listPackages(ctx.db)).map((p) => ({ id: p.id, key: p.key, lesson_minutes: p.lesson_minutes, lessons_per_week: p.lessons_per_week, active: p.active === 1, updated_at: p.updated_at ?? null }));
  return {
    today, packages,
    rows: rows.map((r) => ({
      id: r.id, package_id: r.package_id, package_key: r.package_key, lesson_minutes: r.lesson_minutes, lessons_per_week: r.lessons_per_week, package_active: r.package_active === 1,
      currency: r.currency, amount: r.amount, effective_from: r.effective_from, updated_at: r.updated_at,
      confirmed: r.confirmed_at !== null, confirmed_at: r.confirmed_at, in_use: r.used_by > 0,
      state: r.effective_from > today ? 'scheduled' : current.get(r.package_id + ':' + r.currency) === r.id ? 'current' : 'past',
    })),
  };
}

const PACKAGE_SQL = 'SELECT id,active FROM packages WHERE id=?1 AND deleted_at IS NULL';
/** New price version. effective_from must be today or later (Cairo), so past invoices and subscriptions never move. */
export async function createPrice(ctx: Ctx, input: unknown) {
  const actor = await ledgerAuth(ctx), v = fields(input, ['package_id', 'currency', 'amount', 'effective_from']);
  if (typeof v.package_id !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(v.package_id)) return invalid('invalid package');
  if (!(CURRENCIES as readonly unknown[]).includes(v.currency)) return invalid('invalid currency');
  if (typeof v.amount !== 'number' || !Number.isSafeInteger(v.amount) || v.amount <= 0 || v.amount > MAX_PRICE_MINOR) return invalid('amount must be a positive integer in minor units');
  if (!isIsoDate(v.effective_from)) return invalid('effective_from must be YYYY-MM-DD');
  const today = cairoToday(ctx.now);
  if (v.effective_from < today) return invalid('سعر جديد مينفعش يبدأ من تاريخ في الماضي ('+today+' بتوقيت القاهرة). اختار النهاردة أو تاريخ جاي.','field_invalid_format','effective_from');
  const pkg = await ctx.db.prepare(PACKAGE_SQL).bind(v.package_id).first<{ id: string; active: number }>();
  if (!pkg) throw new ApiError('not_found', REASON_TEXT.booking_package_missing, 'booking_package_missing');
  if (pkg.active !== 1) return conflict('package is not active');
  const dup = 'SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM price_list WHERE package_id=?1 AND currency=?2 AND effective_from=?3 AND deleted_at IS NULL)';
  const args = [v.package_id, v.currency, v.effective_from];
  if (!await ctx.db.prepare(dup).bind(...args).first()) return conflict('a price for this package, currency and date already exists','duplicate_record');
  guardActor(ctx, actor);
  ctx.tx.assert(dup, args, 'price_changed');
  ctx.tx.assert("SELECT 1 FROM packages WHERE id=?1 AND active=1 AND deleted_at IS NULL", [v.package_id], 'price_changed');
  const id = ulid(), at = ctx.now.toISOString();
  const row = { id, package_id: v.package_id, currency: v.currency as Currency, amount: v.amount, effective_from: v.effective_from };
  ctx.tx.run('INSERT INTO price_list (id,package_id,currency,amount,effective_from,created_at,created_by,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?6)',
    [id, row.package_id, row.currency, row.amount, row.effective_from, at, actor[0]!], { entity: 'price_list', entityId: id, action: 'create', after: row });
  try { await ctx.tx.commit(); } catch (e) { if (e instanceof ApiError && e.code === 'conflict' || /UNIQUE constraint failed: price_list|billing_price_confirmation_/i.test(String(e))) return conflict('price conflict; reload'); throw e; }
  return { ...row, updated_at: at, confirmed: false };
}

/** Withdraw an unconfirmed, unused price (typo fix). Confirmed or used rows are history and stay. */
export async function withdrawPrice(ctx: Ctx, id: string, input: unknown) {
  if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(id)) return invalid('invalid price reference');
  const actor = await ledgerAuth(ctx), v = fields(input, ['expected_updated_at']);
  const p = await ctx.db.prepare('SELECT id,package_id,currency,amount,effective_from,updated_at,confirmed_at FROM price_list WHERE id=?1 AND deleted_at IS NULL').bind(id).first<{ id: string; updated_at: string; confirmed_at: string | null }>();
  if (!p) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (p.confirmed_at !== null) return conflict('confirmed price cannot be withdrawn');
  if (v.expected_updated_at !== p.updated_at) return conflict('price changed; reload');
  const free = 'SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM subscriptions WHERE price_list_id=?1)';
  if (!await ctx.db.prepare(free).bind(id).first()) return conflict('price is used by a subscription');
  guardActor(ctx, actor);
  ctx.tx.assert(free, [id], 'price_changed');
  ctx.tx.assert('SELECT 1 FROM price_list WHERE id=?1 AND updated_at=?2 AND confirmed_at IS NULL AND deleted_at IS NULL', [id, p.updated_at], 'price_changed');
  const at = ctx.now.toISOString();
  ctx.tx.run('UPDATE price_list SET deleted_at=?2,updated_at=?2 WHERE id=?1', [id, at], { entity: 'price_list', entityId: id, action: 'withdraw', before: p, after: { ...p, deleted_at: at, updated_at: at } });
  try { await ctx.tx.commit(); } catch (e) { if (e instanceof ApiError && e.code === 'conflict' || /billing_price_confirmation_/i.test(String(e))) return conflict('price conflict; reload'); throw e; }
  return { id, withdrawn_at: at };
}
