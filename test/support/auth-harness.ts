// أدوات اختبار مهمة ٢: الدخول الحقيقي (كوكي + resolvePrincipal) — من غير fakeResolver.
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
import { createApp } from '../../src/worker/app';
import { buildRuntime } from '../../src/worker/registry';
import { MODULES } from '../../src/worker/modules';
import { resolvePrincipal } from '../../src/modules/core/auth';
import { encryptSecret, hashPassword, randomBytes } from '../../src/shared/crypto';
import { stepAt, totpAt } from '../../src/shared/totp';
import { ulid } from '../../src/shared/ulid';
import { clearTeacherSuspensions, ORIGIN } from './harness';
import type { Env } from '../../src/worker/env';

export const rt = buildRuntime(MODULES);
const app = createApp(rt, { resolvePrincipal });

/** بيانات وهمية بس. */
export const PW = 'fake-Password-123';

export async function resetAuth() {
  await clearTeacherSuspensions();
  await env.DB.batch(['teacher_rates', 'teacher_availability', 'teachers', 'user_sessions', 'login_attempts', 'api_tokens', 'users'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await env.DB.prepare(`DELETE FROM settings WHERE key LIKE 'labels.%'`).run();
}

/** users.role CHECK allows six stored roles (migration 0005); the accountant lives in role_key (migration 0156). */
export const storedRoleOf = (role: Role): { stored: string; key: Role } => role === 'accountant' ? { stored: 'coordinator', key: 'accountant' } : { stored: role, key: role };

export async function seedUser(role: Role, opts: { username?: string; totp?: boolean; active?: boolean; email?: string | null } = {}) {
  const id = ulid();
  const username = opts.username ?? `test_${role}_${id.slice(-6).toLowerCase()}`;
  const secret = opts.totp ? randomBytes(20) : null;
  const at = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO users (id, name, username, email, password_hash, role, role_key, totp_secret_enc, active, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`,
  )
    .bind(id, `Test ${role}`, username, opts.email === null ? null : (opts.email ?? `${username}@example.test`), await hashPassword(PW), storedRoleOf(role).stored, storedRoleOf(role).key, secret ? await encryptSecret(secret, env.TOTP_ENC_KEY, id) : null, opts.active === false ? 0 : 1, at)
    .run();
  return { id, username, secret };
}

export const codeFor = (secret: Uint8Array, offset = 0) => totpAt(secret, stepAt(new Date()) + offset);
export const wrongCode = async (secret: Uint8Array) => String((Number(await codeFor(secret)) + 500_000) % 1_000_000).padStart(6, '0');

export interface Sent {
  status: number;
  json: any;
  cookie: string | null;
  setCookie: string | null;
}

export async function send(
  method: string,
  path: string,
  o: { body?: unknown; cookie?: string | null; ip?: string; origin?: string | null; bearer?: string; envOverride?: Partial<Env> } = {},
): Promise<Sent> {
  const h = new Headers({ 'content-type': 'application/json', 'CF-Connecting-IP': o.ip ?? '203.0.113.1' });
  if (o.cookie) h.set('Cookie', o.cookie);
  if (o.bearer) h.set('Authorization', `Bearer ${o.bearer}`);
  const origin = o.origin === undefined ? ORIGIN : o.origin;
  if (origin !== null && method !== 'GET') h.set('Origin', origin);
  const ctx = createExecutionContext();
  const res = await app.fetch(
    new Request(ORIGIN + '/api' + path, { method, headers: h, body: o.body === undefined ? undefined : JSON.stringify(o.body) }),
    { ...env, ...o.envOverride },
    ctx,
  );
  await waitOnExecutionContext(ctx);
  const setCookie = res.headers.get('Set-Cookie');
  const m = setCookie?.match(/^(__Host-wahy_session=[^;]*)/);
  return { status: res.status, json: await res.json().catch(() => null), setCookie, cookie: m ? m[1]! : null };
}

/** دخول كامل (بالـ 2FA لو محتاج). بيرجع الكوكي. */
export async function loginFull(u: { username: string; secret: Uint8Array | null }, ip = '203.0.113.1'): Promise<string> {
  const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip });
  if (r.json?.next === 'done') return r.cookie!;
  if (r.json?.next !== 'totp' || !u.secret) throw new Error(`unexpected login step ${JSON.stringify(r.json)}`);
  const v = await send('POST', '/auth/2fa/verify', { body: { code: await codeFor(u.secret) }, cookie: r.cookie, ip });
  if (v.status !== 200) throw new Error(`2fa failed ${v.status}`);
  return v.cookie!;
}
