// المرحلة ٤ — الإيميل: المتابعة من يوم ٧ لأرقام +1 (CLAUDE.md §١٠ «قيد واتساب على أمريكا»)، إيميل لينك الدفع، وتذكير المتأخرات.
// - كل حاجة مقفولة افتراضيًا ومتفعلة من الإعدادات. الإرسال job بعد الطلب (Gmail) — مفيش اتصال جوه طلب المستخدم.
// - السجل (email_log) مفيهوش عنوان ولا نص: العنوان والاسم بيتقروا من الكارت وقت الإرسال بس.
// - أسرة عليها contact_opt_out (CLAUDE.md §٧ قاعدة ٨) أو اتخفت أو اتقفلت ← مبيتبعتلهاش حاجة. كل إيميل متابعة فيه لينك إلغاء.
import { ApiError, type Authorization } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { EventHandler, HandlerCtx, JobRunner, PeriodicHook, RouteHandler, Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import { readJsonObject } from '../../shared/body';
import { readConfigs } from '../../config/read';
import { signLink, verifyLink } from '../../worker/signed-links';
import { systemAlertStatements } from '../../worker/alerts';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, mergePath } from '../families/queries';
import { invoiceRows } from '../billing/queries';
import { EMAIL_RE, GmailError } from '../../integrations/gmail';
import { gmailSender, siteOrigin } from './connection';

export const EMAIL_SEND_JOB = 'email.send';
export const SEND_BATCH = 20;
export const MAX_ATTEMPTS = 5;
/** المتابعة لحد المرحلة دي بس (قبل الاشتراك). بعد كده الشغل مع الأسرة مش متابعة بيع. */
export const FOLLOWUP_STAGES = ['new_conversation', 'qualified', 'trial_booked', 'trial_attended', 'offer_sent'] as const;
export const FOLLOWUP_DAILY_LIMIT = 100;
export const TEMPLATE_KEYS = ['followup_1', 'followup_2', 'payment_link', 'overdue_reminder', 'portal_login'] as const;
type TemplateKey = (typeof TEMPLATE_KEYS)[number];
type Kind = 'followup' | 'payment_link' | 'overdue_reminder';
type Skip = 'opt_out' | 'no_email' | 'family_closed' | 'family_anonymized' | 'not_configured' | 'disabled' | 'stale' | 'replied';

const invalid = (m: string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', m, reason, field); };
export interface Ctx { db: D1Database; tx: Tx; auth: Authorization; now: Date }

// ===== القوالب (المالك والإدارة) =====
function admin(ctx: Ctx) {
  const p = ctx.auth.principal;
  if (ctx.auth.permission !== 'settings.manage' || ctx.auth.scope !== 'all' || p.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin')) throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
}
export async function listTemplates(ctx: Ctx) {
  admin(ctx);
  return { templates: (await ctx.db.prepare('SELECT template_key, category, subject, body, updated_at FROM email_templates WHERE deleted_at IS NULL ORDER BY template_key').all()).results };
}
export async function updateTemplate(ctx: Ctx, key: string, input: Record<string, unknown>) {
  admin(ctx);
  if (!(TEMPLATE_KEYS as readonly string[]).includes(key)) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (Object.keys(input).some((k) => k !== 'subject' && k !== 'body')) invalid('unexpected fields', 'field_unknown');
  const row = await ctx.db.prepare('SELECT id, category, subject, body, updated_at FROM email_templates WHERE template_key = ?1 AND deleted_at IS NULL').bind(key).first<{ id: string; category: string; subject: string; body: string; updated_at: string }>();
  if (!row) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  // PATCH = دمج جزئي: الحقل اللي مش مبعوت بيفضل زي ما هو (مش بيترجع فاضي ويكسر القالب).
  const subject = input.subject === undefined ? row.subject : typeof input.subject === 'string' ? input.subject.trim() : '';
  const body = input.body === undefined ? row.body : typeof input.body === 'string' ? input.body.trim() : '';
  if (!subject || subject.length > 150 || /[\r\n]/.test(subject)) invalid('subject: one line, up to 150 characters', 'field_too_long', 'subject');
  if (!body || body.length > 4000) invalid('body: up to 4000 characters', 'field_too_long', 'body');
  // إيميل تسويقي من غير لينك إلغاء = مخالفة (CAN-SPAM) — بنرفضه.
  if (row.category === 'marketing' && !body.includes('{unsubscribe_link}')) invalid('marketing emails must keep {unsubscribe_link}', 'field_required', 'body');
  if ((key === 'payment_link' || key === 'portal_login') && !body.includes('{link}')) invalid('this email must keep {link}', 'field_required', 'body');
  ctx.tx.expect('email_templates', row.id, row.updated_at);
  ctx.tx.run('UPDATE email_templates SET subject = ?2, body = ?3, updated_by = ?4, updated_at = ?5 WHERE id = ?1 AND updated_at = ?6', [row.id, subject, body, ctx.tx.actor, ctx.now.toISOString(), row.updated_at],
    { entity: 'email_templates', entityId: row.id, action: 'update', before: { subject: row.subject }, after: { subject, body_length: body.length } });
  await ctx.tx.commit();
  return listTemplates(ctx);
}

// ===== الطابور =====
function queue(tx: HandlerCtx['tx'], familyId: string, kind: Kind, template: Exclude<TemplateKey, 'portal_login'>, refId: string | null, dedupe: string, now: Date) {
  const id = ulid(), at = now.toISOString();
  tx.run(`INSERT INTO email_log (id, family_id, kind, template_key, ref_id, dedupe_key, status, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'queued', ?7, ?8, ?7) ON CONFLICT (dedupe_key) DO NOTHING`,
    [id, familyId, kind, template, refId, dedupe, at, tx.actor], { entity: 'email_log', entityId: id, action: 'queue', after: { kind, template_key: template } });
}
const canonical = async (db: D1Database, id: string) => { const p = await mergePath(db, id); return p[p.length - 1]!; };

/** أتمتة: لينك دفع اتفتح ← إيميل باللينك (رسالة خدمة) لو متفعل. */
export const onPaylinkOpened: EventHandler<'paylink.opened'> = async (e, { env, tx, now }) => {
  const cfg = await readConfigs(env.DB, ['integrations.email_payment_link']);
  if (cfg['integrations.email_payment_link'] !== 1) return;
  queue(tx, await canonical(env.DB, e.payload.familyId), 'payment_link', 'payment_link', e.payload.linkId, 'paylink:' + e.payload.linkId, now);
};
/** أتمتة: فاتورة اتأخرت ← تذكير بالإيميل (رسالة خدمة) لو متفعل. */
export const onInvoiceOverdue: EventHandler<'invoice.overdue'> = async (e, { env, tx, now }) => {
  const cfg = await readConfigs(env.DB, ['integrations.email_overdue_reminder']);
  if (cfg['integrations.email_overdue_reminder'] !== 1) return;
  queue(tx, await canonical(env.DB, e.payload.familyId), 'overdue_reminder', 'overdue_reminder', e.payload.invoiceId, 'overdue:' + e.payload.invoiceId, now);
};

/**
 * Cron اليومي: متابعة بالإيميل للأسر اللي رقمها +1 والواتساب ساكت من N يوم (الشباك اتقفل والتسويقي ممنوع لأمريكا).
 * مرة كل M يوم بحد أقصى K إيميل للأسرة، ومن غير تكرار لو الـ Cron اتشغل مرتين (dedupe_key برقم الإيميل).
 */
export async function followupDaily(ctx: HandlerCtx & { today: string }) {
  const { env, tx, now } = ctx;
  const cfg = await readConfigs(env.DB, ['crm_sales.email_followup_enabled', 'crm_sales.email_followup_after_days', 'crm_sales.email_followup_every_days', 'crm_sales.email_followup_max']);
  if (cfg['crm_sales.email_followup_enabled'] !== 1) return;
  if (!(await gmailSender(env))) return;
  const quietSince = new Date(now.getTime() - cfg['crm_sales.email_followup_after_days'] * 86_400_000).toISOString();
  const lastBefore = new Date(now.getTime() - cfg['crm_sales.email_followup_every_days'] * 86_400_000).toISOString();
  const rows = (await env.DB.prepare(
    `SELECT f.id,
       (SELECT COUNT(*) FROM email_log l WHERE l.family_id = f.id AND l.kind = 'followup') AS sent
     FROM families f
     LEFT JOIN whatsapp_windows w ON w.family_id = f.id
     WHERE f.merged_into_id IS NULL AND f.deleted_at IS NULL AND f.anonymized_at IS NULL AND f.contact_opt_out = 0 AND f.out_of_market = 0
       AND f.email IS NOT NULL AND f.stage_key IN (SELECT value FROM json_each(?1))
       AND EXISTS (SELECT 1 FROM family_contacts c WHERE c.family_id = f.id AND c.deleted_at IS NULL AND c.phone_e164 LIKE '+1%')
       AND COALESCE(w.last_client_msg_at, f.created_at) <= ?2
       AND (SELECT COUNT(*) FROM email_log l WHERE l.family_id = f.id AND l.kind = 'followup') < ?3
       AND NOT EXISTS (SELECT 1 FROM email_log l WHERE l.family_id = f.id AND l.kind = 'followup' AND l.created_at > ?4)
     ORDER BY f.id LIMIT ?5`,
  ).bind(JSON.stringify(FOLLOWUP_STAGES), quietSince, cfg['crm_sales.email_followup_max'], lastBefore, FOLLOWUP_DAILY_LIMIT).all<{ id: string; sent: number }>()).results;
  for (const r of rows) {
    const n = r.sent + 1;
    queue(tx, r.id, 'followup', n === 1 ? 'followup_1' : 'followup_2', null, `followup:${r.id}:${n}`, now);
  }
}

// ===== الإرسال (job) =====
interface QueuedRow { id: string; family_id: string; kind: Kind; template_key: TemplateKey; ref_id: string | null; created_at: string; attempts: number }
interface FamilyFacts { closed: boolean; anonymized: boolean; optOut: boolean; email: string | null; firstName: string; lastClientAt: string | null }
async function familyFacts(db: D1Database, id: string): Promise<FamilyFacts | null> {
  const f = await db.prepare('SELECT f.parent_name, f.email, f.contact_opt_out, f.anonymized_at, f.merged_into_id, f.deleted_at, w.last_client_msg_at FROM families f LEFT JOIN whatsapp_windows w ON w.family_id = f.id WHERE f.id = ?1').bind(id)
    .first<{ parent_name: string | null; email: string | null; contact_opt_out: number; anonymized_at: string | null; merged_into_id: string | null; deleted_at: string | null; last_client_msg_at: string | null }>();
  if (!f) return null;
  const email = f.email?.trim().toLowerCase() ?? null;
  return {
    closed: !!f.merged_into_id || !!f.deleted_at, anonymized: !!f.anonymized_at, optOut: f.contact_opt_out === 1,
    email: email && EMAIL_RE.test(email) ? email : null,
    // الاسم الأول بس (أقل بيانات في الرسالة).
    firstName: (f.parent_name ?? '').trim().split(/\s+/)[0]?.slice(0, 40) || 'there', lastClientAt: f.last_client_msg_at,
  };
}
const money = (minor: number, currency: string) => (currency === 'USD' ? '$' : currency + ' ') + (minor / 100).toFixed(2);
export function render(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(parent_first_name|amount|link|due_date|unsubscribe_link)\}/g, (_, k: string) => vars[k] ?? '');
}

/** المتغيرات حسب النوع — null = الإيميل مبقاش له لازمة (stale). */
async function contentVars(db: D1Database, row: QueuedRow): Promise<Record<string, string> | null> {
  if (row.kind === 'payment_link') {
    const l = await db.prepare("SELECT url, amount, currency, status FROM payment_links WHERE id = ?1").bind(row.ref_id).first<{ url: string | null; amount: number; currency: string; status: string }>();
    if (!l || l.status !== 'open' || !l.url) return null;
    return { link: l.url, amount: money(l.amount, l.currency) };
  }
  if (row.kind === 'overdue_reminder') {
    const [i] = await invoiceRows(db, [row.ref_id ?? '']);
    if (!i || !(i.status === 'open' || i.status === 'partial') || i.total - i.allocated <= 0) return null;
    const due = await db.prepare('SELECT due_date FROM invoices WHERE id = ?1').bind(i.id).first<{ due_date: string | null }>();
    const l = await db.prepare("SELECT url FROM payment_links WHERE invoice_id = ?1 AND status = 'open' ORDER BY created_at DESC LIMIT 1").bind(i.id).first<{ url: string }>();
    return { amount: money(i.total - i.allocated, i.currency), due_date: due?.due_date ?? '', link: l?.url ? 'Pay securely through PayPal: ' + l.url : '' };
  }
  return {};
}

export const runSend: JobRunner = async (_job, ctx) => {
  const checkpoint = ctx.checkpoint;
  if (!checkpoint) throw new Error('email delivery requires runtime checkpoint');
  const { env, tx, now } = ctx, at = now.toISOString(), db = env.DB;
  const rows = (await db.prepare(
    `SELECT id, family_id, kind, template_key, ref_id, created_at, attempts FROM email_log WHERE status = 'queued' AND deleted_at IS NULL AND (next_attempt_at IS NULL OR next_attempt_at <= ?1) ORDER BY id LIMIT ?2`,
  ).bind(at, SEND_BATCH).all<QueuedRow>()).results;
  if (!rows.length) return { cursor: null, done: true };
  const skip = (id: string, reason: Skip) => tx.run("UPDATE email_log SET status = 'skipped', skip_reason = ?2, updated_at = ?3 WHERE id = ?1 AND status = 'queued'", [id, reason, at],
    { entity: 'email_log', entityId: id, action: 'skip', after: { reason } });
  const sender = await gmailSender(env);
  if (!sender) { for (const r of rows) skip(r.id, 'not_configured'); return { cursor: 'not_configured', done: true }; }
  const origin = await siteOrigin(db);
  const templates = new Map((await db.prepare('SELECT template_key, subject, body FROM email_templates WHERE deleted_at IS NULL').all<{ template_key: string; subject: string; body: string }>()).results.map((t) => [t.template_key, t]));
  let failed = 0, lastErr = '';
  for (const row of rows) {
    const fam = await canonical(db, row.family_id);
    const f = await familyFacts(db, fam);
    if (!f || f.closed) { skip(row.id, 'family_closed'); continue; }
    if (f.anonymized) { skip(row.id, 'family_anonymized'); continue; }
    if (f.optOut) { skip(row.id, 'opt_out'); continue; }
    if (!f.email) { skip(row.id, 'no_email'); continue; }
    // ولي الأمر رد على الواتساب بعد ما المتابعة اتحطت في الطابور ← مبقاش لها لازمة.
    if (row.kind === 'followup' && f.lastClientAt && f.lastClientAt > row.created_at) { skip(row.id, 'replied'); continue; }
    const vars = await contentVars(db, row);
    if (!vars) { skip(row.id, 'stale'); continue; }
    const tpl = templates.get(row.template_key);
    if (!tpl) { skip(row.id, 'disabled'); continue; }
    const unsub = origin ? await signLink(env, 'unsubscribe', fam) : null;
    const unsubUrl = unsub ? origin + '/unsubscribe?t=' + encodeURIComponent(unsub) : '';
    // إيميل تسويقي من غير لينك إلغاء ميتبعتش.
    if (row.kind === 'followup' && !unsubUrl) { skip(row.id, 'not_configured'); continue; }
    const all = { parent_first_name: f.firstName, unsubscribe_link: unsubUrl, ...vars };
    // Persist the attempt before crossing the provider boundary; an uncertain outcome is never automatically replayed.
    const attempts = row.attempts + 1, marker = 'delivery_unconfirmed';
    await checkpoint(t => {
      t.assert("SELECT 1 FROM email_log WHERE id=?1 AND family_id=?2 AND status='queued' AND attempts=?3 AND deleted_at IS NULL AND (next_attempt_at IS NULL OR next_attempt_at<=?4)", [row.id, row.family_id, row.attempts, at]);
      t.assert("SELECT 1 FROM families f LEFT JOIN whatsapp_windows w ON w.family_id=f.id WHERE f.id=?1 AND f.merged_into_id IS NULL AND f.deleted_at IS NULL AND f.anonymized_at IS NULL AND f.contact_opt_out=0 AND lower(trim(f.email))=?2 AND (?3<>'followup' OR w.last_client_msg_at IS NULL OR w.last_client_msg_at<=?4)", [fam, f.email, row.kind, row.created_at]);
      t.run("UPDATE email_log SET status='failed', attempts=?2, last_error=?3, next_attempt_at=NULL, updated_at=?4 WHERE id=?1", [row.id, attempts, marker, at], { entity:'email_log', entityId:row.id, action:'delivery_attempt', after:{attempts} });
    });
    const finish = (write: (t: HandlerCtx['tx']) => void) => checkpoint(t => {
      t.assert("SELECT 1 FROM email_log WHERE id=?1 AND status='failed' AND attempts=?2 AND last_error=?3 AND deleted_at IS NULL", [row.id, attempts, marker]); write(t);
    });
    let result: {id:string|null};
    try { result = await sender.client.send({ fromAddress: sender.fromAddress, fromName: sender.fromName, to: f.email, subject: render(tpl.subject, all).replace(/[\r\n]+/g, ' '), text: render(tpl.body, all), listUnsubscribe: unsubUrl || null }); }
    catch (e) {
      const err = e instanceof GmailError ? e : new GmailError('network', true, true);
      const final = err.deliveryUncertain || !err.retryable || attempts >= MAX_ATTEMPTS;
      const errCode = err.deliveryUncertain ? marker : err.code === 'recipient_not_allowed' ? 'staging_recipient_not_allowed' : err.code.slice(0,120);
      if (final) { failed++; lastErr = errCode; }
      await finish(t => { t.run("UPDATE email_log SET status=?2, last_error=?3, next_attempt_at=?4, updated_at=?5 WHERE id=?1", [row.id, final?'failed':'queued', errCode, final?null:new Date(now.getTime()+5*60_000*2**Math.min(attempts,6)).toISOString(),at], {entity:'email_log',entityId:row.id,action:final?'failed':'retry_later',after:{error:errCode,attempts}}); });
      if (err.code==='invalid_grant'||err.code==='unauthorized') break;
      continue;
    }
    await finish(t => { t.run("UPDATE email_log SET status='sent', sent_at=?2, external_id=?3, last_error=NULL, updated_at=?2 WHERE id=?1", [row.id,at,result.id], {entity:'email_log',entityId:row.id,action:'sent',after:{kind:row.kind}}); });
  }
  if (failed) {
    await db.batch(systemAlertStatements(db, { dedupeKey: 'email_failed:' + cairoToday(now), title: `إرسال الإيميل فشل (${lastErr}) — راجع ربط Gmail في الإعدادات`, actor: tx.actor, now }))
      .catch(() => console.error('email alert failed'));
  }
  return { cursor: null, done: rows.length < SEND_BATCH, processed: rows.length };
};
runSend.deliveryCheckpoint = true;

/** كل ٥ دقايق: لو فيه إيميلات مستنية ← job إرسال (واحد بس في نفس الوقت). */
export const emailKick: PeriodicHook = async ({ env, tx, now }) => {
  const uncertain = await env.DB.prepare("SELECT 1 FROM email_log WHERE status='failed' AND last_error='delivery_unconfirmed' AND deleted_at IS NULL AND updated_at<=?1 LIMIT 1").bind(new Date(now.getTime()-5*60_000).toISOString()).first();
  if (uncertain) await env.DB.batch(systemAlertStatements(env.DB, {dedupeKey:'email_unconfirmed:'+cairoToday(now),title:'Email delivery unconfirmed — reconcile provider history before retrying',actor:tx.actor,now}));
  const due = await env.DB.prepare("SELECT 1 FROM email_log WHERE status = 'queued' AND deleted_at IS NULL AND (next_attempt_at IS NULL OR next_attempt_at <= ?1) LIMIT 1").bind(now.toISOString()).first();
  if (!due) return;
  const active = await env.DB.prepare("SELECT 1 FROM jobs WHERE type = ?1 AND status IN ('queued', 'running') AND deleted_at IS NULL LIMIT 1").bind(EMAIL_SEND_JOB).first();
  if (!active) tx.enqueueJob(EMAIL_SEND_JOB, {});
};

// ===== الخصوصية =====
export const onFamilyMerged: EventHandler<'family.merged'> = async (e, { env, tx, now }) => {
  const S = e.payload.sourceFamilyId;
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM email_log WHERE family_id = ?1').bind(S).first<{ n: number }>();
  if (!n?.n) return;
  const final = await canonical(env.DB, S);
  if (final === S) return;
  tx.assert(CANONICAL_FAMILY_SQL, [final]);
  tx.run('UPDATE email_log SET family_id = ?2, updated_at = ?3 WHERE family_id = ?1', [S, final, now.toISOString()],
    { entity: 'email_log', entityId: final, action: 'merge', after: { source_family_id: S, rows: n.n } });
};
/** مفيش عمود شخصي في السجل؛ أي إيميل لسه مستني بيتخطى. */
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (e, { env, tx, now }) => {
  const ids = [e.payload.familyId, ...(await env.DB.prepare(`SELECT id FROM families WHERE id IN ${FAMILY_AND_MERGED_SQL}`).bind(e.payload.familyId).all<{ id: string }>()).results.map((r) => r.id)];
  const list = JSON.stringify([...new Set(ids)]);
  const q = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_log WHERE status = 'queued' AND family_id IN (SELECT value FROM json_each(?1))").bind(list).first<{ n: number }>();
  if (!q?.n) return;
  tx.run("UPDATE email_log SET status = 'skipped', skip_reason = 'family_anonymized', updated_at = ?2 WHERE status = 'queued' AND family_id IN (SELECT value FROM json_each(?1))",
    [list, now.toISOString()], { entity: 'email_log', entityId: e.payload.familyId, action: 'anonymize', after: { rows: q.n } });
};

// ===== إلغاء الاشتراك (لينك موقّع في الإيميل) =====
/** route عام بـ guard signed_link. الرد ثابت دايمًا (مفيش كشف إذا الكارت موجود ولا لأ). */
export const unsubscribe: RouteHandler = async (c) => {
  const b = await readJsonObject(c.req.raw);
  if (Object.keys(b).some((k) => k !== 't')) throw new ApiError('validation', REASON_TEXT.client_out_of_date, 'client_out_of_date');
  const familyId = await verifyLink(c.env, 'unsubscribe', b.t);
  if (!familyId) throw new ApiError('unauthorized', REASON_TEXT.link_invalid, 'link_invalid');
  const live = await c.env.DB.prepare('SELECT 1 FROM families WHERE id = ?1').bind(familyId).first();
  if (live) {
    c.var.tx.emit('family.optOutRequested', { familyId, source: 'email_unsubscribe' });
    await c.var.tx.commit();
  }
  return c.json({ ok: true });
};
