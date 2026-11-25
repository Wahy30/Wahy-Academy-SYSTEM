// منطق وحدة families — الكاتب الوحيد لجداولها.
// قاعدة الـ race (TASKS.md مهمة ٣): أي UPDATE بيعتمد على قيمة اتقرت قبله ← `WHERE updated_at = ?` في الـ UPDATE نفسه
// + tx.expect() اللي بيحوّل «الصف اتغير» (changes = 0) لـ conflict ويرفض الـ batch كله (مفيش audit ولا حدث كذابين).
// مفيش log لأي بيانات شخصية أو أرقام.
import { ApiError, type Authorization } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import { CURRENCIES } from '../../contracts/types';
import { normalizePhone, PhoneError, phoneDefaults } from '../../shared/phone';
import { ulid } from '../../shared/ulid';
import { redactAudit, redactRelated, REDACTED, type RedactionTarget } from '../../worker/audit-redaction';
import { getUserRef } from '../core/queries';
import {
  ANONYMIZE_REASON_KEYS,
  CHILD_GOAL_KEYS,
  CHILD_LEVEL_KEYS,
  OBJECTION_KEYS,
  PRIORITIES,
  QUALIFICATION_QUESTION_KEYS,
  RELATIONS,
  SOURCE_KEYS,
  TEACHER_GENDER_PREFS,
} from './keys';
import { canonicalFamilyId, canSeePhones, FAMILY_AND_MERGED_SQL, getFamilyScoped, MERGED_CHAIN_SQL, scopeWhere, type ContactRow, type FamilyRow } from './queries';

type Input = Record<string, unknown>;

export interface Ctx {
  db: D1Database;
  tx: Tx;
  auth: Authorization;
  now: Date;
}

// ---------- تحقق المدخلات ----------

const fail = (m: string): never => {
  throw new ApiError('validation', m);
};

function text(v: unknown, field: string, max: number, required: true): string;
function text(v: unknown, field: string, max: number, required?: false): string | null;
function text(v: unknown, field: string, max: number, required = false): string | null {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
    if (required) fail(`${field} required`);
    return null;
  }
  if (typeof v !== 'string') fail(`${field} must be text`);
  const s = (v as string).trim();
  if (s.length > max) fail(`${field} too long (max ${max})`);
  return s;
}

function oneOf<T extends string>(v: unknown, list: readonly T[], field: string, required: true): T;
function oneOf<T extends string>(v: unknown, list: readonly T[], field: string, required?: false): T | null;
function oneOf<T extends string>(v: unknown, list: readonly T[], field: string, required = false): T | null {
  if (v === undefined || v === null || v === '') {
    if (required) fail(`${field} required`);
    return null;
  }
  if (!(list as readonly unknown[]).includes(v)) fail(`${field}: unknown key`);
  return v as T;
}

function dateTime(v: unknown, field: string): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) fail(`${field} must be an ISO date-time`);
  const t = Date.parse(v as string);
  if (Number.isNaN(t)) fail(`${field} must be an ISO date-time`);
  return new Date(t).toISOString();
}

/** سماح ساعة في الماضي (ساعات الأجهزة) — أقدم من كده الكارت هيتولد «ضايع» فورًا (مراجعة PR #4 نقطة ٣). */
export const NEXT_STEP_PAST_GRACE_MS = 60 * 60 * 1000;
function nextStepAt(v: unknown, now: Date): string {
  const iso = dateTime(v, 'next_step_at');
  if (Date.parse(iso) < now.getTime() - NEXT_STEP_PAST_GRACE_MS) fail('next_step_at is in the past');
  return iso;
}

function bool(v: unknown, field: string): boolean {
  if (typeof v !== 'boolean') fail(`${field} must be true/false`);
  return v as boolean;
}

function expected(v: unknown): string {
  if (typeof v !== 'string' || !v) fail('expected_updated_at required (reload the card)');
  return v as string;
}

function timeZone(v: unknown): string {
  if (typeof v !== 'string' || !v) fail('timezone must be an IANA zone');
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: v as string });
  } catch {
    fail('timezone must be an IANA zone');
  }
  return v as string;
}

function email(v: unknown): string | null {
  const s = text(v, 'email', 200);
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail('invalid email');
  return s ? s.toLowerCase() : null;
}

function phone(v: unknown): string {
  try {
    return normalizePhone(v);
  } catch (e) {
    if (e instanceof PhoneError) throw new ApiError('validation', e.message);
    throw e;
  }
}

const me = (auth: Authorization): string | null => (auth.principal.kind === 'user' ? auth.principal.userId : null);

async function assignee(db: D1Database, auth: Authorization, v: unknown): Promise<string> {
  const id = text(v, 'assignee_id', 40, true);
  // المبيعات (own) تقدر تسند لنفسها بس — وإلا الكارت يختفي منها.
  if (auth.scope === 'own' && id !== me(auth)) fail('you can only assign cards to yourself');
  const u = await getUserRef(db, id);
  if (!u || !u.active || u.role === 'teacher') fail('assignee must be an active staff user');
  return id;
}

/** commit مع تحويل قيود الـ DB لـ conflict (نفس الرقم في كارتين، سباق على نفس الصف). */
async function commit(tx: Tx): Promise<void> {
  try {
    await tx.commit();
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    // migration 0010: كتابة بيانات شخصية على كارت مخفي (سباق مع الإخفاء) ← الـ batch كله اترفض.
    if (msg.includes('family_anonymized')) throw new ApiError('conflict', 'card was anonymized');
    // migration 0012: سطر جديد على كارت اتدمج/اتمسح في نفس اللحظة.
    if (msg.includes('family_closed')) throw new ApiError('conflict', 'card was merged or deleted');
    if (/UNIQUE constraint failed: family_contacts\.phone_e164/i.test(msg)) throw new ApiError('conflict', 'phone already belongs to a card');
    if (/UNIQUE constraint failed/i.test(msg)) throw new ApiError('conflict', 'duplicate record');
    throw e;
  }
}

// ---------- القراءة ----------

function contactView(c: ContactRow, phones: boolean) {
  return {
    id: c.id,
    relation: c.relation,
    is_primary: c.is_primary === 1,
    has_whatsapp: c.has_whatsapp === null ? null : c.has_whatsapp === 1,
    updated_at: c.updated_at,
    ...(phones ? { phone_e164: c.phone_e164 } : {}),
  };
}

function familyView(f: FamilyRow) {
  return {
    ...f,
    out_of_market: f.out_of_market === 1,
    contact_opt_out: f.contact_opt_out === 1,
  };
}

export async function getCard(ctx: Ctx, id: string) {
  const f = await getFamilyScoped(ctx.db, ctx.auth, id);
  const phones = canSeePhones(ctx.auth);
  const [contacts, children, answers, objections, referrals, attribution] = await ctx.db.batch([
    ctx.db.prepare('SELECT * FROM family_contacts WHERE family_id = ?1 AND deleted_at IS NULL ORDER BY is_primary DESC, created_at').bind(id),
    ctx.db.prepare('SELECT * FROM children WHERE family_id = ?1 AND deleted_at IS NULL ORDER BY created_at').bind(id),
    ctx.db.prepare('SELECT id, question_key, answer, answered_at, updated_at FROM qualification_answers WHERE family_id = ?1 AND deleted_at IS NULL').bind(id),
    ctx.db.prepare('SELECT id, objection_key, note, at FROM family_objections WHERE family_id = ?1 AND deleted_at IS NULL ORDER BY at').bind(id),
    ctx.db
      .prepare('SELECT * FROM referrals WHERE (referrer_family_id = ?1 OR referred_family_id = ?1) AND deleted_at IS NULL ORDER BY created_at')
      .bind(id),
    ctx.db.prepare('SELECT * FROM ads_attribution WHERE family_id = ?1 AND deleted_at IS NULL ORDER BY clicked_at').bind(id),
  ]);
  return {
    family: familyView(f),
    contacts: (contacts!.results as unknown as ContactRow[]).map((c) => contactView(c, phones)),
    children: children!.results,
    qualification_answers: answers!.results,
    objections: objections!.results,
    referrals: referrals!.results,
    attribution: attribution!.results,
  };
}

export async function listFamilies(ctx: Ctx, q: { limit?: string; cursor?: string; stage?: string; phone?: string }) {
  const s = scopeWhere(ctx.auth, 'f.assignee_id');
  const where = ['f.deleted_at IS NULL', s.sql];
  const params: unknown[] = [...s.params];
  if (q.stage) {
    where.push('f.stage_key = ?');
    params.push(q.stage);
  }
  if (q.phone) {
    if (!canSeePhones(ctx.auth)) throw new ApiError('forbidden', 'phone search needs families.phones.read');
    where.push('f.id IN (SELECT family_id FROM family_contacts WHERE phone_e164 = ?)');
    params.push(phone(q.phone));
  }
  if (q.cursor) {
    where.push('f.id < ?');
    params.push(q.cursor);
  }
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 100);
  const phones = canSeePhones(ctx.auth);
  const { results } = await ctx.db
    .prepare(
      `SELECT f.id, f.parent_name, f.source_key, f.stage_key, f.priority, f.next_step, f.next_step_at, f.assignee_id,
              f.out_of_market, f.contact_opt_out, f.timezone, f.updated_at
              ${phones ? ', (SELECT phone_e164 FROM family_contacts c WHERE c.family_id = f.id AND c.is_primary = 1 AND c.deleted_at IS NULL) AS primary_phone' : ''}
       FROM families f WHERE ${where.join(' AND ')} ORDER BY f.id DESC LIMIT ?`,
    )
    .bind(...params, limit)
    .all<{ id: string; out_of_market: number; contact_opt_out: number }>();
  return {
    families: results.map((r) => ({ ...r, out_of_market: r.out_of_market === 1, contact_opt_out: r.contact_opt_out === 1 })),
    next_cursor: results.length === limit ? results[results.length - 1]!.id : null,
  };
}

/** فحص قبل الإنشاء: الرقم ده عليه كارت؟ (الـ id بيرجع بس لو الكارت جوه نطاقك). */
export async function lookupPhone(ctx: Ctx, raw: unknown) {
  if (!canSeePhones(ctx.auth)) throw new ApiError('forbidden', 'needs families.phones.read');
  const e164 = phone(raw);
  const r = await ctx.db
    .prepare(
      `SELECT f.id, f.assignee_id, f.merged_into_id FROM family_contacts c JOIN families f ON f.id = c.family_id WHERE c.phone_e164 = ?1`,
    )
    .bind(e164)
    .first<{ id: string; assignee_id: string; merged_into_id: string | null }>();
  if (!r) return { phone_e164: e164, exists: false, family_id: null };
  // الكارت النهائي (دمج متسلسل A ← B ← C)، والنطاق بيتحسب عليه هو مش على الكارت اللي الرقم عليه.
  const finalId = r.merged_into_id ? await canonicalFamilyId(ctx.db, r.id) : r.id;
  const owner = finalId === r.id ? r.assignee_id : (await ctx.db.prepare('SELECT assignee_id FROM families WHERE id = ?1').bind(finalId).first<{ assignee_id: string }>())?.assignee_id;
  const visible = ctx.auth.scope === 'all' || owner === me(ctx.auth);
  return { phone_e164: e164, exists: true, family_id: visible ? finalId : null };
}

// ---------- إنشاء الكارت ----------

interface ContactInput {
  phone_e164: string;
  relation: string;
  is_primary: boolean;
  has_whatsapp: boolean | null;
}

function contactsInput(v: unknown): ContactInput[] {
  if (!Array.isArray(v) || v.length === 0) fail('contacts: at least one phone number is required');
  if ((v as unknown[]).length > 5) fail('contacts: max 5');
  const list = (v as Input[]).map((c) => ({
    phone_e164: phone(c?.phone),
    relation: oneOf(c?.relation ?? 'other', RELATIONS, 'relation', true),
    is_primary: c?.is_primary === true,
    has_whatsapp: c?.has_whatsapp === undefined || c?.has_whatsapp === null ? null : bool(c.has_whatsapp, 'has_whatsapp'),
  }));
  // نفس الرقم مكتوب مرتين بشكلين مختلفين في نفس الطلب
  if (new Set(list.map((c) => c.phone_e164)).size !== list.length) fail('contacts: the same number is repeated');
  const primaries = list.filter((c) => c.is_primary).length;
  if (primaries > 1) fail('contacts: only one primary number');
  if (primaries === 0) list[0]!.is_primary = true;
  return list;
}

export async function createFamily(ctx: Ctx, input: Input) {
  const { db, tx, auth, now } = ctx;
  const contacts = contactsInput(input.contacts);
  const source_key = oneOf(input.source_key, SOURCE_KEYS, 'source_key', true);
  const next_step = text(input.next_step, 'next_step', 300, true);
  const next_step_at = nextStepAt(input.next_step_at, now);
  const assignee_id = await assignee(db, auth, input.assignee_id);
  const parent_name = text(input.parent_name, 'parent_name', 120);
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
  if (existing) throw new ApiError('conflict', 'phone already belongs to a card');

  const primary = contacts.find((c) => c.is_primary)!;
  const auto = phoneDefaults(primary.phone_e164);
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

  const id = ulid();
  const at = now.toISOString();
  const row = {
    parent_name, email: mail, country, state_city, timezone, timezone_source, language, source_key,
    priority, next_step, next_step_at, assignee_id, out_of_market: auto.outOfMarket, notes,
  };
  tx.run(
    `INSERT INTO families (id, parent_name, email, country, state_city, timezone, timezone_source, language, source_key,
       stage_key, priority, next_step, next_step_at, assignee_id, out_of_market, notes, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'new_conversation', ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?16)`,
    [id, parent_name, mail, country, state_city, timezone, timezone_source, language, source_key,
      priority, next_step, next_step_at, assignee_id, auto.outOfMarket ? 1 : 0, notes, at, tx.actor],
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
  await commit(tx);
  return getCard({ ...ctx }, id);
}

// ---------- تعديل الكارت ----------

export async function updateFamily(ctx: Ctx, id: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const before = await getFamilyScoped(db, auth, id);
  const exp = expected(input.expected_updated_at);
  if (exp !== before.updated_at) throw new ApiError('conflict', 'card changed since you loaded it; reload');
  if (before.anonymized_at) throw new ApiError('conflict', 'card was anonymized');

  const set: Record<string, unknown> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
  if (has('parent_name')) set.parent_name = text(input.parent_name, 'parent_name', 120);
  if (has('email')) set.email = email(input.email);
  if (has('country')) set.country = text(input.country, 'country', 2);
  if (has('state_city')) set.state_city = text(input.state_city, 'state_city', 120);
  if (has('language')) set.language = text(input.language, 'language', 20);
  if (has('notes')) set.notes = text(input.notes, 'notes', 2000);
  if (has('source_key')) set.source_key = oneOf(input.source_key, SOURCE_KEYS, 'source_key', true);
  if (has('priority')) set.priority = oneOf(input.priority, PRIORITIES, 'priority');
  if (has('next_step')) set.next_step = text(input.next_step, 'next_step', 300, true);
  if (has('next_step_at')) set.next_step_at = nextStepAt(input.next_step_at, now);
  if (has('assignee_id')) set.assignee_id = await assignee(db, auth, input.assignee_id);
  if (has('out_of_market')) set.out_of_market = bool(input.out_of_market, 'out_of_market') ? 1 : 0;
  if (has('timezone') && input.timezone !== null) {
    // الموظف غيّرها ← manual.
    set.timezone = timeZone(input.timezone);
    set.timezone_source = 'manual';
  } else if (input.timezone_source === 'auto') {
    // رجوع للافتراضي من الرقم الأساسي الحالي.
    const p = await db
      .prepare('SELECT phone_e164 FROM family_contacts WHERE family_id = ?1 AND is_primary = 1 AND deleted_at IS NULL')
      .bind(id)
      .first<{ phone_e164: string }>();
    set.timezone = p ? phoneDefaults(p.phone_e164).timezone : null;
    set.timezone_source = 'auto';
  } else if (has('timezone_source')) fail('timezone_source: send timezone to set manual, or "auto"');

  const fields = Object.keys(set).filter((k) => set[k] !== (before as unknown as Input)[k]);
  if (fields.length === 0) return getCard(ctx, id);
  const at = now.toISOString();
  const cols = fields.map((k, i) => `${k} = ?${i + 3}`).join(', ');
  tx.expect('families', id, exp);
  tx.run(
    `UPDATE families SET ${cols}, updated_at = ?2 WHERE id = ?1 AND updated_at = ?${fields.length + 3}`,
    [id, at, ...fields.map((k) => set[k]), exp],
    {
      entity: 'families', entityId: id, action: 'update',
      before: Object.fromEntries(fields.map((k) => [k, (before as unknown as Input)[k]])),
      after: Object.fromEntries(fields.map((k) => [k, set[k]])),
    },
  );
  tx.emit('family.updated', { familyId: id, fields });
  await commit(tx);
  return getCard(ctx, id);
}

/** «ماتتواصلوش معايا». مبيمسحش حاجة — بيوقف المتابعة والرسايل (tasks/conversations بيقروا isOptedOut). */
export async function setOptOut(ctx: Ctx, id: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const before = await getFamilyScoped(db, auth, id);
  const exp = expected(input.expected_updated_at);
  const optOut = bool(input.opt_out, 'opt_out');
  if (before.anonymized_at && !optOut) throw new ApiError('conflict', 'card was anonymized');
  if ((before.contact_opt_out === 1) === optOut) return getCard(ctx, id);
  const at = now.toISOString();
  tx.expect('families', id, exp);
  tx.run(
    `UPDATE families SET contact_opt_out = ?2, contact_opt_out_at = ?3, updated_at = ?4 WHERE id = ?1 AND updated_at = ?5`,
    [id, optOut ? 1 : 0, optOut ? at : null, at, exp],
    { entity: 'families', entityId: id, action: optOut ? 'opt_out' : 'opt_in', before: { contact_opt_out: !optOut }, after: { contact_opt_out: optOut } },
  );
  tx.emit('family.updated', { familyId: id, fields: ['contact_opt_out'] });
  await commit(tx);
  return getCard(ctx, id);
}

// ---------- الأرقام ----------

export async function addContact(ctx: Ctx, familyId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const f = await getFamilyScoped(db, auth, familyId);
  if (f.anonymized_at) throw new ApiError('conflict', 'card was anonymized');
  const [c] = contactsInput([input]);
  c!.is_primary = input.is_primary === true;
  const owner = await db.prepare('SELECT family_id FROM family_contacts WHERE phone_e164 = ?1').bind(c!.phone_e164).first();
  if (owner) throw new ApiError('conflict', 'phone already belongs to a card');
  const at = now.toISOString();
  const cid = ulid();
  if (c!.is_primary) {
    tx.run(
      `UPDATE family_contacts SET is_primary = 0, updated_at = ?2 WHERE family_id = ?1 AND is_primary = 1 AND deleted_at IS NULL`,
      [familyId, at],
      { entity: 'family_contacts', entityId: familyId, action: 'unset_primary' },
    );
  }
  tx.run(
    `INSERT INTO family_contacts (id, family_id, phone_e164, relation, is_primary, has_whatsapp, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?7)`,
    [cid, familyId, c!.phone_e164, c!.relation, c!.is_primary ? 1 : 0, c!.has_whatsapp === null ? null : c!.has_whatsapp ? 1 : 0, at, tx.actor],
    { entity: 'family_contacts', entityId: cid, action: 'create', after: { family_id: familyId, ...c } },
  );
  tx.emit('family.updated', { familyId, fields: ['contacts'] });
  await commit(tx);
  return getCard(ctx, familyId);
}

async function contactOf(ctx: Ctx, familyId: string, contactId: string): Promise<ContactRow> {
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  if (f.anonymized_at) throw new ApiError('conflict', 'card was anonymized');
  const c = await ctx.db
    .prepare('SELECT * FROM family_contacts WHERE id = ?1 AND family_id = ?2 AND deleted_at IS NULL')
    .bind(contactId, familyId)
    .first<ContactRow>();
  if (!c) throw new ApiError('not_found', 'contact not found');
  return c;
}

/** تعديل العلاقة/واتساب/الأساسي. الرقم نفسه ميتعدلش — رقم جديد = سطر جديد (CLAUDE.md §٦). */
export async function updateContact(ctx: Ctx, familyId: string, contactId: string, input: Input) {
  const { tx, now } = ctx;
  const c = await contactOf(ctx, familyId, contactId);
  const exp = expected(input.expected_updated_at);
  if (input.phone !== undefined || input.phone_e164 !== undefined) fail('a number cannot be edited; add the new number as a new contact');
  const relation = input.relation === undefined ? c.relation : oneOf(input.relation, RELATIONS, 'relation', true);
  const has_whatsapp = input.has_whatsapp === undefined ? c.has_whatsapp : input.has_whatsapp === null ? null : bool(input.has_whatsapp, 'has_whatsapp') ? 1 : 0;
  const makePrimary = input.is_primary === true && c.is_primary !== 1;
  if (input.is_primary === false && c.is_primary === 1) fail('set another number as primary instead');
  const at = now.toISOString();
  tx.expect('family_contacts', contactId, exp);
  if (makePrimary) {
    tx.run(
      `UPDATE family_contacts SET is_primary = 0, updated_at = ?2 WHERE family_id = ?1 AND is_primary = 1 AND deleted_at IS NULL`,
      [familyId, at],
      { entity: 'family_contacts', entityId: familyId, action: 'unset_primary' },
    );
  }
  tx.run(
    `UPDATE family_contacts SET relation = ?2, has_whatsapp = ?3, is_primary = ?4, updated_at = ?5 WHERE id = ?1 AND updated_at = ?6`,
    [contactId, relation, has_whatsapp, makePrimary ? 1 : c.is_primary, at, exp],
    {
      entity: 'family_contacts', entityId: contactId, action: 'update',
      before: { relation: c.relation, has_whatsapp: c.has_whatsapp, is_primary: c.is_primary === 1 },
      after: { relation, has_whatsapp, is_primary: makePrimary || c.is_primary === 1 },
    },
  );
  tx.emit('family.updated', { familyId, fields: ['contacts'] });
  await commit(tx);
  return getCard(ctx, familyId);
}

/** شيل رقم غلط. الرقم بيرجع متاح (phone_e164 = NULL)، والقيمة القديمة في audit. الأساسي ميتشالش. */
export async function removeContact(ctx: Ctx, familyId: string, contactId: string, input: Input) {
  const { tx, now } = ctx;
  const c = await contactOf(ctx, familyId, contactId);
  const exp = expected(input.expected_updated_at);
  if (c.is_primary === 1) fail('cannot remove the primary number; set another number as primary first');
  const at = now.toISOString();
  tx.expect('family_contacts', contactId, exp);
  tx.run(
    `UPDATE family_contacts SET phone_e164 = NULL, deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [contactId, at, exp],
    { entity: 'family_contacts', entityId: contactId, action: 'delete', before: { phone_e164: c.phone_e164, relation: c.relation } },
  );
  tx.emit('family.updated', { familyId, fields: ['contacts'] });
  await commit(tx);
  return getCard(ctx, familyId);
}

// ---------- الأطفال ----------

function childFields(input: Input, now: Date, partial: boolean) {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
  const out: Record<string, unknown> = {};
  if (!partial || has('name')) out.name = text(input.name, 'name', 120, true);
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

export async function addChild(ctx: Ctx, familyId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const f = await getFamilyScoped(db, auth, familyId);
  if (f.anonymized_at) throw new ApiError('conflict', 'card was anonymized');
  const v: Record<string, unknown> = { age_at: null, age_recorded_at: null, ...childFields(input, now, false) };
  const id = ulid();
  const at = now.toISOString();
  tx.run(
    `INSERT INTO children (id, family_id, name, birth_year, age_at, age_recorded_at, level_key, goal_key, teacher_gender_pref, notes, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?11)`,
    [id, familyId, v.name, v.birth_year, v.age_at, v.age_recorded_at, v.level_key, v.goal_key, v.teacher_gender_pref, v.notes, at, tx.actor],
    { entity: 'children', entityId: id, action: 'create', after: { family_id: familyId, ...v } },
  );
  tx.emit('family.updated', { familyId, fields: ['children'] });
  await commit(tx);
  return getCard(ctx, familyId);
}

async function childOf(ctx: Ctx, familyId: string, childId: string) {
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  if (f.anonymized_at) throw new ApiError('conflict', 'card was anonymized');
  const c = await ctx.db
    .prepare('SELECT * FROM children WHERE id = ?1 AND family_id = ?2 AND deleted_at IS NULL')
    .bind(childId, familyId)
    .first<Record<string, unknown> & { updated_at: string }>();
  if (!c) throw new ApiError('not_found', 'child not found');
  return c;
}

export async function updateChild(ctx: Ctx, familyId: string, childId: string, input: Input) {
  const { tx, now } = ctx;
  const c = await childOf(ctx, familyId, childId);
  const exp = expected(input.expected_updated_at);
  const set = childFields(input, now, true);
  const fields = Object.keys(set).filter((k) => set[k] !== c[k]);
  if (!fields.length) return getCard(ctx, familyId);
  const at = now.toISOString();
  tx.expect('children', childId, exp);
  tx.run(
    `UPDATE children SET ${fields.map((k, i) => `${k} = ?${i + 3}`).join(', ')}, updated_at = ?2 WHERE id = ?1 AND updated_at = ?${fields.length + 3}`,
    [childId, at, ...fields.map((k) => set[k]), exp],
    {
      entity: 'children', entityId: childId, action: 'update',
      before: Object.fromEntries(fields.map((k) => [k, c[k]])),
      after: Object.fromEntries(fields.map((k) => [k, set[k]])),
    },
  );
  tx.emit('family.updated', { familyId, fields: ['children'] });
  await commit(tx);
  return getCard(ctx, familyId);
}

export async function removeChild(ctx: Ctx, familyId: string, childId: string, input: Input) {
  const { tx, now } = ctx;
  await childOf(ctx, familyId, childId);
  const exp = expected(input.expected_updated_at);
  const at = now.toISOString();
  tx.expect('children', childId, exp);
  tx.run(`UPDATE children SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [childId, at, exp], {
    entity: 'children', entityId: childId, action: 'delete',
  });
  tx.emit('family.updated', { familyId, fields: ['children'] });
  await commit(tx);
  return getCard(ctx, familyId);
}

// ---------- التأهيل والاعتراضات ----------

/** إجابة واحدة سارية لكل سؤال: أول مرة INSERT، بعد كده UPDATE بـ optimistic check. */
export async function answerQuestion(ctx: Ctx, familyId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const f = await getFamilyScoped(db, auth, familyId);
  if (f.anonymized_at) throw new ApiError('conflict', 'card was anonymized');
  const question_key = oneOf(input.question_key, QUALIFICATION_QUESTION_KEYS, 'question_key', true);
  const answer = text(input.answer, 'answer', 500, true);
  const at = now.toISOString();
  const cur = await db
    .prepare('SELECT id, answer, updated_at FROM qualification_answers WHERE family_id = ?1 AND question_key = ?2 AND deleted_at IS NULL')
    .bind(familyId, question_key)
    .first<{ id: string; answer: string; updated_at: string }>();
  if (!cur) {
    const id = ulid();
    tx.run(
      `INSERT INTO qualification_answers (id, family_id, question_key, answer, answered_at, created_at, created_by, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?5)`,
      [id, familyId, question_key, answer, at, tx.actor],
      { entity: 'qualification_answers', entityId: id, action: 'create', after: { family_id: familyId, question_key, answer } },
    );
  } else {
    if (cur.answer === answer) return getCard(ctx, familyId);
    const exp = input.expected_updated_at === undefined ? cur.updated_at : expected(input.expected_updated_at);
    tx.expect('qualification_answers', cur.id, exp);
    tx.run(
      `UPDATE qualification_answers SET answer = ?2, answered_at = ?3, updated_at = ?3 WHERE id = ?1 AND updated_at = ?4`,
      [cur.id, answer, at, exp],
      { entity: 'qualification_answers', entityId: cur.id, action: 'update', before: { question_key, answer: cur.answer }, after: { question_key, answer } },
    );
  }
  tx.emit('family.updated', { familyId, fields: ['qualification_answers'] });
  await commit(tx);
  return getCard(ctx, familyId);
}

export async function addObjection(ctx: Ctx, familyId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const f = await getFamilyScoped(db, auth, familyId);
  if (f.anonymized_at) throw new ApiError('conflict', 'card was anonymized');
  const objection_key = oneOf(input.objection_key, OBJECTION_KEYS, 'objection_key', true);
  const note = text(input.note, 'note', 500);
  const id = ulid();
  const at = now.toISOString();
  tx.run(
    `INSERT INTO family_objections (id, family_id, objection_key, note, at, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?5)`,
    [id, familyId, objection_key, note, at, tx.actor],
    { entity: 'family_objections', entityId: id, action: 'create', after: { family_id: familyId, objection_key, note } },
  );
  tx.emit('family.updated', { familyId, fields: ['objections'] });
  await commit(tx);
  return getCard(ctx, familyId);
}

// ---------- الترشيحات ----------

export async function createReferral(ctx: Ctx, input: Input) {
  const { db, tx, auth, now } = ctx;
  const referred = text(input.referred_family_id, 'referred_family_id', 40, true);
  const referrer = text(input.referrer_family_id, 'referrer_family_id', 40, true);
  if (referred === referrer) fail('a family cannot refer itself');
  await getFamilyScoped(db, auth, referred); // الأسرة الجديدة لازم تكون جوه نطاقك
  const r = await db.prepare('SELECT id FROM families WHERE id = ?1 AND deleted_at IS NULL').bind(referrer).first();
  if (!r) fail('referrer family not found');
  const dup = await db.prepare('SELECT id FROM referrals WHERE referred_family_id = ?1 AND deleted_at IS NULL').bind(referred).first();
  if (dup) throw new ApiError('conflict', 'this family already has a referrer');
  const id = ulid();
  const at = now.toISOString();
  tx.run(
    `INSERT INTO referrals (id, referrer_family_id, referred_family_id, reward_status, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, 'open', ?4, ?5, ?4)`,
    [id, referrer, referred, at, tx.actor],
    { entity: 'referrals', entityId: id, action: 'create', after: { referrer_family_id: referrer, referred_family_id: referred } },
  );
  tx.emit('family.updated', { familyId: referred, fields: ['referral'] });
  await commit(tx);
  return db.prepare('SELECT * FROM referrals WHERE id = ?1').bind(id).first();
}

/** open ← approved ← paid. القيمة بيحطها اللي بيعتمد (TODO §١٤ س٦: مفيش قيمة افتراضية في الكود). */
export async function setReferralReward(ctx: Ctx, id: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const userId = me(auth);
  if (!userId) throw new ApiError('forbidden', 'a staff user must approve rewards');
  const cur = await db.prepare('SELECT * FROM referrals WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<{
    reward_status: string; reward_value: number | null; reward_currency: string | null; updated_at: string;
  }>();
  if (!cur) throw new ApiError('not_found', 'referral not found');
  const exp = expected(input.expected_updated_at);
  const status = oneOf(input.reward_status, ['approved', 'paid'] as const, 'reward_status', true);
  const allowed = (cur.reward_status === 'open' && status === 'approved') || (cur.reward_status === 'approved' && status === 'paid');
  if (!allowed) throw new ApiError('conflict', `cannot move reward from ${cur.reward_status} to ${status}`);
  let value = cur.reward_value;
  let currency = cur.reward_currency;
  if (status === 'approved') {
    if (!Number.isInteger(input.reward_value) || (input.reward_value as number) < 0) fail('reward_value: integer minor units (cents)');
    value = input.reward_value as number;
    currency = oneOf(input.reward_currency, CURRENCIES, 'reward_currency', true);
  }
  const at = now.toISOString();
  tx.expect('referrals', id, exp);
  tx.run(
    `UPDATE referrals SET reward_status = ?2, reward_value = ?3, reward_currency = ?4,
       approved_by = CASE WHEN ?2 = 'approved' THEN ?5 ELSE approved_by END,
       approved_at = CASE WHEN ?2 = 'approved' THEN ?6 ELSE approved_at END, updated_at = ?6
     WHERE id = ?1 AND updated_at = ?7`,
    [id, status, value, currency, userId, at, exp],
    { entity: 'referrals', entityId: id, action: `reward_${status}`, before: { reward_status: cur.reward_status }, after: { reward_status: status, reward_value: value, reward_currency: currency } },
  );
  await commit(tx);
  return db.prepare('SELECT * FROM referrals WHERE id = ?1').bind(id).first();
}

// ---------- خريطة الرسائل الجاهزة ----------

export async function listPreapproved(db: D1Database) {
  const { results } = await db.prepare('SELECT * FROM preapproved_map WHERE deleted_at IS NULL ORDER BY active DESC, created_at DESC').all();
  return results;
}

export async function createPreapproved(ctx: Ctx, input: Input) {
  const { tx, now } = ctx;
  const message_text = text(input.message_text, 'message_text', 500, true);
  const campaign_id = text(input.campaign_id, 'campaign_id', 64);
  const ad_id = text(input.ad_id, 'ad_id', 64);
  const id = ulid();
  const at = now.toISOString();
  tx.run(
    `INSERT INTO preapproved_map (id, message_text, campaign_id, ad_id, active, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?5)`,
    [id, message_text, campaign_id, ad_id, at, tx.actor],
    { entity: 'preapproved_map', entityId: id, action: 'create', after: { message_text, campaign_id, ad_id } },
  );
  await commit(tx);
  return ctx.db.prepare('SELECT * FROM preapproved_map WHERE id = ?1').bind(id).first();
}

export async function updatePreapproved(ctx: Ctx, id: string, input: Input) {
  const { db, tx, now } = ctx;
  const cur = await db.prepare('SELECT * FROM preapproved_map WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<Record<string, unknown> & { updated_at: string }>();
  if (!cur) throw new ApiError('not_found', 'ready message not found');
  const exp = expected(input.expected_updated_at);
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
  const set: Record<string, unknown> = {};
  if (has('message_text')) set.message_text = text(input.message_text, 'message_text', 500, true);
  if (has('campaign_id')) set.campaign_id = text(input.campaign_id, 'campaign_id', 64);
  if (has('ad_id')) set.ad_id = text(input.ad_id, 'ad_id', 64);
  if (has('active')) set.active = bool(input.active, 'active') ? 1 : 0;
  const fields = Object.keys(set).filter((k) => set[k] !== cur[k]);
  if (fields.length) {
    const at = now.toISOString();
    tx.expect('preapproved_map', id, exp);
    tx.run(
      `UPDATE preapproved_map SET ${fields.map((k, i) => `${k} = ?${i + 3}`).join(', ')}, updated_at = ?2 WHERE id = ?1 AND updated_at = ?${fields.length + 3}`,
      [id, at, ...fields.map((k) => set[k]), exp],
      { entity: 'preapproved_map', entityId: id, action: 'update', before: Object.fromEntries(fields.map((k) => [k, cur[k]])), after: Object.fromEntries(fields.map((k) => [k, set[k]])) },
    );
    await commit(tx);
  }
  return db.prepare('SELECT * FROM preapproved_map WHERE id = ?1').bind(id).first();
}

// ---------- دمج كارتين (الإدارة) ----------

const ids = async (db: D1Database, sql: string, ...p: unknown[]) =>
  (await db.prepare(sql).bind(...p).all<{ id: string }>()).results.map((r) => r.id);

/**
 * بيدمج source في target: الأرقام والأطفال والتأهيل والاعتراضات والإسناد والترشيحات بتتنقل لـ target،
 * و source بيتقفل (deleted_at + merged_into_id). الوحدات التانية بتنقل صفوفها من الحدث family.merged.
 * كله في batch واحد بعد optimistic check على الكارتين — يا الدمج كله يحصل يا ولا حاجة.
 */
export async function mergeFamilies(ctx: Ctx, targetId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const sourceId = text(input.source_family_id, 'source_family_id', 40, true);
  if (sourceId === targetId) fail('cannot merge a card into itself');
  const target = await getFamilyScoped(db, auth, targetId);
  const source = await getFamilyScoped(db, auth, sourceId);
  const tExp = expected(input.expected_updated_at);
  const sExp = expected(input.source_expected_updated_at);
  if (target.anonymized_at || source.anonymized_at) throw new ApiError('conflict', 'cannot merge an anonymized card');
  const at = now.toISOString();
  const T = targetId;
  const S = sourceId;

  const moved = {
    contacts: await ids(db, 'SELECT id FROM family_contacts WHERE family_id = ?1', S),
    children: await ids(db, 'SELECT id FROM children WHERE family_id = ?1 AND deleted_at IS NULL', S),
    qualification_answers: await ids(db, 'SELECT id FROM qualification_answers WHERE family_id = ?1 AND deleted_at IS NULL', S),
    objections: await ids(db, 'SELECT id FROM family_objections WHERE family_id = ?1 AND deleted_at IS NULL', S),
    attribution: await ids(db, 'SELECT id FROM ads_attribution WHERE family_id = ?1 AND deleted_at IS NULL', S),
    referrals: await ids(db, 'SELECT id FROM referrals WHERE (referrer_family_id = ?1 OR referred_family_id = ?1) AND deleted_at IS NULL', S),
  };
  const m = (what: string, extra?: unknown) => ({ entity: 'families', entityId: T, action: `merge_${what}`, after: { source_family_id: S, ...(extra as object) } });

  tx.expect('families', T, tExp).expect('families', S, sExp);
  // الحقول الفاضية في target بتتملى من source. opt-out من أي واحد فيهم بيفضل (الأمان الأول).
  tx.run(
    `UPDATE families SET
       parent_name = COALESCE(parent_name, (SELECT parent_name FROM families WHERE id = ?2)),
       email = COALESCE(email, (SELECT email FROM families WHERE id = ?2)),
       country = COALESCE(country, (SELECT country FROM families WHERE id = ?2)),
       state_city = COALESCE(state_city, (SELECT state_city FROM families WHERE id = ?2)),
       language = COALESCE(language, (SELECT language FROM families WHERE id = ?2)),
       notes = CASE WHEN (SELECT notes FROM families WHERE id = ?2) IS NULL THEN notes
                    WHEN notes IS NULL THEN (SELECT notes FROM families WHERE id = ?2)
                    ELSE notes || char(10) || (SELECT notes FROM families WHERE id = ?2) END,
       contact_opt_out = MAX(contact_opt_out, (SELECT contact_opt_out FROM families WHERE id = ?2)),
       contact_opt_out_at = COALESCE(contact_opt_out_at, (SELECT contact_opt_out_at FROM families WHERE id = ?2)),
       updated_at = ?3
     WHERE id = ?1 AND updated_at = ?4`,
    [T, S, at, tExp],
    {
      entity: 'families', entityId: T, action: 'merge',
      before: { target: target, source: source },
      after: { source_family_id: S, moved },
    },
  );
  tx.run(
    `UPDATE families SET deleted_at = ?3, merged_into_id = ?2, updated_at = ?3 WHERE id = ?1 AND updated_at = ?4`,
    [S, T, at, sExp],
    { entity: 'families', entityId: S, action: 'merged_into', after: { merged_into_id: T } },
  );
  tx.run(`UPDATE family_contacts SET family_id = ?2, is_primary = 0, updated_at = ?3 WHERE family_id = ?1`, [S, T, at], m('contacts', { ids: moved.contacts }));
  tx.run(`UPDATE children SET family_id = ?2, updated_at = ?3 WHERE family_id = ?1`, [S, T, at], m('children', { ids: moved.children }));
  // سؤال اتجاوب في الكارتين ← إجابة target هي اللي بتفضل، والتانية بتتقفل.
  tx.run(
    `UPDATE qualification_answers SET deleted_at = ?3, updated_at = ?3
     WHERE family_id = ?1 AND deleted_at IS NULL
       AND question_key IN (SELECT question_key FROM qualification_answers WHERE family_id = ?2 AND deleted_at IS NULL)`,
    [S, T, at],
    m('qualification_dupes'),
  );
  tx.run(`UPDATE qualification_answers SET family_id = ?2, updated_at = ?3 WHERE family_id = ?1`, [S, T, at], m('qualification_answers', { ids: moved.qualification_answers }));
  tx.run(`UPDATE family_objections SET family_id = ?2, updated_at = ?3 WHERE family_id = ?1`, [S, T, at], m('objections', { ids: moved.objections }));
  // أول لمسة = الأقدم بين الكارتين.
  tx.run(
    `UPDATE ads_attribution SET touch = 'subsequent', updated_at = ?3 WHERE family_id IN (?1, ?2) AND deleted_at IS NULL AND touch = 'first'`,
    [S, T, at],
    m('attribution_reset'),
  );
  tx.run(`UPDATE ads_attribution SET family_id = ?2, updated_at = ?3 WHERE family_id = ?1`, [S, T, at], m('attribution', { ids: moved.attribution }));
  tx.run(
    `UPDATE ads_attribution SET touch = 'first', updated_at = ?2
     WHERE id = (SELECT id FROM ads_attribution WHERE family_id = ?1 AND deleted_at IS NULL ORDER BY clicked_at, id LIMIT 1)`,
    [T, at],
    m('attribution_first'),
  );
  // الترشيحات: ترشيح بين الكارتين نفسهم بيتقفل؛ لو الاتنين مترشحين ← ترشيح target بيفضل.
  tx.run(
    `UPDATE referrals SET deleted_at = ?3, updated_at = ?3 WHERE deleted_at IS NULL
       AND ((referrer_family_id = ?1 AND referred_family_id = ?2) OR (referrer_family_id = ?2 AND referred_family_id = ?1)
            OR (referred_family_id = ?1 AND EXISTS (SELECT 1 FROM referrals r2 WHERE r2.referred_family_id = ?2 AND r2.deleted_at IS NULL)))`,
    [S, T, at],
    m('referrals_dupes'),
  );
  tx.run(`UPDATE referrals SET referred_family_id = ?2, updated_at = ?3 WHERE referred_family_id = ?1 AND deleted_at IS NULL`, [S, T, at], m('referrals_referred'));
  tx.run(`UPDATE referrals SET referrer_family_id = ?2, updated_at = ?3 WHERE referrer_family_id = ?1 AND deleted_at IS NULL`, [S, T, at], m('referrals_referrer', { ids: moved.referrals }));
  tx.emit('family.merged', { targetFamilyId: T, sourceFamilyId: S });
  tx.emit('family.updated', { familyId: T, fields: ['merge'] });
  await commit(tx);
  return getCard(ctx, T);
}

// ---------- إخفاء الهوية (طلب مسح بيانات — الإدارة) ----------

/**
 * CLAUDE.md §١١: بيمسح الاسم والأرقام والإيميل ونصوص الرسايل، ويسيب المفاتيح والتواريخ والأرقام المجمعة.
 * الترتيب مقصود (مراجعة PR #4 نقطة ١) — كل خطوة idempotent، وإعادة الطلب بعد أي فشل بتكمل:
 * ١) events/jobs/tasks (redactRelated) **قبل** مسح الأرقام، لأنه بيدوّر على الأرقام نفسها في النصوص.
 *    لو وقع هنا، الأرقام لسه موجودة في family_contacts وإعادة الطلب بتلاقيها.
 * ٢) بيانات الأسرة (والكروت اللي اتدمجت فيها) في batch واحد + حدث family.anonymized للوحدات التانية.
 * ٣) audit_log (متداخل) — بالـ ids بس، مش محتاج الأرقام. لو وقع، إعادة الطلب بتكمله.
 * الحقول اللي بتتمسح ثابتة من PERSONAL_FIELDS — مفيش حقول من الطلب (نقطة ٥).
 * TODO(الواجهة): خانة «السبب» تقول للأدمن ميكتبش فيها اسم أو رقم (السبب بيتسجل في audit).
 */
/** خطوات البنية التحتية للإخفاء — object عشان اختبار «فشل في النص» يقدر يوقّع خطوة (vi.spyOn). */
export const anonymizeSteps = { redactAudit, redactRelated };

export async function anonymizeFamily(ctx: Ctx, id: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  // مفتاح من قائمة ثابتة (نقطة ٤) — مفيش نص حر ممكن يتكتب فيه اسم طفل في audit_log / audit_redactions.
  const reason = oneOf(input.reason, ANONYMIZE_REASON_KEYS, 'reason', true);
  const f = await getFamilyScoped(db, auth, id);
  const at = now.toISOString();
  // كل الكروت اللي اتدمجت فيه بأي عمق (A ← B ← C) — نقطة ٢.
  // مراجعة ChatGPT (أ): كل UPDATE وكل جمع للـ audit على المجموعة دي، مش الكارت النهائي بس —
  // سطر ممكن يكون فضل على كارت وسيط (سباق مع الدمج قبل migration 0012، أو حدث دمج لسه متعالجش).
  const family = FAMILY_AND_MERGED_SQL;
  const familyIds = [id, ...(await ids(db, MERGED_CHAIN_SQL, id))];
  const phones = (
    await db.prepare(`SELECT phone_e164 FROM family_contacts WHERE family_id IN ${family} AND phone_e164 IS NOT NULL`).bind(id).all<{ phone_e164: string }>()
  ).results.map((r) => r.phone_e164);

  const userId = me(auth);
  // ١) قبل مسح الأرقام.
  const related = { events: 0, jobs: 0, tasks: 0 };
  const scrubRelated = async () => {
    for (const fid of familyIds) {
      const r = await anonymizeSteps.redactRelated(db, { familyId: fid, phones, actor: tx.actor, userId, now });
      related.events += r.events;
      related.jobs += r.jobs;
      related.tasks += r.tasks;
    }
  };
  await scrubRelated();

  // إعادة الطلب على كارت مخفي بتنضف تاني (أي بيانات فضلت) بدل ما تتخطى — نقطة ١.
  {
    const first = !f.anonymized_at;
    const exp = first ? expected(input.expected_updated_at) : f.updated_at;
    if (first) tx.expect('families', id, exp);
    // من غير قيم في الـ audit (عشان منكتبش البيانات الشخصية تاني).
    tx.run(
      `UPDATE families SET parent_name = NULL, email = NULL, state_city = NULL, notes = NULL, next_step = ?3,
         priority_suggested_reason = NULL, contact_opt_out = 1, contact_opt_out_at = COALESCE(contact_opt_out_at, ?2),
         anonymized_at = COALESCE(anonymized_at, ?2), updated_at = ?2
       WHERE id IN ${family} AND (id <> ?1 OR updated_at = ?4 OR anonymized_at IS NOT NULL)`,
      [id, at, REDACTED, exp],
      { entity: 'families', entityId: id, action: first ? 'anonymize' : 'anonymize_again', after: { reason, cleared: ['parent_name', 'email', 'state_city', 'notes', 'next_step'], merged_cards: familyIds.length - 1 } },
    );
    tx.run(
      `UPDATE family_contacts SET phone_e164 = NULL, is_primary = 0, deleted_at = COALESCE(deleted_at, ?2), updated_at = ?2 WHERE family_id IN ${family}`,
      [id, at],
      { entity: 'family_contacts', entityId: id, action: 'anonymize', after: { cleared: ['phone_e164'], count: phones.length } },
    );
    tx.run(`UPDATE children SET name = ?3, notes = NULL, updated_at = ?2 WHERE family_id IN ${family}`, [id, at, REDACTED], {
      entity: 'children', entityId: id, action: 'anonymize', after: { cleared: ['name', 'notes'] },
    });
    tx.run(`UPDATE qualification_answers SET answer = ?3, updated_at = ?2 WHERE family_id IN ${family}`, [id, at, REDACTED], {
      entity: 'qualification_answers', entityId: id, action: 'anonymize', after: { cleared: ['answer'] },
    });
    tx.run(`UPDATE family_objections SET note = NULL, updated_at = ?2 WHERE family_id IN ${family}`, [id, at], {
      entity: 'family_objections', entityId: id, action: 'anonymize', after: { cleared: ['note'] },
    });
    // ctwa_clid معرّف ميتا مربوط بالشخص (نقطة ٢) — campaign_id/ad_id بيفضلوا للتقارير.
    tx.run(`UPDATE ads_attribution SET ctwa_clid = NULL, updated_at = ?2 WHERE family_id IN ${family} AND ctwa_clid IS NOT NULL`, [id, at], {
      entity: 'ads_attribution', entityId: id, action: 'anonymize', after: { cleared: ['ctwa_clid'] },
    });
    tx.emit('family.anonymized', { familyId: id });
    await commit(tx);
  }

  // كل الكيانات اللي ممكن يكون ليها audit فيه بيانات الأسرة دي.
  const targets: RedactionTarget[] = familyIds.map((x) => ({ entity: 'families', entityId: x }));
  const child = async (table: string, entity = table) =>
    (await ids(db, `SELECT id FROM ${table} WHERE family_id IN ${family}`, id)).forEach((x) => targets.push({ entity, entityId: x }));
  await child('family_contacts');
  await child('children');
  await child('qualification_answers');
  await child('family_objections');
  await child('ads_attribution');
  (await ids(db, `SELECT id FROM referrals WHERE referrer_family_id IN ${family} OR referred_family_id IN ${family}`, id)).forEach((x) =>
    targets.push({ entity: 'referrals', entityId: x }),
  );
  // ٣) audit_log بالـ ids — الحقول الافتراضية (PERSONAL_FIELDS) بس، مفيش fields من الطلب.
  const audit = await anonymizeSteps.redactAudit(db, { targets, reason, actor: tx.actor, userId, now });
  return { ok: true, family_id: id, audit_rows: audit.rows, ...related };
}
