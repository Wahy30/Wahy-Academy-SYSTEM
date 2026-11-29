// Task 7b — snapshot Cairo calendar dates per pause, never retroactively change an existing hold.
// After expiry, the reservation is released without ending the subscription.
// Staff-assisted return uses normal booking checks, preserving the existing package and agreed price.
// No additional enrollment procedure or automated family messaging.
import type { HandlerTx } from '../../contracts/module';
import { addDays, cairoToday } from '../../shared/time';
import { settingNumber } from '../core/queries';
import { PAUSE_SNAPSHOT_SQL, type SubscriptionRow } from './queries';

export const PAUSE_HOLD_DAYS_SETTING = 'subscriptions.pause_hold_days';
export const PAUSE_WARNING_DAY_SETTING = 'subscriptions.pause_warning_day';
export const PAUSE_HOLD_DAYS_DEFAULT = 30; // Unconfirmed, owner to confirm before production.
export const PAUSE_WARNING_DAY_DEFAULT = 23; // Unconfirmed, owner to confirm before production. Staff task only.
export async function pausePolicy(db: D1Database) {
  const [hold, warning] = await Promise.all([
    settingNumber(db, PAUSE_HOLD_DAYS_SETTING, PAUSE_HOLD_DAYS_DEFAULT),
    settingNumber(db, PAUSE_WARNING_DAY_SETTING, PAUSE_WARNING_DAY_DEFAULT),
  ]);
  const days = Math.min(366, hold);
  return { days, warningDay: Math.min(days - 1, warning) };
}
/**
 * Ahmed 29 Nov 2026: the hold length follows the agreement with the family. Staff may send an explicit hold end date;
 * the reminder task falls `subscription.pause_reminder_days_before` days before the earlier of return and hold end,
 * never before tomorrow and always before the hold ends.
 */
export function agreedPauseDates(start: Date, returnDate: string, holdUntil: string, reminderDaysBefore: number) {
  const day = cairoToday(start), tomorrow = addDays(day, 1), anchor = returnDate < holdUntil ? returnDate : holdUntil;
  let warningOn = addDays(anchor, -reminderDaysBefore);
  if (warningOn < tomorrow) warningOn = tomorrow;
  if (warningOn >= holdUntil) warningOn = addDays(holdUntil, -1);
  return { holdUntil, warningOn };
}
export function pauseDates(start: Date, policy: { days: number; warningDay: number }) {
  const day = cairoToday(start);
  return { holdUntil: addDays(day, policy.days), warningOn: addDays(day, policy.warningDay) };
}
export function assertPauseSnapshot(tx: HandlerTx, s: SubscriptionRow) {
  tx.assert(PAUSE_SNAPSHOT_SQL, [s.id, s.updated_at, s.pause_id, s.pause_hold_until, s.pause_warning_on, s.pause_warned_at, s.pause_released_on, s.pause_return_date]);
}
export function endPauseHold(tx: HandlerTx, s: SubscriptionRow) {
  if (s.pause_id && !s.pause_released_on) tx.emit('subscription.pauseHold', { subscriptionId: s.id, familyId: s.family_id, pauseId: s.pause_id, phase: 'ended' });
}
