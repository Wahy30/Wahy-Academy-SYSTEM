// المرحلة ٤: لينكات موقّعة (إلغاء اشتراك الإيميل، دخول بوابة ولي الأمر). التوكن = HMAC-SHA256 على (الغرض، الـ id)
// بمفتاح مشتق من INTEGRATION_ENC_KEY (نفس الـ secret الوحيد على السيرفر — قاعدة v2.3). مبيتخزنش في D1 ولا في jobs ولا الأحداث:
// أي حد عنده الـ id بس ميقدرش يعمل التوكن. التحقق بمقارنة ثابتة الوقت.
import { b64url, fromB64url, timingSafeEqual } from '../shared/crypto';
import { REASON_TEXT } from '../shared/reason-text';
import { integrationKeyAvailable } from '../integrations/credential-crypto';
import type { Env } from './env';
import { ApiError } from '../contracts/api';
import type { RouteGuard } from '../contracts/module';
import { readJsonObject } from '../shared/body';

export type SignedPurpose = 'unsubscribe' | 'portal_login';
const ID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

async function hmacKey(env: Env): Promise<CryptoKey | null> {
  if (!integrationKeyAvailable(env)) return null;
  const root = await crypto.subtle.importKey('raw', fromB64url(env.INTEGRATION_ENC_KEY!), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('wahy-signed-links-v1'), info: new TextEncoder().encode(String(env.APP_ENV)) },
    root, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign'],
  );
}
async function mac(key: CryptoKey, purpose: SignedPurpose, id: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(purpose + ':' + id)));
}
/** `<id>.<mac>` — null لو المفتاح مش موجود. */
export async function signLink(env: Env, purpose: SignedPurpose, id: string): Promise<string | null> {
  if (!ID.test(id)) throw new Error('signed link id');
  const key = await hmacKey(env);
  return key ? id + '.' + b64url(await mac(key, purpose, id)) : null;
}
/** بيرجع الـ id لو التوكن سليم للغرض ده، وإلا null. */
export async function verifyLink(env: Env, purpose: SignedPurpose, token: unknown): Promise<string | null> {
  if (typeof token !== 'string' || token.length > 100) return null;
  const m = /^([0-9A-HJKMNP-TV-Z]{26})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return null;
  const key = await hmacKey(env);
  if (!key) return null;
  let given: Uint8Array;
  try { given = fromB64url(m[2]!); } catch { return null; }
  return timingSafeEqual(given, await mac(key, purpose, m[1]!)) ? m[1]! : null;
}

/**
 * guard الـ routes العامة اللي بتاخد لينك موقّع (`{ t }` في الـ body): بيرفض قبل الـ handler أي توكن مش سليم لأي غرض.
 * الـ handler بيتحقق تاني من الغرض بتاعه بالظبط. الـ CSRF same-origin شغال عليها (مش من الـ guards المعفية).
 */
export const signedLinkGuard: RouteGuard = async (c) => {
  // JSON غلط أو media غلط ← نفس رسالة الـ parser المشترك (validation) قبل أي حكم على التوكن.
  const body = await readJsonObject(c.req.raw);
  const ok = (await verifyLink(c.env, 'unsubscribe', body.t)) ?? (await verifyLink(c.env, 'portal_login', body.t));
  if (!ok) throw new ApiError('unauthorized', REASON_TEXT.link_invalid, 'link_invalid');
};
