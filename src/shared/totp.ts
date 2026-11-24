// TOTP (RFC 6238) بـ Web Crypto: HMAC-SHA1، ٦ أرقام، خطوة ٣٠ ثانية — متوافق مع Google Authenticator وأمثاله.

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** نقبل خطوة قبل وخطوة بعد (فرق ساعة الموبايل). */
export const TOTP_WINDOW = 1;

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Uint8Array {
  const clean = s.toUpperCase().replace(/[\s=]/g, '');
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('invalid base32');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export const stepAt = (at: Date) => Math.floor(at.getTime() / 1000 / TOTP_STEP_SECONDS);

export async function totpAt(secret: Uint8Array, step: number, digits = TOTP_DIGITS): Promise<string> {
  const msg = new Uint8Array(8);
  let x = step;
  for (let i = 7; i >= 0; i--) {
    msg[i] = x & 0xff;
    x = Math.floor(x / 256);
  }
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const off = h[h.length - 1]! & 0x0f;
  const bin = ((h[off]! & 0x7f) << 24) | (h[off + 1]! << 16) | (h[off + 2]! << 8) | h[off + 3]!;
  return String(bin % 10 ** digits).padStart(digits, '0');
}

/**
 * بيرجع الخطوة اللي الكود اتطابق عليها، أو null.
 * `afterStep`: آخر خطوة اتقبلت قبل كده — أي خطوة ≤ منها مرفوضة (منع إعادة استخدام نفس الكود).
 */
export async function verifyTotp(secret: Uint8Array, code: string, now: Date, afterStep: number | null = null): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  const cur = stepAt(now);
  let match: number | null = null;
  for (let s = cur - TOTP_WINDOW; s <= cur + TOTP_WINDOW; s++) {
    // بنحسب الكل (من غير break) عشان الوقت ميختلفش.
    if ((await totpAt(secret, s)) === code && (afterStep === null || s > afterStep) && match === null) match = s;
  }
  return match;
}

/** لينك otpauth:// اللي تطبيق الـ authenticator بيقراه. */
export function otpauthUri(secretB32: string, account: string, issuer = 'Wahy Academy'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`;
}
