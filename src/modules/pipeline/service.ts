// منطق وحدة pipeline — الكاتب الوحيد لـ stage_history.
// families.stage_key cache: وحدة families بتحدّثه من الحدث family.stageChanged (مش كتابة مباشرة من هنا).
// مفيش log لأي بيانات شخصية.
import { normalizedText } from '../../shared/text';
import { ApiError, type Authorization } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import { STAGE_KEYS, type StageKey } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { getLabels } from '../core/labels';
import { boardCardsStatement, countByStage, getFamilyScoped, nonAnonymizedFamilyIds, stageCachePage, type BoardCardRow } from '../families/queries';
import { maskRedacted } from '../../worker/audit-redaction';
import { EVENT_ONLY_STAGES, REASONS_BY_STAGE } from './keys';
import { computeStage, computeStages, hasReached, historyOf } from './queries';

type Input = Record<string, unknown>;

export interface Ctx {
  db: D1Database;
  tx: Tx;
  auth: Authorization;
  now: Date;
}

const fail = (m: string): never => {
  throw new ApiError('validation', m, 'field_invalid_format');
};
const me = (auth: Authorization): string | null => (auth.principal.kind === 'user' ? auth.principal.userId : null);
const isStage = (v: unknown): v is StageKey => typeof v === 'string' && (STAGE_KEYS as readonly string[]).includes(v);

const BOARD_LIMIT_DEFAULT = 30;
const BOARD_LIMIT_MAX = 100;

function limitOf(v: string | undefined): number {
  if (v === undefined || v === '') return BOARD_LIMIT_DEFAULT;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > BOARD_LIMIT_MAX) fail(`limit must be 1..${BOARD_LIMIT_MAX}`);
  return n;
}

function cursorOf(v: string | undefined): { at: string; id: string } | undefined {
  if (!v) return undefined;
  const i = v.lastIndexOf('|');
  if (i <= 0 || i === v.length - 1) fail('invalid cursor');
  return { at: v.slice(0, i), id: v.slice(i + 1) };
}

function cardView(f: BoardCardRow, version: { stage_key: StageKey; last_history_id: string | null; since: string | null }) {
  return {
    id: f.id,
    parent_name: f.parent_name,
    priority: f.priority,
    // المرحلة المحسوبة من stage_history (مصدر الحقيقة). العمود اللي الكارت فيه = الـ cache (عشان الـ index والصفحات)،
    // ولحظات بعد النقل ممكن يختلفوا لحد ما الحدث يتنفذ ← cache_pending، والواجهة تحط الكارت في stage_key.
    stage_key: version.stage_key,
    cache_pending: version.stage_key !== f.stage_key,
    next_step: maskRedacted(f.next_step), // Gemini 134: «[REDACTED]» ممنوع يطلع خام على البورد
    next_step_at: f.next_step_at,
    assignee_id: f.assignee_id,
    out_of_market: f.out_of_market === 1,
    contact_opt_out: f.contact_opt_out === 1,
    // من إمتى الكارت في المرحلة دي (null = من يوم ما اتعمل).
    stage_since: version.since ?? f.created_at,
    // التوكن اللي بيتبعت مع النقل (optimistic check).
    expected_last_history_id: version.last_history_id,
  };
}

// ---------- القراءة: الـ Kanban ----------

/**
 * الـ board كله: كل المراحل بترتيب المفاتيح في الكود، الاسم المعروض من settings، العدد، وأول صفحة كروت.
 * `?stage=<key>&cursor=…` ← صفحة كروت مرحلة واحدة بس.
 * الفلترة بالنطاق (المبيعات ← كروتها بس) في الـ query نفسه (families/queries.ts).
 */
export async function getBoard(ctx: Ctx, q: { stage?: string; cursor?: string; limit?: string }) {
  const { db, auth } = ctx;
  const limit = limitOf(q.limit);
  if (q.stage !== undefined && !isStage(q.stage)) fail('unknown stage');
  const stages: StageKey[] = q.stage ? [q.stage as StageKey] : [...STAGE_KEYS];
  const cursor = cursorOf(q.cursor);
  if (cursor && !q.stage) fail('cursor needs stage');

  const pages = await db.batch<BoardCardRow>(stages.map((s) => boardCardsStatement(db, auth, s, limit + 1, cursor)));
  const all = pages.flatMap((p) => p.results.slice(0, limit));
  const versions = await computeStages(db, all.map((f) => f.id));
  const [labels, counts] = await Promise.all([getLabels(db, 'stages'), countByStage(db, auth)]);
  const label = new Map(labels.map((l) => [l.key, l.label]));

  const columns = stages.map((stage, i) => {
    const rows = pages[i]!.results;
    const cards = rows.slice(0, limit);
    const last = cards[cards.length - 1];
    return {
      stage_key: stage,
      label: label.get(stage)!,
      count: counts[stage] ?? 0,
      cards: cards.map((f) => cardView(f, versions.get(f.id)!)),
      next_cursor: rows.length > limit && last ? `${last.next_step_at}|${last.id}` : null,
    };
  });
  return { columns };
}

/** تاريخ مراحل الكارت (مين نقل إمتى ومن فين لفين). */
export async function getHistory(ctx: Ctx, familyId: string) {
  await getFamilyScoped(ctx.db, ctx.auth, familyId);
  const [rows, current] = await Promise.all([historyOf(ctx.db, familyId), computeStage(ctx.db, familyId)]);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const marketing = ctx.auth.principal.kind === 'user' && ctx.auth.principal.role === 'marketing';
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // who moved the card, by name (never an id): a user's name, or «النظام» for a job/service move
  const uids = [...new Set(rows.map(r => r.by_user_id).filter((x): x is string => !!x))];
  const names = new Map<string, string>(uids.length ? (await ctx.db.prepare('SELECT id, name FROM users WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(uids)).all<{ id: string; name: string }>()).results.map(u => [u.id, u.name] as [string, string]) : []);
  const visible = !marketing && (await nonAnonymizedFamilyIds(ctx.db, rows.map(r => r.family_id))).has(familyId);
  return {
    family_id: familyId,
    current,
    history: rows.map((r) => ({
      id: r.id,
      from_stage_key: r.from_stage_key,
      to_stage_key: r.to_stage_key,
      reason_key: r.reason_key,
      at: r.at,
      by_user_id: r.by_user_id,
      actor: r.actor,
      by_name: r.by_user_id ? names.get(r.by_user_id) ?? null : 'النظام',
      note: visible ? r.note : null,
      merged_from_family_id: r.merged_from_family_id,
    })),
  };
}

// ---------- الكتابة: نقل الكارت ----------

/**
 * نقل كارت لمرحلة تانية. الرد هو المرجع للواجهة (المرحلة الجديدة + التوكن الجديد) — الـ cache بيتحدث بعده بلحظات.
 * optimistic check على مستويين:
 * ١) `expected_last_history_id` (التوكن من الـ board) لازم يساوي آخر انتقال دلوقتي ← وإلا 409.
 * ٢) الـ DB: UNIQUE(family_id, prev_id) ← لو اتنين نقلوا من نفس الحالة في نفس اللحظة، التاني بيترفض كله ← 409.
 * stage_history جدول append-only (INSERT بس)، فـ «WHERE updated_at = ?» هنا = السلسلة دي.
 */
export async function moveCard(ctx: Ctx, familyId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const family = await getFamilyScoped(db, auth, familyId);
  if (family.anonymized_at) throw new ApiError('conflict', 'card was anonymized', 'record_gone');

  if (!Object.prototype.hasOwnProperty.call(input, 'expected_last_history_id')) {
    fail('expected_last_history_id required (null if the card has no moves yet; reload the board)');
  }
  const expected = input.expected_last_history_id;
  if (expected !== null && (typeof expected !== 'string' || !expected)) fail('expected_last_history_id must be a string or null');

  const to = input.to_stage_key;
  if (!isStage(to)) fail('to_stage_key: unknown stage');
  const toStage = to as StageKey;
  if (EVENT_ONLY_STAGES.includes(toStage)) {
    fail(`"${toStage}" is set by events (first payment / first renewal), not by moving the card`);
  }

  const reasons = REASONS_BY_STAGE[toStage];
  const rawReason = input.reason_key;
  let reason: string | null = null;
  if (reasons) {
    if (typeof rawReason !== 'string' || !reasons.includes(rawReason)) fail(`reason_key required for "${toStage}": one of ${reasons.join(', ')}`);
    reason = rawReason as string;
  } else if (rawReason !== undefined && rawReason !== null) {
    fail(`reason_key is only for ${Object.keys(REASONS_BY_STAGE).join('/')}`);
  }

  // الملاحظة نص حر: مبتدخلش في حمولة الأحداث، وبتتمسح في إخفاء الهوية (handlers.ts).
  // TODO(الواجهة): تحذير جنب الخانة «متكتبش اسم أو رقم تليفون هنا».
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const note=normalizedText(input.note,'note',1000,false,false);

  const current = await computeStage(db, familyId);
  if (current.last_history_id !== expected) throw new ApiError('conflict', 'card moved since you loaded the board; reload', 'record_changed');
  if (current.stage_key === toStage) fail('card is already in this stage');
  const firstQualified = toStage === 'qualified' && !(await hasReached(db, familyId, 'qualified'));

  const id = ulid();
  const at = now.toISOString();
  const row = {
    family_id: familyId,
    from_stage_key: current.stage_key,
    to_stage_key: toStage,
    reason_key: reason,
    at,
    by_user_id: me(auth),
    prev_id: current.last_history_id,
    note,
  };
  tx.run(
    `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, reason_key, at, by_user_id, actor, note, prev_id, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?6, ?8, ?6)`,
    [id, familyId, current.stage_key, toStage, reason, at, me(auth), tx.actor, note, current.last_history_id],
    { entity: 'stage_history', entityId: id, action: 'create', after: row },
  );
  // الحمولة معرفات ومفاتيح بس (مفيش note).
  tx.emit('family.stageChanged', { familyId, from: current.stage_key, to: toStage, at, source: 'direct' });
  if (toStage === 'lost') tx.emit('family.lost', { familyId, reasonKey: reason! });
  if (toStage === 'disqualified') tx.emit('family.disqualified', { familyId, reasonKey: reason! });
  if (firstQualified) tx.emit('family.qualified', { familyId });
  try {
    await tx.commit();
  } catch (e) {
    // UNIQUE index or migration 0102 core_stage_history_no_replace: same optimistic-concurrency loss, same 409.
    if (/UNIQUE constraint failed|core_stage_history_immutable/i.test(String((e as Error)?.message ?? e))) {
      throw new ApiError('conflict', 'card moved since you loaded the board; reload', 'record_changed');
    }
    // migration 0011: الكارت اتدمج أو اتخفى بين القراية والـ commit.
    if (/family_closed/.test(String((e as Error)?.message ?? e))) throw new ApiError('conflict', 'card was merged or anonymized; reload', 'record_gone');
    throw e;
  }
  return { family_id: familyId, stage_key: toStage, expected_last_history_id: id, stage_since: at, history_id: id };
}

// ---------- صحة الـ cache ----------

/**
 * بيقارن families.stage_key (والأسباب) بالمحسوب من stage_history — صفحة كل مرة (حد الـ CPU).
 * المفروض دايمًا فاضي بعد ما الأحداث تخلص (معيار تمام مهمة ٤).
 */
export async function cacheCheck(ctx: Ctx, q: { after?: string; limit?: string }) {
  const limit = q.limit ? Number(q.limit) : 100;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) fail('limit must be 1..200');
  const rows = await stageCachePage(ctx.db, q.after || null, limit);
  const computed = await computeStages(ctx.db, rows.map((r) => r.id));
  const drift = rows
    .map((r) => ({ r, c: computed.get(r.id)! }))
    .filter(({ r, c }) => r.stage_key !== c.stage_key || r.lost_reason_key !== c.lost_reason_key || r.disqualify_reason_key !== c.disqualify_reason_key)
    .map(({ r, c }) => ({
      family_id: r.id,
      cached: { stage_key: r.stage_key, lost_reason_key: r.lost_reason_key, disqualify_reason_key: r.disqualify_reason_key },
      computed: { stage_key: c.stage_key, lost_reason_key: c.lost_reason_key, disqualify_reason_key: c.disqualify_reason_key },
    }));
  return { checked: rows.length, drift, next_after: rows.length === limit ? rows[rows.length - 1]!.id : null };
}
