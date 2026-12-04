// الأحداث اللي وحدة pipeline بتسمعها. كل handler idempotent (event_handlers_done + الأثر نفسه ميتكررش).
import type { EventHandler } from '../../contracts/module';
import type { StageKey } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { redactAudit } from '../../worker/audit-redaction';
import { FINAL_CONVERSION_STAGES, FUNNEL_ORDER } from './keys';
import { computeStage, NO_PREVIOUS_CONVERSION_SQL } from './queries';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, isAnonymized, isOptedOut, mergePath } from '../families/queries';

/**
 * دمج كارتين (مهمة ٣): انتقالات source بتتنقل لـ target وبتتعلم `merged_from_family_id` (للتقارير بس).
 * قرار مراجعة PR #5 (تجاري مؤقت — مستني تأكيد المالك): target بياخد المرحلة الأبعد في الفانل (FUNNEL_ORDER)،
 * والمرحلة المفتوحة بتكسب على lost/disqualified. لو الاتنين مقفولين، مرحلة target بتفضل.
 * المرحلة الأبعد = سطر جديد في سلسلة target بفاعل MERGE_ACTOR (الفانل بيستبعده — مش انتقال حقيقي).
 * لو حد نقل target في نفس اللحظة: الـ UNIQUE بتاع السلسلة بيرفض الـ batch كله، والـ handler بيتعاد ويحسب تاني.
 * لو الكارت النهائي متخفي: الملاحظات بتتمسح وهي بتتنقل (والـ audit بتاعها)، ومفيش سطر «أبعد مرحلة».
 */
export const onFamilyMerged: EventHandler<'family.merged'> = async (event, { env, tx, now }) => {
  const S = event.payload.sourceFamilyId;
  const rows = (await env.DB.prepare('SELECT id, note FROM stage_history WHERE family_id = ?1').bind(S).all<{ id: string; note: string | null }>()).results;
  if (!rows.length) return; // source ملوش انتقالات (أو اتنقلت قبل كده) ← مفيش حاجة تتنقل أو تكسب.
  // مراجعة الأمان نقطة ٣: الكارت النهائي **الحالي** (مش target من الحدث) — دمج متسلسل ممكن يكون اتنفذ قبل الحدث ده.
  // سلسلة أعمق من الحد أو فيها لفّة ← MergeChainError (الحدث بيفشل وبيطلع تنبيه) بدل ما نعتبر كارت وسيط نهائي.
  const path = await mergePath(env.DB, S);
  const final = path[path.length - 1]!;
  if (final === S) return; // مش مدموج فعلًا
  // مراجعة ChatGPT (ب): لو final اتدمج في كارت تالت بين القراءة والـ commit ← الـ batch كله يترفض ويتعاد.
  const anonymized = await isAnonymized(env.DB, final);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  tx.assert(CANONICAL_FAMILY_SQL + (anonymized ? ' AND anonymized_at IS NOT NULL' : ' AND anonymized_at IS NULL'), [final]);
  const [src, tgt] = await Promise.all([computeStage(env.DB, S), computeStage(env.DB, final)]);
  const at = now.toISOString();
  const ids = JSON.stringify(rows.map((r) => r.id));
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Base handlers.ts:33-41 redacted before the move; defer it to a durable event after the batch.
  if (anonymized) tx.emit('family.mergeAuditRedaction', { familyId: final, unit: 'pipeline' });
  // نقل خطوة بخطوة على السلسلة (S ← P ← … ← final): trigger 0008 بيسمح بالنقل للكارت اللي اتدمج فيه مباشرة بس.
  for (let i = 0; i + 1 < path.length; i++) {
    tx.run(
      `UPDATE stage_history SET family_id = ?2, merged_from_family_id = COALESCE(merged_from_family_id, ?1),
         note = CASE WHEN ?5 = 1 THEN NULL ELSE note END, updated_at = ?3
       WHERE family_id = ?1 AND id IN (SELECT value FROM json_each(?4))`,
      [path[i], path[i + 1], at, ids, anonymized ? 1 : 0],
      { entity: 'stage_history', entityId: final, action: 'merge', after: { source_family_id: S, via: path[i], rows: rows.length, notes_cleared: anonymized } },
    );
  }
  // كارت متخفي: مرحلته متتغيرش (trigger 0011 بيمنع انتقالات جديدة عليه).
  if (anonymized) return;
  const win = furthest(tgt.stage_key, src.stage_key);
  if (win === tgt.stage_key) return;
  const id = ulid();
  tx.run(
    `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, reason_key, at, by_user_id, actor, note, prev_id, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, NULL, ?5, NULL, ?6, NULL, ?7, ?5, ?6, ?5)`,
    [id, final, tgt.stage_key, win, at, tx.actor, tgt.last_history_id],
    { entity: 'stage_history', entityId: id, action: 'create', after: { family_id: final, from_stage_key: tgt.stage_key, to_stage_key: win, merged_from_family_id: S, prev_id: tgt.last_history_id } },
  );
  tx.emit('family.stageChanged', { familyId: final, from: tgt.stage_key, to: win, at, source: 'event' });
};

/** المرحلة الأبعد بين الاتنين: المفتوحة تكسب على المقفولة، وبين المفتوحتين الأبعد في FUNNEL_ORDER. */
export function furthest(target: StageKey, source: StageKey): StageKey {
  const t = FUNNEL_ORDER.indexOf(target);
  const s = FUNNEL_ORDER.indexOf(source);
  if (s < 0) return target; // source مقفول ← target بيفضل (مفتوح أو مقفول)
  if (t < 0) return source; // target مقفول و source مفتوح
  return s > t ? source : target;
}

/** إخفاء الهوية: الملاحظات الحرة على الانتقالات بتتمسح (هنا وفي audit_log). المفاتيح والتواريخ بتفضل للتقارير. */
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (event, { env, tx, now }) => {
  const { familyId } = event.payload;
  // مراجعة ChatGPT (ب): الكارت وكل الكروت اللي اتدمجت فيه — سطور ممكن تكون لسه على كارت وسيط (حدث دمج متعالجش).
  const { results } = await env.DB.prepare(`SELECT id FROM stage_history WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId).all<{ id: string }>();
  if (!results.length) return;
  // audit_log الأول (idempotent) — لو الـ handler وقع بعدها، إعادته بتكمل.
  await redactAudit(env.DB, {
    targets: results.map((r) => ({ entity: 'stage_history', entityId: r.id })),
    reason: 'family anonymized',
    actor: tx.actor,
    userId: null,
    now,
  });
  tx.run(
    `UPDATE stage_history SET note = NULL, updated_at = ?2 WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND note IS NOT NULL`,
    [familyId, now.toISOString()],
    { entity: 'stage_history', entityId: familyId, action: 'anonymize', after: { cleared: ['note'], rows: results.length } },
  );
};

/**
 * تجربة اتحجزت / حضرت ← المرحلة بتتقدم (مهمة ٦). الكارت بيتنقل بس لو مرحلته الحالية **قبل** المرحلة دي في الفانل
 * (أسرة مدفوعة أخوها حجز تجربة ← مرحلتها متتغيرش). `lost` ← بيرجع للمرحلة دي بسطر في stage_history (قرار المالك نقطة ٧).
 * `disqualified` ← مبيتحركش (الحجز نفسه بيترفض في trials؛ ده أمان لو اتنقل بعد الحجز).
 * الكارت النهائي الحالي (mergePath) + tx.assert إنه لسه نهائي؛ متخفي ← مفيش انتقال (trigger 0011).
 * لو حد نقل الكارت في نفس اللحظة: UNIQUE(family_id, prev_id) بيرفض الـ batch والحدث بيتعاد ويحسب تاني.
 */
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
async function advanceTo(target: StageKey, familyId: string, eventAt: string, { env, tx, now }: Parameters<EventHandler>[1], allowLostReopen = true) {
  const path = await mergePath(env.DB, familyId);
  const fam = path[path.length - 1]!;
  if (await isAnonymized(env.DB, fam)) return;
  // القرار من stage_history (computeStage)، مش من families.stage_key المخزّن.
  const cur = await computeStage(env.DB, fam);
  if (cur.stage_key === 'disqualified' || (!allowLostReopen && cur.stage_key === 'lost')) return;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if (target === 'trial_booked' && cur.stage_key === 'lost') {
    if (await isOptedOut(env.DB, fam)) return;
    tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL AND contact_opt_out = 0', [fam]);
  }
  // حدث متأخر أو متعاد (مراجعة ChatGPT هـ): الكارت اتقفل `lost` **بعد** ما الحدث حصل ← القفل أحدث من التجربة، فمبيتفتحش.
  if (cur.stage_key === 'lost' && cur.since !== null && cur.since > eventAt) return;
  // أبعد في الفانل (أو نفس المرحلة) ← مفيش رجوع لورا (أسرة مدفوعة مبترجعش «تجربة»).
  if (cur.stage_key !== 'lost' && FUNNEL_ORDER.indexOf(cur.stage_key) >= FUNNEL_ORDER.indexOf(target)) return;
  tx.assert(CANONICAL_FAMILY_SQL, [fam]);
  const id = ulid();
  const at = now.toISOString();
  tx.run(
    `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, reason_key, at, by_user_id, actor, note, prev_id, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, NULL, ?5, NULL, ?6, NULL, ?7, ?5, ?6, ?5)`,
    [id, fam, cur.stage_key, target, at, tx.actor, cur.last_history_id],
    { entity: 'stage_history', entityId: id, action: 'create', after: { family_id: fam, from_stage_key: cur.stage_key, to_stage_key: target, prev_id: cur.last_history_id } },
  );
  tx.emit('family.stageChanged', { familyId: fam, from: cur.stage_key, to: target, at, source: 'event' });
}

export const onTrialBooked: EventHandler<'trial.booked'> = async (event, ctx) => advanceTo('trial_booked', event.payload.familyId, event.at, ctx);
export const onTrialAttended: EventHandler<'trial.attended'> = async (event, ctx) => advanceTo('trial_attended', event.payload.familyId, event.at, ctx);
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// P1-T04-05: an offer advances an open card only; unlike trial booking it never reopens lost.
export const onTrialOfferSent: EventHandler<'trial.offerSent'> = async (event, ctx) => advanceTo('offer_sent', event.payload.familyId, event.at, ctx, false);
/**
 * L-01 (مراجعة PR #8): اشتراك جديد ← «مشترك (مستني الدفع)». مش تحويل نهائي (الدفع هو التحويل — CLAUDE.md §١).
 * نفس قواعد advanceTo: أسرة مدفوعة/مستمرة مبترجعش لورا، وكارت اتقفل `lost` بعد الاشتراك مبيتفتحش من حدث متأخر.
 */
/**
 * المرحلة ٢ (أحمد، ٢٩ نوفمبر ٢٠٢٦): المرحلة اتغيرت في respond.io (Lifecycle) ← الكارت بيتقدم للأمام بس، ولحد «عرض اتقدم».
 * مدفوع/مستمر بييجوا من الدفع بس، والخسارة/عدم التأهيل محتاجين سبب ← من السيستم مش من respond.io. مفيش loop:
 * الحركة دي بتطلع family.stageChanged ← بنبعت نفس المرحلة لـ respond.io ← لو رجع نفس الحدث، advanceTo مبيعملش حاجة (نفس المرحلة).
 */
export const LIFECYCLE_SYNC_STAGES: readonly StageKey[] = ['qualified', 'trial_booked', 'trial_attended', 'offer_sent'];
export const onLifecycleChanged: EventHandler<'whatsapp.lifecycleChanged'> = async (event, ctx) => {
  if (!LIFECYCLE_SYNC_STAGES.includes(event.payload.stageKey)) return;
  return advanceTo(event.payload.stageKey, event.payload.familyId, event.at, ctx, false);
};
export const onSubscriptionCreated: EventHandler<'subscription.created'> = async (event, ctx) => advanceTo('subscribed_unpaid', event.payload.familyId, event.at, ctx);

// Partial Task 9 — Billing Slice 1 (B), UNREVIEWED. Conversion belongs to pipeline, not billing.
// Include both transferred history and history still on any merged descendant (outbox can arrive out of order).
// A previous paid/active transition remains a conversion even if the card subsequently became lost/disqualified.
const LIVE_PAYMENT_FAMILY_SQL = CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL';
// Resolve again if the apparent final family merged between mergePath and the live-row read.
// Only a continuing merge exhausts this local retry budget; the outbox then retries the event.
async function paymentFamily(db: D1Database, familyId: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const path = await mergePath(db, familyId), fam = path[path.length - 1]!;
    const row = await db.prepare('SELECT merged_into_id, deleted_at, anonymized_at FROM families WHERE id = ?1')
      .bind(fam).first<{ merged_into_id: string | null; deleted_at: string | null; anonymized_at: string | null }>();
    if (!row || row.anonymized_at !== null) return null;
    if (row.merged_into_id !== null) continue;
    return row.deleted_at === null ? fam : null;
  }
  throw new Error('payment family merge in progress; retry');
}
export const onPaymentRecorded: EventHandler<'payment.recorded'> = async (event, { env, tx, now }) => {
  const { DB: db } = env, fam = await paymentFamily(db, event.payload.familyId);
  if (fam === null) return;
  const params = [fam, JSON.stringify(FINAL_CONVERSION_STAGES)];
  const cur = await computeStage(db, fam);
  if (!await db.prepare(NO_PREVIOUS_CONVERSION_SQL).bind(...params).first()) return;
  // Recheck the entire merge lineage inside the commit. The existing unique chain index also rejects a concurrent move.
  tx.assert(LIVE_PAYMENT_FAMILY_SQL, [fam]);
  tx.assert(NO_PREVIOUS_CONVERSION_SQL, params);
  const id = ulid(), at = now.toISOString();
  tx.run(
    `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, reason_key, at, by_user_id, actor, note, prev_id, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, 'paid', NULL, ?4, NULL, ?5, NULL, ?6, ?4, ?5, ?4)`,
    [id, fam, cur.stage_key, at, tx.actor, cur.last_history_id],
    { entity: 'stage_history', entityId: id, action: 'create', after: { family_id: fam, from_stage_key: cur.stage_key, to_stage_key: 'paid', prev_id: cur.last_history_id } },
  );
  tx.emit('family.stageChanged', { familyId: fam, from: cur.stage_key, to: 'paid', at, source: 'event' });
};
