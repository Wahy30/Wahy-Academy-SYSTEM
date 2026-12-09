// Shared teacher validation and transaction preparation.
import { MAX_NAME_UNITS, nameComparisonKey, normalizedText } from '../../shared/text';
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError } from '../../contracts/api';
import type { HandlerTx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { isIanaZone } from '../../shared/time';
import { ACTIVE_USER_WITH_ROLE_SQL, getUserRef } from '../core/queries';
import { GENDER_KEYS, LANGUAGE_KEYS, SUBJECT_KEYS } from './keys';
import { requireExpectedUpdatedAt } from '../../shared/expected-updated-at';
type Input = Record<string, unknown>;
export const fail = (m: string, field?: string): never => {
  throw new ApiError('validation', m, 'field_invalid_format', field);
};
export const has = (o: Input, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export function text(v: unknown, field: string, max: number): string {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  return normalizedText(v,field,max,true,field!=='note');
}

export function oneOf<T extends string>(v: unknown, list: readonly T[], field: string): T {
  if (!(list as readonly unknown[]).includes(v)) fail(`${field}: one of ${list.join(', ')}`);
  return v as T;
}

/** مصفوفة مفاتيح من قائمة ثابتة (من غير تكرار) — بتتخزن JSON بترتيب الكود. */
export function keyList(v: unknown, list: readonly string[], field: string): string {
  if (!Array.isArray(v)) fail(`${field} must be a list`);
  const arr = v as unknown[];
  for (const k of arr) if (!list.includes(k as string)) fail(`${field}: unknown key`);
  return JSON.stringify(list.filter((k) => arr.includes(k)));
}

export function minutes(v: unknown): number {
  if (!Number.isInteger(v) || (v as number) <= 0 || (v as number) > 7 * 24 * 60) fail('max_weekly_minutes must be a whole number 1..10080');
  return v as number;
}

export function bool(v: unknown, field: string): boolean {
  if (typeof v !== 'boolean') fail(`${field} must be true/false`);
  return v as boolean;
}

export function expected(v: unknown): string {
  // QA 7 ديسمبر 2026 (ميوس): الرسالة كانت إنجليزي داخلي، وبعدها field_unknown اللي نصها للواجهة مش لمستدعي API.
  // بقت من مساعد واحد مشترك بيسمّي الخانة ويقول يعمل إيه.
  return requireExpectedUpdatedAt(v);
}

export function zone(v: unknown, field: string): string {
  if (!isIanaZone(v)) fail(`${field} must be an IANA zone (e.g. Africa/Cairo)`);
  return v as string;
}

/** الحساب لازم يكون مدرس نشط. null = فك الربط. */
export async function teacherUser(db: D1Database, v: unknown): Promise<string | null> {
  if (v === null) return null;
  if (typeof v !== 'string' || !v) fail('user_id must be a user id or null');
  const u = await getUserRef(db, v as string);
  if (!u || !u.active || u.role !== 'teacher') fail('user_id must be an active user with role "teacher"');
  return v as string;
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// A name match cannot establish a teacher's identity.
export const TEACHER_NAME_MATCH = 'SELECT 1 FROM teachers WHERE deleted_at IS NULL AND trim(name) COLLATE NOCASE=trim(?1)';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// As with the availability snapshot, assert the exact ordered read at commit. JSON avoids delimiter collisions.
export const TEACHER_NAMES = 'SELECT id,name FROM teachers WHERE deleted_at IS NULL ORDER BY id';
export const TEACHER_NAMES_SNAPSHOT = 'SELECT 1 WHERE (SELECT json_group_array(json_array(id,name)) FROM ('+TEACHER_NAMES+'))=?1';
export async function teacherNameMatch(db: D1Database, names: {id:string;name:string}[], name: string) {
  return names.some(x=>nameComparisonKey(x.name)===nameComparisonKey(name)) || !!await db.prepare(TEACHER_NAME_MATCH).bind(name).first();
}
export async function queueTeacher(ctx: { db: D1Database; tx: HandlerTx; now: Date }, input: Input, manual = false) {
  const { db, tx, now } = ctx;
  const row = {
    user_id: has(input, 'user_id') ? await teacherUser(db, input.user_id) : null,
    name: text(input.name, 'name', MAX_NAME_UNITS),
    gender: oneOf(input.gender, GENDER_KEYS, 'gender'),
    subjects: keyList(input.subjects ?? [], SUBJECT_KEYS, 'subjects'),
    languages: keyList(input.languages ?? [], LANGUAGE_KEYS, 'languages'),
    max_weekly_minutes: minutes(input.max_weekly_minutes),
    active: input.active === undefined ? 1 : bool(input.active, 'active') ? 1 : 0,
  };
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const confirmed = manual && input.confirm_duplicate !== undefined ? bool(input.confirm_duplicate, 'confirm_duplicate') : false;
  if (manual && !confirmed) {
    const {results:names}=await db.prepare(TEACHER_NAMES).all<{id:string;name:string}>();
    if (await teacherNameMatch(db,names,row.name)) throw new ApiError('conflict', REASON_TEXT.possible_duplicate, 'possible_duplicate');
    tx.assert('SELECT 1 WHERE NOT EXISTS ('+TEACHER_NAME_MATCH+')',[row.name]);
    tx.assert(TEACHER_NAMES_SNAPSHOT,[JSON.stringify(names.map(x=>[x.id,x.name]))]);
  }
  const id = ulid();
  const at = now.toISOString();
  if (row.user_id) tx.assert(ACTIVE_USER_WITH_ROLE_SQL, [row.user_id, 'teacher']);
  tx.run(
    `INSERT INTO teachers (id, user_id, name, gender, subjects, languages, max_weekly_minutes, active, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?9)`,
    [id, row.user_id, row.name, row.gender, row.subjects, row.languages, row.max_weekly_minutes, row.active, at, tx.actor],
    { entity: 'teachers', entityId: id, action: 'create', after: {...row,...(confirmed ? {confirm_duplicate:true} : {})} },
  );
  return id;
}
