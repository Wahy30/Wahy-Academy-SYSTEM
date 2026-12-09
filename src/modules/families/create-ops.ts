// Shared domain validation and transaction preparation; caller owns commit.
import { MAX_NAME_UNITS, normalizedText } from '../../shared/text';
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError, type Authorization } from '../../contracts/api';
import type { HandlerTx } from '../../contracts/module';
import { normalizePhone, PhoneError, phoneDefaults } from '../../shared/phone';
import { readConfig } from '../../config/read';
import { ulid } from '../../shared/ulid';
import { getUserRef } from '../core/queries';
import { CHILD_GOAL_KEYS, CHILD_LEVEL_KEYS, PRIORITIES, RELATIONS, SOURCE_KEYS, TEACHER_GENDER_PREFS } from './keys';
import { getFamilyScoped } from './queries';
import { isSuppressed, suppressionIdentities, suppressionMatchIdentities, writeSuppression } from './opt-out';
import { requireExpectedUpdatedAt } from '../../shared/expected-updated-at';
type Input = Record<string, unknown>;
interface WriteCtx { db: D1Database; tx: HandlerTx; auth: Authorization; now: Date }
export const fail = (m: string, field?: string): never => {
  throw new ApiError('validation', m, 'field_invalid_format', field);
};

export function text(v: unknown, field: string, max: number, required: true): string;
export function text(v: unknown, field: string, max: number, required?: false): string | null;
export function text(v: unknown, field: string, max: number, required = false): string | null {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if(['parent_name','name','next_step','notes','note','answer','state_city'].includes(field))return normalizedText(v,field,max,required,!['notes','note','answer'].includes(field));
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
    if (required) fail(`${field} required`);
    return null;
  }
  if (typeof v !== 'string') fail(`${field} must be text`);
  const s = (v as string).trim();
  if (s.length > max) fail(`${field} too long (max ${max})`);
  return s;
}

export function oneOf<T extends string>(v: unknown, list: readonly T[], field: string, required: true): T;
export function oneOf<T extends string>(v: unknown, list: readonly T[], field: string, required?: false): T | null;
export function oneOf<T extends string>(v: unknown, list: readonly T[], field: string, required = false): T | null {
  if (v === undefined || v === null || v === '') {
    if (required) fail(`${field} required`);
    return null;
  }
  if (!(list as readonly unknown[]).includes(v)) fail(`${field}: unknown key`);
  return v as T;
}

export function dateTime(v: unknown, field: string): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) fail(`${field} must be an ISO date-time`);
  const t = Date.parse(v as string);
  if (Number.isNaN(t)) fail(`${field} must be an ISO date-time`);
  return new Date(t).toISOString();
}

/** سماح ساعة في الماضي (ساعات الأجهزة) — أقدم من كده الكارت هيتولد «ضايع» فورًا (مراجعة PR #4 نقطة ٣). */
export const NEXT_STEP_PAST_GRACE_MS = 60 * 60 * 1000;
export function nextStepAt(v: unknown, now: Date): string {
  const iso = dateTime(v, 'next_step_at');
  if (Date.parse(iso) < now.getTime() - NEXT_STEP_PAST_GRACE_MS) fail('next_step_at is in the past');
  return iso;
}

export function bool(v: unknown, field: string): boolean {
  if (typeof v !== 'boolean') fail(`${field} must be true/false`);
  return v as boolean;
}

export function expected(v: unknown, field = 'expected_updated_at'): string {
  // عيب QA 5 ديسمبر: رسالة الدمج كانت بتقول «expected_updated_at required» والحقل الناقص كان
  // `source_expected_updated_at` — فاللي بيقرا الرسالة بيعيد إرسال نفس الحقل اللي هو مبعوته أصلًا.
  return requireExpectedUpdatedAt(v, field);
}

export function timeZone(v: unknown): string {
  if (typeof v !== 'string' || !v) fail('timezone must be an IANA zone');
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: v as string });
  } catch {
    fail('timezone must be an IANA zone');
  }
  return v as string;
}

export function email(v: unknown): string | null {
  const s = text(v, 'email', 200);
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail('invalid email');
  return s ? s.toLowerCase() : null;
}

export function phone(v: unknown): string {
  try {
    return normalizePhone(v);
  } catch (e) {
    if (e instanceof PhoneError) throw new ApiError('validation', e.message, e.reason);
    throw e;
  }
}

export const me = (auth: Authorization): string | null => (auth.principal.kind === 'user' ? auth.principal.userId : null);

export async function assignee(db: D1Database, auth: Authorization, v: unknown): Promise<string> {
  const id = text(v, 'assignee_id', 40, true);
  // المبيعات (own) تقدر تسند لنفسها بس — وإلا الكارت يختفي منها.
  if (auth.scope === 'own' && id !== me(auth)) fail('you can only assign cards to yourself');
  const u = await getUserRef(db, id);
  if (!u || !u.active || u.role === 'teacher') fail('assignee must be an active staff user');
  return id;
}

interface ContactInput {
  phone_e164: string;
  relation: string;
  is_primary: boolean;
  has_whatsapp: boolean | null;
}

export function contactsInput(v: unknown): ContactInput[] {
  if (!Array.isArray(v) || v.length === 0) fail('contacts: at least one phone number is required');
  if ((v as unknown[]).length > 5) fail('contacts: max 5');
  const list = (v as Input[]).map((c) => ({
    phone_e164: phone(c?.phone),
    relation: oneOf(c?.relation ?? 'other', RELATIONS, 'relation', true),
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    is_primary: c?.is_primary === undefined ? false : bool(c.is_primary, 'is_primary'),
    has_whatsapp: c?.has_whatsapp === undefined || c?.has_whatsapp === null ? null : bool(c.has_whatsapp, 'has_whatsapp'),
  }));
  // نفس الرقم مكتوب مرتين بشكلين مختلفين في نفس الطلب
  if (new Set(list.map((c) => c.phone_e164)).size !== list.length) fail('contacts: the same number is repeated');
  const primaries = list.filter((c) => c.is_primary).length;
  if (primaries > 1) fail('contacts: only one primary number');
  if (primaries === 0) list[0]!.is_primary = true;
  return list;
}

export async function queueFamily(ctx: WriteCtx, input: Input) {
  const { db, tx, auth, now } = ctx;
  const contacts = contactsInput(input.contacts);
  const source_key = oneOf(input.source_key, SOURCE_KEYS, 'source_key', true);
  const next_step = text(input.next_step, 'next_step', 300, true);
  const next_step_at = nextStepAt(input.next_step_at, now);
  const assignee_id = await assignee(db, auth, input.assignee_id);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const parent_name = text(input.parent_name, 'parent_name', MAX_NAME_UNITS, true);
  const mail = email(input.email);
  const state_city = text(input.state_city, 'state_city', 120);
  const language = text(input.language, 'language', 20);
  const notes = text(input.notes, 'notes', 2000);
  const priority = oneOf(input.priority, PRIORITIES, 'priority');

  // نفس الرقم (بأي شكل) ← مفيش كارت تاني. الـ UNIQUE في الـ DB بيقفل السباق كمان.
  const existing = await db
    .prepare('SELECT family_id FROM family_contacts WHERE phone_e164 IN (SELECT value FROM json_each(?1)) LIMIT 1')
    .bind(JSON.stringify(contacts.map((c) => c.phone_e164)))
    .first<{ family_id: string }>();
  // decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
  if (existing) throw new ApiError('conflict', REASON_TEXT.duplicate_record, 'duplicate_record');

  const primary = contacts.find((c) => c.is_primary)!;
  const auto = phoneDefaults(primary.phone_e164, { canada: (await readConfig(db, 'crm_sales.market_canada')) === 1 });
  const manualTz = input.timezone === undefined || input.timezone === null || input.timezone === '' ? null : timeZone(input.timezone);
  const timezone = manualTz ?? auto.timezone;
  const timezone_source = manualTz ? 'manual' : 'auto';
  const country = text(input.country, 'country', 2) ?? auto.country;

  let preapproved: { id: string; campaign_id: string | null; ad_id: string | null } | null = null;
  if (input.preapproved_id !== undefined && input.preapproved_id !== null) {
    preapproved = await db
      .prepare('SELECT id, campaign_id, ad_id FROM preapproved_map WHERE id = ?1 AND active = 1 AND deleted_at IS NULL')
      .bind(String(input.preapproved_id))
      .first();
    if (!preapproved) fail('preapproved_id: unknown or inactive ready message');
  }

  // بند التشديد ٢: رقم/إيميل متسجل في سجل الكبت (منع سابق أو إخفاء هوية) ← الكارت الجديد يبدأ ممنوع (الأشد أمانًا).
  const supIds = await suppressionMatchIdentities({ email: mail, phones: contacts.map((c) => c.phone_e164) });
  const supMessages = await isSuppressed(db, 'messages', supIds);
  const supAds = await isSuppressed(db, 'ads', supIds);

  const id = ulid();
  const at = now.toISOString();
  const row = {
    parent_name, email: mail, country, state_city, timezone, timezone_source, language, source_key,
    priority, next_step, next_step_at, assignee_id, out_of_market: auto.outOfMarket, notes,
    contact_opt_out: supMessages, ads_opt_out: supAds,
  };
  tx.run(
    `INSERT INTO families (id, parent_name, email, country, state_city, timezone, timezone_source, language, source_key,
       stage_key, priority, next_step, next_step_at, assignee_id, out_of_market, notes, contact_opt_out, contact_opt_out_at, ads_opt_out, ads_opt_out_at, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'new_conversation', ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?20)`,
    [id, parent_name, mail, country, state_city, timezone, timezone_source, language, source_key,
      priority, next_step, next_step_at, assignee_id, auto.outOfMarket ? 1 : 0, notes,
      supMessages ? 1 : 0, supMessages ? at : null, supAds ? 1 : 0, supAds ? at : null, at, tx.actor],
    { entity: 'families', entityId: id, action: 'create', after: row },
  );
  for (const c of contacts) {
    const cid = ulid();
    tx.run(
      `INSERT INTO family_contacts (id, family_id, phone_e164, relation, is_primary, has_whatsapp, created_at, created_by, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?7)`,
      [cid, id, c.phone_e164, c.relation, c.is_primary ? 1 : 0, c.has_whatsapp === null ? null : c.has_whatsapp ? 1 : 0, at, tx.actor],
      { entity: 'family_contacts', entityId: cid, action: 'create', after: { family_id: id, ...c } },
    );
  }
  // الكارت وارث علم كبت ← كل هوياته (الإيميل والأرقام) تتكتب في سجل الكبت، مش اللي طابقت بس.
  if (supMessages || supAds) {
    const own = await suppressionIdentities({ email: mail, phones: contacts.map((c) => c.phone_e164) });
    if (supMessages) writeSuppression(tx, 'messages', own, id, at);
    if (supAds) writeSuppression(tx, 'ads', own, id, at);
  }
  if (preapproved) {
    const aid = ulid();
    tx.run(
      `INSERT INTO ads_attribution (id, family_id, preapproved_id, campaign_id, ad_id, clicked_at, touch, created_at, created_by, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'first', ?6, ?7, ?6)`,
      [aid, id, preapproved.id, preapproved.campaign_id, preapproved.ad_id, at, tx.actor],
      { entity: 'ads_attribution', entityId: aid, action: 'create', after: { family_id: id, preapproved_id: preapproved.id, touch: 'first' } },
    );
  }
  tx.emit('family.created', { familyId: id });
  return id;
}

export function childFields(input: Input, now: Date, partial: boolean) {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
  const out: Record<string, unknown> = {};
  if (!partial || has('name')) out.name = text(input.name, 'name', MAX_NAME_UNITS, true);
  if (!partial || has('birth_year')) {
    const y = input.birth_year;
    if (y !== undefined && y !== null && (!Number.isInteger(y) || (y as number) < 1990 || (y as number) > now.getUTCFullYear())) fail('birth_year invalid');
    out.birth_year = y ?? null;
  }
  if (has('age')) {
    // السن وقت التسجيل + تاريخه، عشان ميتجمدش (CLAUDE.md §٦).
    const a = input.age;
    if (a === null) {
      out.age_at = null;
      out.age_recorded_at = null;
    } else {
      if (!Number.isInteger(a) || (a as number) < 0 || (a as number) > 30) fail('age invalid');
      out.age_at = a;
      out.age_recorded_at = now.toISOString();
    }
  }
  if (!partial || has('level_key')) out.level_key = oneOf(input.level_key, CHILD_LEVEL_KEYS, 'level_key');
  if (!partial || has('goal_key')) out.goal_key = oneOf(input.goal_key, CHILD_GOAL_KEYS, 'goal_key');
  if (!partial || has('teacher_gender_pref')) out.teacher_gender_pref = oneOf(input.teacher_gender_pref, TEACHER_GENDER_PREFS, 'teacher_gender_pref');
  if (!partial || has('notes')) out.notes = text(input.notes, 'notes', 1000);
  return out;
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const CHILD_NAME_MATCH = 'SELECT 1 FROM children WHERE family_id=?1 AND deleted_at IS NULL AND trim(name) COLLATE NOCASE=trim(?2)';
export async function queueChild(ctx: WriteCtx, familyId: string, input: Input, manual = false) {
  const { db, tx, auth, now } = ctx;
  const f = await getFamilyScoped(db, auth, familyId);
  if (f.anonymized_at) throw new ApiError('conflict', REASON_TEXT.record_gone, 'record_gone');
  const v: Record<string, unknown> = { age_at: null, age_recorded_at: null, ...childFields(input, now, false) };
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const confirmed = manual && input.confirm_duplicate !== undefined ? bool(input.confirm_duplicate, 'confirm_duplicate') : false;
  if (manual && !confirmed) {
    const identity = [familyId, v.name];
    if (await db.prepare(CHILD_NAME_MATCH).bind(...identity).first()) throw new ApiError('conflict', REASON_TEXT.possible_duplicate, 'possible_duplicate');
    tx.assert('SELECT 1 WHERE NOT EXISTS ('+CHILD_NAME_MATCH+')',identity);
  }
  const id = ulid();
  const at = now.toISOString();
  tx.run(
    `INSERT INTO children (id, family_id, name, birth_year, age_at, age_recorded_at, level_key, goal_key, teacher_gender_pref, notes, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?11)`,
    [id, familyId, v.name, v.birth_year, v.age_at, v.age_recorded_at, v.level_key, v.goal_key, v.teacher_gender_pref, v.notes, at, tx.actor],
    { entity: 'children', entityId: id, action: 'create', after: { family_id: familyId, ...v, ...(confirmed ? {confirm_duplicate:true} : {}) } },
  );
  tx.emit('family.updated', { familyId, fields: ['children'] });
  return id;
}
