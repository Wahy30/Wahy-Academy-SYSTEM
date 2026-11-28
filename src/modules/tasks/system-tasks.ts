// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import type { DailyHook } from '../../contracts/module';
import { addDays, CAIRO_TZ, cairoToday, zonedToUtc } from '../../shared/time';
import { createTask } from './service';

export const WHATSAPP_BUSINESS_REMINDER_DAYS = 14;
export const WHATSAPP_BUSINESS_REMINDER_PREFIX = 'wa_business_open:';
export const whatsappBusinessReminderKey = (today: string) => WHATSAPP_BUSINESS_REMINDER_PREFIX + today;

// The GLOB prefix bounds the search to this reminder series (';' is not allowed in tx.assert SQL).
// A completed reminder records human acknowledgement, not external app telemetry.
const REMINDER_DUE_SQL = `SELECT 1 WHERE NOT EXISTS (
  SELECT 1 FROM tasks WHERE dedupe_key GLOB 'wa_business_open:*'
  AND scope='system' AND type_key='system_alert' AND family_id IS NULL AND teacher_id IS NULL AND subscription_id IS NULL
  AND deleted_at IS NULL AND (status='open' OR (status='done' AND updated_at>=?1))
)`;

// One outstanding reminder at a time. Calendar days are evaluated in Cairo.
// Cancelled reminders do not acknowledge opening WhatsApp.
export const whatsappBusinessReminder: DailyHook = async ({env,tx,now}) => {
  const db = env.DB, today = cairoToday(now);
  const cutoff = zonedToUtc(addDays(today,1-WHATSAPP_BUSINESS_REMINDER_DAYS),'00:00',CAIRO_TZ).toISOString();
  if (!await db.prepare(REMINDER_DUE_SQL).bind(cutoff).first()) return;
  tx.assert(REMINDER_DUE_SQL,[cutoff]);
  await createTask(db,tx,{scope:'system',typeKey:'system_alert',suffix:'افتح واتساب بيزنس وأكد فتح التطبيق',dueAt:now.toISOString(),assigneeId:null,dedupeKey:whatsappBusinessReminderKey(today)},now);
};
