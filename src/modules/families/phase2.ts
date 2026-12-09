// families — المرحلة ٢ (أحمد، ٢٩ نوفمبر ٢٠٢٦):
// - أول رسالة من رقم جديد على respond.io ← كارت تلقائي (مصدر + خطوة جاية + مسؤول بالدور)، ورقم معروف ← الرسالة بتتربط بالكارت.
// - اقتراح الأولوية من المساعد بيتكتب هنا (الكاتب الوحيد لـ families)، والموظف هو اللي بيأكده.
// - طلب الترشيح (referral_asks) وموافقات آراء الأهالي (testimonial_consents).
import { ApiError, type ApiErrorReason, type Authorization } from '../../contracts/api';
import type { EventHandler } from '../../contracts/module';
import { readConfig } from '../../config/read';
import { normalizedText } from '../../shared/text';
import { REASON_TEXT } from '../../shared/reason-text';
import { ulid } from '../../shared/ulid';
import { activeUserIdsByRole } from '../core/queries';
import { getMessage } from '../conversations/queries';
import { queueFamily } from './create-ops';
import { PRIORITIES, PRIORITY_REASON_LABELS, type PriorityReasonKey } from './keys';
import { CANONICAL_FAMILY_SQL, familyIdByPhone, getFamilyScoped, isAnonymized, mergePath } from './queries';
import type { Ctx } from './service';
import { requireExpectedUpdatedAt } from '../../shared/expected-updated-at';

const invalid = (m: string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', m, reason, field); };
const SYSTEM_AUTH: Authorization = { principal: { kind: 'service', tokenId: 'respondio', scopes: [] }, permission: 'families.write', scope: 'all' };

/** التوزيع بالدور: المبيعات النشطين، اللي اتسندله أقل كروت في آخر ٣٠ يوم ياخد الجديد. مفيش مبيعات ← الإدارة ثم المالك. */
async function nextAssignee(db: D1Database, now: Date): Promise<string | null> {
  for (const roles of [['sales'], ['admin'], ['owner']] as const) {
    const ids = await activeUserIdsByRole(db, roles);
    if (!ids.length) continue;
    const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
    const r = await db.prepare(
      `SELECT u.value AS id, (SELECT COUNT(*) FROM families f WHERE f.assignee_id = u.value AND f.created_at >= ?2) AS n,
         (SELECT MAX(created_at) FROM families f WHERE f.assignee_id = u.value) AS last
       FROM json_each(?1) u ORDER BY n, COALESCE(last, ''), u.value LIMIT 1`,
    ).bind(JSON.stringify(ids), since).first<{ id: string }>();
    if (r) return r.id;
  }
  return null;
}

async function preapprovedMatch(db: D1Database, text: string | null): Promise<string | null> {
  if (!text) return null;
  const r = await db.prepare(`SELECT id FROM preapproved_map WHERE active = 1 AND deleted_at IS NULL AND lower(trim(message_text)) = lower(trim(?1)) LIMIT 1`).bind(text).first<{ id: string }>();
  return r?.id ?? null;
}

/** whatsapp.messageReceived: رسالة داخلة من respond.io. */
export const onWhatsappMessage: EventHandler<'whatsapp.messageReceived'> = async (event, { env, tx, now }) => {
  const db = env.DB;
  const m = await getMessage(db, event.payload.messageId);
  if (!m || m.direction !== 'in') return;
  const at = now.toISOString();
  const referral = m.ad_referral === 1 ? { ctwa: m.ctwa_clid, ad: m.ad_id, campaign: m.ad_campaign_id } : null;

  let familyId = m.family_id;
  let created = false;
  if (!familyId) {
    if (!m.phone_e164) return;
    const known = await familyIdByPhone(db, m.phone_e164);
    if (known) {
      const path = await mergePath(db, known);
      familyId = path[path.length - 1]!;
      if (await isAnonymized(db, familyId)) return;
    } else {
      const assignee = await nextAssignee(db, now);
      if (!assignee) throw new Error('no active staff to assign the new card');
      const pre = referral ? null : await preapprovedMatch(db, m.body);
      const source_key = referral || pre ? 'whatsapp_ad' : m.channel === 'instagram' ? 'instagram' : m.channel === 'messenger' ? 'messenger' : 'organic_whatsapp';
      familyId = await queueFamily({ db, tx, auth: SYSTEM_AUTH, now }, {
        contacts: [{ phone: m.phone_e164, relation: 'other', is_primary: true, has_whatsapp: m.channel === 'whatsapp' ? true : null }],
        source_key,
        parent_name: (m.contact_name ?? '').trim().slice(0, 80) || 'ولي أمر جديد',
        next_step: 'الرد على أول رسالة وحجز تجربة خلال ٤٨ ساعة',
        next_step_at: at,
        assignee_id: assignee,
        preapproved_id: pre,
      });
      created = true;
    }
  }
  if (referral && (referral.ctwa || referral.ad)) {
    const dup = referral.ctwa ? await db.prepare('SELECT 1 FROM ads_attribution WHERE family_id = ?1 AND ctwa_clid = ?2').bind(familyId, referral.ctwa).first() : null;
    if (!dup) {
      const first = created || !(await db.prepare('SELECT 1 FROM ads_attribution WHERE family_id = ?1 AND deleted_at IS NULL').bind(familyId).first());
      const aid = ulid();
      if (!created) tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL', [familyId]);
      tx.run(
        `INSERT INTO ads_attribution (id, family_id, ctwa_clid, campaign_id, ad_id, platform, clicked_at, touch, created_at, created_by, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?9)`,
        [aid, familyId, referral.ctwa, referral.campaign, referral.ad, m.channel === 'instagram' ? 'instagram' : m.channel === 'messenger' ? 'facebook' : 'whatsapp', m.at, first ? 'first' : 'subsequent', at, tx.actor],
        { entity: 'ads_attribution', entityId: aid, action: 'create', after: { family_id: familyId, ad_id: referral.ad, campaign_id: referral.campaign, touch: first ? 'first' : 'subsequent', source: 'respondio' } },
      );
    }
  }
  if (!m.family_id) tx.emit('whatsapp.familyResolved', { messageId: m.id, familyId, created });
};

// ===== اقتراح الأولوية (المساعد ← حدث ← هنا) =====
export const onPrioritySuggested: EventHandler<'family.prioritySuggested'> = async (event, { env, tx, now }) => {
  const { familyId, priority, reason } = event.payload;
  if (!(PRIORITIES as readonly string[]).includes(priority)) return;
  const f = await env.DB.prepare('SELECT priority_suggested, priority_suggested_reason, anonymized_at, deleted_at FROM families WHERE id = ?1').bind(familyId)
    .first<{ priority_suggested: string | null; priority_suggested_reason: string | null; anonymized_at: string | null; deleted_at: string | null }>();
  if (!f || f.anonymized_at || f.deleted_at) return;
  const why = PRIORITY_REASON_LABELS[reason as PriorityReasonKey] ?? PRIORITY_REASON_LABELS.interested_hesitant;
  if (f.priority_suggested === priority && f.priority_suggested_reason === why) return;
  tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL', [familyId]);
  // مبيغيرش priority ولا updated_at — اقتراح بس.
  tx.run('UPDATE families SET priority_suggested = ?2, priority_suggested_reason = ?3, priority_suggested_at = ?4 WHERE id = ?1',
    [familyId, priority, why, now.toISOString()], { entity: 'families', entityId: familyId, action: 'priority_suggested', after: { priority_suggested: priority } });
};

/** الموظف بيأكد الاقتراح (priority = المقترح) أو بيتجاهله — الاتنين بيمسحوا الاقتراح. */
export async function decidePrioritySuggestion(ctx: Ctx, familyId: string, input: Record<string, unknown>) {
  if (input.decision !== 'accept' && input.decision !== 'dismiss') invalid('decision: accept / dismiss', 'field_invalid_format', 'decision');
  requireExpectedUpdatedAt(input.expected_updated_at);
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  if (!f.priority_suggested) throw new ApiError('conflict', 'no suggestion', 'suggestion_not_found');
  const at = ctx.now.toISOString();
  const accept = input.decision === 'accept';
  ctx.tx.expect('families', f.id, input.expected_updated_at as string);
  ctx.tx.run(
    `UPDATE families SET priority = CASE WHEN ?3 = 1 THEN priority_suggested ELSE priority END, priority_suggested = NULL, priority_suggested_reason = NULL, priority_suggested_at = NULL, updated_at = ?2 WHERE id = ?1`,
    [f.id, at, accept ? 1 : 0], { entity: 'families', entityId: f.id, action: accept ? 'priority_accept' : 'priority_dismiss', before: { priority: f.priority }, after: { priority: accept ? f.priority_suggested : f.priority } },
  );
  if (accept) ctx.tx.emit('family.updated', { familyId: f.id, fields: ['priority'] });
  await ctx.tx.commit();
  return { id: f.id, priority: accept ? f.priority_suggested : f.priority };
}

// ===== طلب الترشيح =====
async function askAllowed(db: D1Database, familyId: string, now: Date): Promise<boolean> {
  const f = await db.prepare('SELECT contact_opt_out, anonymized_at, deleted_at FROM families WHERE id = ?1').bind(familyId).first<{ contact_opt_out: number; anonymized_at: string | null; deleted_at: string | null }>();
  if (!f || f.contact_opt_out || f.anonymized_at || f.deleted_at) return false;
  const days = await readConfig(db, 'crm_sales.referral_ask_cooldown_days');
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  return !(await db.prepare('SELECT 1 FROM referral_asks WHERE family_id = ?1 AND deleted_at IS NULL AND asked_at >= ?2').bind(familyId, since).first());
}

/** تقرير كويس أو ختم سورة ← طلب ترشيح «pending» (والمهام بتطلّع مهمة referral_ask من نفس الحدث). */
export const onReferralAskSuggested: EventHandler<'referral.askSuggested'> = async (event, { env, tx, now }) => {
  const { familyId, reportId, trigger } = event.payload;
  if (await env.DB.prepare('SELECT 1 FROM referral_asks WHERE trigger_ref_id = ?1').bind(reportId).first()) return;
  if (!(await askAllowed(env.DB, familyId, now))) return;
  const id = ulid(), at = now.toISOString();
  tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL AND contact_opt_out = 0', [familyId]);
  tx.run(`INSERT INTO referral_asks (id, family_id, trigger, trigger_ref_id, asked_at, asked_by, outcome, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, NULL, 'pending', ?5, ?6, ?5)`,
    [id, familyId, trigger, reportId, at, tx.actor], { entity: 'referral_asks', entityId: id, action: 'create', after: { family_id: familyId, trigger } });
};

export async function listReferralAsks(ctx: Omit<Ctx, 'tx'>, familyId: string) {
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  const { results } = await ctx.db.prepare('SELECT id, trigger, trigger_ref_id, asked_at, asked_by, outcome, outcome_at, updated_at FROM referral_asks WHERE family_id = ?1 AND deleted_at IS NULL ORDER BY asked_at DESC LIMIT 50').bind(f.id).all();
  return { items: results, allowed_now: await askAllowed(ctx.db, f.id, ctx.now) };
}

export async function recordReferralAsk(ctx: Ctx, familyId: string, input: Record<string, unknown>) {
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  if (!(await askAllowed(ctx.db, f.id, ctx.now))) throw new ApiError('conflict', 'referral ask not allowed now (cooldown, opt-out or closed card)', 'referral_ask_not_allowed');
  if (Object.keys(input).length) invalid('unexpected fields', 'field_unknown');
  const id = ulid(), at = ctx.now.toISOString();
  const by = ctx.auth.principal.kind === 'user' ? ctx.auth.principal.userId : null;
  ctx.tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL AND contact_opt_out = 0', [f.id]);
  ctx.tx.run(`INSERT INTO referral_asks (id, family_id, trigger, asked_at, asked_by, outcome, created_at, created_by, updated_at) VALUES (?1, ?2, 'manual', ?3, ?4, 'pending', ?3, ?5, ?3)`,
    [id, f.id, at, by, ctx.tx.actor], { entity: 'referral_asks', entityId: id, action: 'create', after: { family_id: f.id, trigger: 'manual' } });
  await ctx.tx.commit();
  return { id };
}

export async function referralAskOutcome(ctx: Ctx, familyId: string, askId: string, input: Record<string, unknown>) {
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  if (input.outcome !== 'referred' && input.outcome !== 'declined' && input.outcome !== 'pending') invalid('outcome: pending / referred / declined', 'field_invalid_format', 'outcome');
  const r = await ctx.db.prepare('SELECT id, outcome, updated_at FROM referral_asks WHERE id = ?1 AND family_id = ?2 AND deleted_at IS NULL').bind(askId, f.id).first<{ id: string; outcome: string; updated_at: string }>();
  if (!r) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const at = ctx.now.toISOString();
  ctx.tx.expect('referral_asks', r.id, typeof input.expected_updated_at === 'string' ? input.expected_updated_at : r.updated_at);
  ctx.tx.run('UPDATE referral_asks SET outcome = ?2, outcome_at = ?3, updated_at = ?3 WHERE id = ?1', [r.id, input.outcome, input.outcome === 'pending' ? null : at],
    { entity: 'referral_asks', entityId: r.id, action: 'outcome', before: { outcome: r.outcome }, after: { outcome: input.outcome } });
  await ctx.tx.commit();
  return { id: r.id, outcome: input.outcome };
}

// ===== موافقات آراء الأهالي =====
const SCOPES = ['ads', 'website', 'social'] as const;
const METHODS = ['whatsapp', 'call', 'form'] as const;

/** التسويق بيشوف الساري بس (consents.read = active_only). */
export async function listConsents(ctx: Omit<Ctx, 'tx'>, familyId: string) {
  const f = await getFamilyScoped(ctx.db, { ...ctx.auth, scope: ctx.auth.scope === 'active_only' ? 'all' : ctx.auth.scope }, familyId);
  const activeOnly = ctx.auth.scope === 'active_only';
  const { results } = await ctx.db.prepare(
    `SELECT id, scope, includes_child_media, consent_given_at, recorded_by, method, evidence_ref, content_ref, withdrawn_at, withdrawn_by, updated_at
     FROM testimonial_consents WHERE family_id = ?1 AND deleted_at IS NULL ${activeOnly ? 'AND withdrawn_at IS NULL' : ''} ORDER BY consent_given_at DESC LIMIT 50`,
  ).bind(f.id).all();
  return { items: results };
}

/** الآراء المتاحة للاستخدام لنطاق معين (سطر موافقة ساري بس). */
export async function availableTestimonials(db: D1Database, scope: unknown) {
  if (!(SCOPES as readonly unknown[]).includes(scope)) invalid('scope: ads / website / social', 'field_invalid_format', 'scope');
  const { results } = await db.prepare(
    `SELECT t.id, t.family_id, f.parent_name, t.scope, t.includes_child_media, t.consent_given_at, t.method, t.content_ref
     FROM testimonial_consents t JOIN families f ON f.id = t.family_id
     WHERE t.scope = ?1 AND t.withdrawn_at IS NULL AND t.deleted_at IS NULL AND f.deleted_at IS NULL AND f.anonymized_at IS NULL
     ORDER BY t.consent_given_at DESC LIMIT 200`,
  ).bind(scope).all();
  return { items: results };
}

export async function recordConsent(ctx: Ctx, familyId: string, input: Record<string, unknown>) {
  if (Object.keys(input).some((k) => !['scope', 'includes_child_media', 'consent_given_at', 'method', 'evidence_ref', 'content_ref'].includes(k))) invalid('unexpected fields', 'field_unknown');
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  if (f.anonymized_at) throw new ApiError('conflict', 'card was anonymized', 'record_gone');
  if (!(SCOPES as readonly unknown[]).includes(input.scope)) invalid('scope: ads / website / social', 'field_invalid_format', 'scope');
  if (!(METHODS as readonly unknown[]).includes(input.method)) invalid('method: whatsapp / call / form', 'field_invalid_format', 'method');
  if (input.includes_child_media !== undefined && typeof input.includes_child_media !== 'boolean') invalid('includes_child_media must be true/false', 'field_invalid_format', 'includes_child_media');
  const given = typeof input.consent_given_at === 'string' && !Number.isNaN(Date.parse(input.consent_given_at)) ? new Date(input.consent_given_at) : invalid('consent_given_at required', 'field_required', 'consent_given_at');
  if (given.getTime() > ctx.now.getTime() + 5 * 60_000) invalid(REASON_TEXT.consent_date_in_future, 'consent_date_in_future', 'consent_given_at');
  const evidence = normalizedText(input.evidence_ref, 'evidence_ref', 500, true, 'multiline');
  const content = normalizedText(input.content_ref, 'content_ref', 2000, false, 'multiline');
  const by = ctx.auth.principal.kind === 'user' ? ctx.auth.principal.userId : ctx.auth.principal.tokenId;
  const id = ulid(), at = ctx.now.toISOString();
  ctx.tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL', [f.id]);
  ctx.tx.run(
    `INSERT INTO testimonial_consents (id, family_id, scope, includes_child_media, consent_given_at, recorded_by, method, evidence_ref, content_ref, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?10)`,
    [id, f.id, input.scope, input.includes_child_media ? 1 : 0, given.toISOString(), by, input.method, evidence, content, at, ctx.tx.actor],
    { entity: 'testimonial_consents', entityId: id, action: 'create', after: { family_id: f.id, scope: input.scope, method: input.method, includes_child_media: !!input.includes_child_media } },
  );
  ctx.tx.emit('consent.testimonialGiven', { familyId: f.id, consentId: id, scope: input.scope as (typeof SCOPES)[number] });
  await ctx.tx.commit();
  return { id };
}

export async function withdrawConsent(ctx: Ctx, familyId: string, consentId: string) {
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  const r = await ctx.db.prepare('SELECT id, scope, withdrawn_at FROM testimonial_consents WHERE id = ?1 AND family_id = ?2 AND deleted_at IS NULL').bind(consentId, f.id).first<{ id: string; scope: (typeof SCOPES)[number]; withdrawn_at: string | null }>();
  if (!r) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (r.withdrawn_at) return { id: r.id, withdrawn_at: r.withdrawn_at };
  const at = ctx.now.toISOString();
  const by = ctx.auth.principal.kind === 'user' ? ctx.auth.principal.userId : ctx.auth.principal.tokenId;
  ctx.tx.assert('SELECT 1 FROM testimonial_consents WHERE id = ?1 AND withdrawn_at IS NULL', [r.id]);
  ctx.tx.run('UPDATE testimonial_consents SET withdrawn_at = ?2, withdrawn_by = ?3, updated_at = ?2 WHERE id = ?1', [r.id, at, by], { entity: 'testimonial_consents', entityId: r.id, action: 'withdraw', before: { withdrawn_at: null, scope: r.scope }, after: { withdrawn_at: at, withdrawn_by: by, scope: r.scope } });
  ctx.tx.emit('consent.testimonialWithdrawn', { familyId: f.id, consentId: r.id, scope: r.scope });
  await ctx.tx.commit();
  return { id: r.id, withdrawn_at: at };
}
