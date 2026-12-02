// شاشة المستخدمين (المالك بس — users.manage) + حسابي (account.self). جزء من service وحدة core.
import { MAX_NAME_UNITS, normalizedText } from '../../shared/text';
import { assertNoAssignments } from '../../worker/teacher-assignments';
import { ApiError } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import { ROLES, type Role } from '../../contracts/types';
import { decryptSecret, hashPassword, randomBytes, sha256Hex, verifyPassword } from '../../shared/crypto';
import { verifyTotp } from '../../shared/totp';
import type { Env } from '../../worker/env';
import { ulid } from '../../shared/ulid';
import { parseLimit } from '../../shared/limit';
import { assertNotLocked, ipKey, MFA_REQUIRED_ROLES, recordFailure, revokeAllSessions, usernameKey, type UserRow } from './auth';

export const PASSWORD_MIN = 10;
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,40}$/;

/** الشكل اللي بيطلع من الـ API — مفيش hash ولا أسرار. */
export interface UserView {
  id: string;
  name: string;
  username: string;
  role: Role;
  active: boolean;
  totp_enabled: boolean;
  mfa_required: boolean;
  last_login_at: string | null;
  updated_at: string;
}

const VIEW_COLS = `id, name, username, role, active, totp_secret_enc IS NOT NULL AS totp_enabled, last_login_at, updated_at`;
type ViewRow = Omit<UserView, 'active' | 'totp_enabled' | 'mfa_required'> & { active: number; totp_enabled: number };
const toView = (r: ViewRow): UserView => ({
  ...r,
  active: r.active === 1,
  totp_enabled: r.totp_enabled === 1,
  mfa_required: MFA_REQUIRED_ROLES.includes(r.role),
});

function checkPassword(p: unknown): string {
  if (typeof p !== 'string' || p.length < PASSWORD_MIN || p.length > 200) {
    throw new ApiError('validation', `password must be ${PASSWORD_MIN}-200 characters`);
  }
  return p;
}
function checkRole(r: unknown): Role {
  if (!(ROLES as readonly unknown[]).includes(r)) throw new ApiError('validation', 'unknown role');
  return r as Role;
}
function checkName(n: unknown): string {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  try{return normalizedText(n,'name',MAX_NAME_UNITS,true);}catch(e){if(!(e instanceof ApiError))throw e;throw new ApiError('validation','name required (max '+MAX_NAME_UNITS+')');}
}

export async function getUserView(db: D1Database, id: string): Promise<UserView | null> {
  const r = await db.prepare(`SELECT ${VIEW_COLS} FROM users WHERE id = ?1 AND deleted_at IS NULL`).bind(id).first<ViewRow>();
  return r ? toView(r) : null;
}

export async function listUsers(db: D1Database, rawLimit?: string): Promise<UserView[]> {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const limit = parseLimit(rawLimit, 100, 200);
  const { results } = await db.prepare(`SELECT ${VIEW_COLS} FROM users WHERE deleted_at IS NULL ORDER BY active DESC, name LIMIT ?1`).bind(limit).all<ViewRow>();
  return results.map(toView);
}

export async function createUser(db: D1Database, tx: Tx, input: Record<string, unknown>, now: Date): Promise<UserView> {
  const name = checkName(input.name);
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  if (!USERNAME_RE.test(username)) throw new ApiError('validation', 'username: 3-40 of a-z 0-9 . _ -');
  const role = checkRole(input.role);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if (input.active !== undefined && typeof input.active !== 'boolean') throw new ApiError('validation', 'active must be true or false');
  const password = checkPassword(input.password);
  const exists = await db.prepare('SELECT 1 AS x FROM users WHERE username = ?1').bind(username).first();
  if (exists) throw new ApiError('conflict', 'username already taken');
  // وسباق الإنشاء المتزامن بيترجم لـ 409 مش 500 (نتيجة QA على 02k).
  const id = ulid();
  const at = now.toISOString();
  tx.run(
    `INSERT INTO users (id, name, username, password_hash, role, active, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, ?6)`,
    [id, name, username, await hashPassword(password), role, at, tx.actor],
    { entity: 'users', entityId: id, action: 'create', after: { name, username, role, active: true } },
  );
  try {
    await tx.commit();
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw new ApiError('conflict', 'username already taken');
    throw e;
  }
  return (await getUserView(db, id))!;
}

async function activeOwners(db: D1Database): Promise<number> {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND active = 1 AND deleted_at IS NULL`).first<{ n: number }>())!.n;
}

/** تعديل الاسم/الدور/التفعيل. تغيير الدور أو التعطيل بيقفل كل جلسات المستخدم. */
export async function updateUser(db: D1Database, tx: Tx, actorUserId: string, id: string, input: Record<string, unknown>, now: Date): Promise<UserView> {
  const before = await getUserView(db, id);
  if (!before) throw new ApiError('not_found', 'user not found');
  if (typeof input.expected_updated_at === 'string' && input.expected_updated_at !== before.updated_at) {
    throw new ApiError('conflict', 'user changed since you loaded it; reload');
  }
  const name = input.name === undefined ? before.name : checkName(input.name);
  const role = input.role === undefined ? before.role : checkRole(input.role);
  if (input.active !== undefined && typeof input.active !== 'boolean') throw new ApiError('validation', 'active must be true or false');
  const active = input.active === undefined ? before.active : input.active;
  if (id === actorUserId && (role !== before.role || !active)) throw new ApiError('validation', 'you cannot change your own role or deactivate yourself');
  const losesOwner = before.role === 'owner' && before.active && (role !== 'owner' || !active);
  if (losesOwner && (await activeOwners(db)) <= 1) throw new ApiError('conflict', 'at least one active owner is required');

  // M-06 (مراجعة PR #8): حساب مدرس مربوط بملف نشط عليه حجوزات جاية ← تعطيله أو تغيير دوره ممنوع (409 بالعدد) لحد ما
  // الحجوزات تتنقل. الطوارئ: تعليق الملف من /teachers/:id/suspend الأول (فوري)، وبعدها تعطيل الحساب هنا بيعدي.
  if (before.role === 'teacher' && before.active && (role !== 'teacher' || !active)) {
    const linked = await db.prepare('SELECT id FROM teachers WHERE user_id = ?1 AND active = 1 AND deleted_at IS NULL').bind(id).first<{ id: string }>();
    if (linked) {
      await assertNoAssignments(db, tx, linked.id, now, 'reassign them first, or suspend the teacher profile (POST /teachers/:id/suspend) for an emergency');
    }
    tx.assert('SELECT 1 WHERE COALESCE((SELECT group_concat(id) FROM teachers WHERE user_id = ?1 AND active = 1 AND deleted_at IS NULL), \'\') = ?2', [id, linked?.id ?? '']);
  }
  // S1 fix proposal: both guards run first in the same batch as the UPDATE, so a stale read cannot commit.
  tx.expect('users', id, before.updated_at);
  if (losesOwner) tx.assert("SELECT 1 WHERE (SELECT COUNT(*) FROM users WHERE role = 'owner' AND active = 1 AND deleted_at IS NULL AND id <> ?1) >= 1", [id]);
  const at = now.toISOString();
  tx.run(
    `UPDATE users SET name = ?2, role = ?3, active = ?4, updated_at = ?5 WHERE id = ?1 AND updated_at = ?6`,
    [id, name, role, active ? 1 : 0, at, before.updated_at],
    { entity: 'users', entityId: id, action: 'update', before: { name: before.name, role: before.role, active: before.active }, after: { name, role, active } },
  );
  if (role !== before.role || active !== before.active) revokeAllSessions(tx, id, now);
  await tx.commit();
  const after = (await getUserView(db, id))!;
  if (after.updated_at !== at) throw new ApiError('conflict', 'user changed concurrently; reload');
  return after;
}

/* استعادة كلمة السر بكود مرة واحدة (تشديد كلود/أحمد ٢ ديسمبر — البند ١):
   - الإدارة مبتحطش كلمة سر لحد أبدًا — بتصدر كود يتسلّم للشخص نفسه (مفيش إيميل للمستخدمين)، وهو اللي بيختار كلمة سره.
   - الكود بيظهر مرة واحدة لحظة الإصدار وبيتخزن hash بس. صلاحيته ٣٠ دقيقة (افتراضي أأمن، قابل للمراجعة)، وكود واحد نشط لكل مستخدم.
   - كل إصدار بيرفع تنبيه لطابور الإدارة. الاسترداد من نفس IP/جلسة المصدر بيتعلّم وبيترفع تنبيه تاني.
   - مستخدم الـ 2FA: الكود لوحده مش كفاية — لازم كود الـ TOTP كمان. كلمة السر القديمة بتموت فورًا مع قفل كل الجلسات. */
const RESET_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // من غير محارف متشابهة (0/O و 1/I/L)
export const RESET_CODE_TTL_MIN = 30;
const resetCodeHash = (code: string) => sha256Hex(`password-reset:${code.trim().toUpperCase()}`);

function generateResetCode(): string {
  const bytes = randomBytes(10);
  let out = '';
  for (const b of bytes) out += RESET_CODE_ALPHABET[b % RESET_CODE_ALPHABET.length];
  return out;
}

export interface IssuedResetCode { code: string; expires_at: string }

/** إصدار كود استعادة لمستخدم (users.manage). الكود بيرجع في الرد مرة واحدة بس ومبيتحفظش أبدًا بصيغة مقروءة. */
export async function issueResetCode(db: D1Database, tx: Tx, issuerId: string, issuerSessionId: string | null, req: Request, id: string, now: Date): Promise<IssuedResetCode> {
  if (!(await getUserView(db, id))) throw new ApiError('not_found', 'user not found');
  const at = now.toISOString(), codeId = ulid(), code = generateResetCode(), expiresAt = new Date(now.getTime() + RESET_CODE_TTL_MIN * 60_000).toISOString();
  tx.run(`UPDATE password_reset_codes SET revoked_at = ?2 WHERE user_id = ?1 AND used_at IS NULL AND revoked_at IS NULL`, [id, at], {
    entity: 'password_reset_codes', entityId: id, action: 'revoke_previous',
  });
  tx.run(
    `INSERT INTO password_reset_codes (id, user_id, code_hash, issued_by, issuer_session_id, issuer_ip_hash, created_at, expires_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    [codeId, id, await resetCodeHash(code), issuerId, issuerSessionId, await sha256Hex(`reset-ip:${req.headers.get('CF-Connecting-IP') ?? 'unknown'}`), at, expiresAt],
    { entity: 'password_reset_codes', entityId: codeId, action: 'issue', after: { user_id: id, issued_by: issuerId, expires_at: expiresAt } },
  );
  // تنبيه لطابور الإدارة مع كل كود بيتصدر: الحدث بيتكتب في نفس الـ batch، فمفيش إصدار بيعدي من غير تنبيه.
  // جدول tasks ملك وحدة tasks — التنبيه نفسه بيتعمل في handler الحدث (dedupe على معرف الكود).
  tx.emit('auth.resetCodeIssued', { codeId, userId: id, issuedBy: issuerId });
  await tx.commit();
  return { code, expires_at: expiresAt };
}

/** استرداد الكود: الشخص نفسه بيختار كلمة سر جديدة. عام (public_guarded) بنفس rate limit الدخول. */
export async function redeemResetCode(db: D1Database, tx: Tx, env: Env, req: Request, input: Record<string, unknown>, now: Date) {
  const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
  const keys = [await usernameKey(username || 'unknown'), await ipKey(req)];
  await assertNotLocked(db, keys, now);
  const fail = async (reason: string): Promise<never> => { recordFailure(tx, keys, now, reason); await tx.commit(); throw new ApiError('validation', 'الكود غير صالح أو منتهي.'); };
  const user = username ? await db.prepare(`SELECT * FROM users WHERE username = ?1 AND deleted_at IS NULL AND active = 1`).bind(username).first<UserRow>() : null;
  if (!user) return fail('bad_reset_code');
  const row = await db
    .prepare(`SELECT * FROM password_reset_codes WHERE user_id = ?1 AND used_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`)
    .bind(user.id)
    .first<{ id: string; code_hash: string; issued_by: string; issuer_session_id: string | null; issuer_ip_hash: string | null; expires_at: string }>();
  if (!row || row.expires_at <= now.toISOString()) return fail('bad_reset_code');
  if (typeof input.code !== 'string' || (await resetCodeHash(input.code)) !== row.code_hash) return fail('bad_reset_code');
  // مستخدم الـ 2FA: الكود لوحده مش كفاية أبدًا
  if (user.totp_secret_enc) {
    const secret = await decryptSecret(user.totp_secret_enc, env.TOTP_ENC_KEY, user.id);
    const step = await verifyTotp(secret, typeof input.totp === 'string' ? input.totp : '', now, user.totp_last_step);
    if (step === null) return fail('bad_reset_totp');
    tx.run(`UPDATE users SET totp_last_step = ?2 WHERE id = ?1`, [user.id, step], { entity: 'users', entityId: user.id, action: 'totp_step' });
  }
  // علّم الاسترداد من نفس IP المصدر (أو نفس جلسته لو وصلت) — تنبيه منفصل
  const requesterIpHash = await sha256Hex(`reset-ip:${req.headers.get('CF-Connecting-IP') ?? 'unknown'}`);
  const flagged = requesterIpHash === row.issuer_ip_hash;
  const password = checkPassword(input.password);
  // ممنوع كودين يتستهلكوا في نفس اللحظة: اتأكد إن الكود لسه غير مستخدم جوه نفس الـ batch
  tx.assert('SELECT 1 FROM password_reset_codes WHERE id = ?1 AND used_at IS NULL AND revoked_at IS NULL', [row.id]);
  // ولا تغيير كلمة سر متزامن يكتب فوق الاسترداد ولا العكس (نفس ضمان changeOwnPassword): الـ hash اللي قريناه لسه هو الحالي.
  tx.assert('SELECT 1 FROM users WHERE id = ?1 AND password_hash = ?2 AND deleted_at IS NULL', [user.id, user.password_hash]);
  const at = now.toISOString();
  tx.run(`UPDATE password_reset_codes SET used_at = ?2, flagged_redeem = ?3 WHERE id = ?1`, [row.id, at, flagged ? 1 : 0], {
    entity: 'password_reset_codes', entityId: row.id, action: 'redeem', after: { flagged },
  });
  tx.run(`UPDATE users SET password_hash = ?2, updated_at = ?3 WHERE id = ?1`, [user.id, await hashPassword(password), at], {
    entity: 'users', entityId: user.id, action: 'password_reset_redeem',
  });
  revokeAllSessions(tx, user.id, now); // كلمة السر القديمة بتموت فورًا مع كل الجلسات
  if (flagged) tx.emit('auth.resetCodeFlagged', { codeId: row.id, userId: user.id, issuedBy: row.issued_by });
  await tx.commit();
}

/** موبايل ضاع: يمسح الـ 2FA. المالك/الإدارة هيتطلب منهم تفعيل جديد أول دخول. */
export async function resetTwoFactor(db: D1Database, tx: Tx, id: string, now: Date) {
  if (!(await getUserView(db, id))) throw new ApiError('not_found', 'user not found');
  tx.run(
    `UPDATE users SET totp_secret_enc = NULL, totp_pending_enc = NULL, totp_last_step = NULL, updated_at = ?2 WHERE id = ?1`,
    [id, now.toISOString()],
    { entity: 'users', entityId: id, action: 'totp_reset', after: { totp_enabled: false } },
  );
  revokeAllSessions(tx, id, now);
  await tx.commit();
}

/**
 * «حسابي»: تغيير كلمة السر بالقديمة. باقي الجلسات بتتقفل.
 * عليها نفس rate limit الدخول (مراجعة PR #3 نقطة ١): جلسة مسروقة متقدرش تخمّن كلمة السر بلا حد.
 */
export async function changeOwnPassword(db: D1Database, tx: Tx, req: Request, userId: string, sessionId: string | null, input: Record<string, unknown>, now: Date) {
  const row = await db.prepare('SELECT * FROM users WHERE id = ?1 AND deleted_at IS NULL').bind(userId).first<UserRow>();
  if (!row) throw new ApiError('unauthorized', 'login required');
  const keys = [await usernameKey(row.username), await ipKey(req)];
  await assertNotLocked(db, keys, now);
  if (typeof input.current !== 'string' || !(await verifyPassword(input.current, row.password_hash))) {
    recordFailure(tx, keys, now, 'bad_current_password');
    await tx.commit();
    throw new ApiError('validation', 'current password is wrong');
  }
  const next = checkPassword(input.next);
  // t22 audit: commit only if the hash we verified is still current, so an in-flight change can't overwrite a concurrent owner reset.
  tx.assert('SELECT 1 FROM users WHERE id = ?1 AND password_hash = ?2 AND deleted_at IS NULL', [userId, row.password_hash]);
  tx.run(`UPDATE users SET password_hash = ?2, updated_at = ?3 WHERE id = ?1`, [userId, await hashPassword(next), now.toISOString()], {
    entity: 'users',
    entityId: userId,
    action: 'password_change',
  });
  revokeAllSessions(tx, userId, now, sessionId);
  await tx.commit();
}
