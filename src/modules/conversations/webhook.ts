// webhook respond.io: التوقيع بيتفحص قبل أي معالجة (guard webhook_signature — مستثنى من CSRF لأن التوقيع هو الحماية).
// الرفض: 401 + تنبيه للإدارة مرة في اليوم (CLAUDE.md §١٣ «webhook بيرفض = مهمة تنبيه»).
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { RouteGuard } from '../../contracts/module';
import { capBody } from '../../shared/body';
import { cairoToday } from '../../shared/time';
import { systemAlertStatements } from '../../worker/alerts';
import { RESPONDIO_SIGNATURE_HEADER, verifyRespondioSignature } from '../../integrations/respondio';
import { webhookKey } from './connection';

export const webhookSignatureGuard: RouteGuard = async (c) => {
  const now = new Date();
  const key = await webhookKey(c.env);
  const raw = await capBody(c.req.raw).catch(() => null);
  const ok = !!key && !!raw && (await verifyRespondioSignature(raw, c.req.header(RESPONDIO_SIGNATURE_HEADER) ?? null, key));
  if (ok) return;
  const db = c.env.DB, at = now.toISOString();
  // أول رفض في اليوم بس بيكتب (مفيش تضخيم كتابة من طلبات مزيفة).
  const recent = await db.prepare('SELECT last_webhook_rejected_at AS t FROM respondio_credentials WHERE id = ?1').bind('respondio').first<{ t: string | null }>();
  if (key && (!recent?.t || cairoToday(new Date(recent.t)) !== cairoToday(now))) {
    await db.batch([
      db.prepare('UPDATE respondio_credentials SET last_webhook_rejected_at = ?2 WHERE id = ?1').bind('respondio', at),
      ...systemAlertStatements(db, { dedupeKey: 'respondio_webhook_rejected:' + cairoToday(now), title: 'respond.io: webhook اترفض (توقيع غلط) — راجع مفتاح التوقيع في الإعدادات', actor: 'handler:conversations.webhookGuard', now }),
    ]).catch((e) => console.error('webhook reject alert', e instanceof Error ? e.name : 'error'));
  }
  throw new ApiError('unauthorized', REASON_TEXT.webhook_signature_invalid, 'webhook_signature_invalid');
};
