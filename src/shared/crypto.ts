// أدوات تشفير بـ Web Crypto بس (مجاني، من غير مكتبات). ممنوع log لأي قيمة هنا.

const enc = new TextEncoder();

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}
/** توكن عشوائي (٣٢ بايت) للجلسات والـ api_tokens. */
export const randomToken = () => b64url(randomBytes(32));

export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** HMAC-SHA256 hex بمفتاح base64 (pepper). المفتاح بيتقرأ من secret، مش من الريبو. */
export async function hmacSha256Hex(keyB64: string, msg: string): Promise<string> {
  const raw = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const d = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** مقارنة بوقت ثابت (مش بتقف عند أول فرق). */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

// ---------- كلمات السر: PBKDF2-SHA256 ----------
/**
 * أقصى عدد iterations بيقبله workerd هو 100,000. عدد الـ iterations متخزن جوه الـ hash،
 * فأي تغيير بعدين مبيكسرش الـ hashes القديمة.
 * TODO(قبل أي نشر — مراجعة PR #3): لازم يتقاس على staging إن الدخول جوه حد الـ CPU المجاني (~10ms).
 * لو عدّى، القرار (iterations أقل أو حل تاني) للمالك — مش تغيير صامت هنا.
 */
export const PBKDF2_ITERATIONS = 100_000;

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = randomBytes(16);
  return `pbkdf2_sha256$${iterations}$${b64url(salt)}$${b64url(await pbkdf2(password, salt, iterations))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, it, salt, hash] = stored.split('$');
  const iterations = Number(it);
  if (algo !== 'pbkdf2_sha256' || !salt || !hash || !Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) {
    return false;
  }
  return timingSafeEqual(await pbkdf2(password, fromB64url(salt), iterations), fromB64url(hash));
}

/** hash وهمي ثابت الشكل — بنتحقق منه لو اليوزر مش موجود عشان الوقت ميكشفش وجوده. */
export const DUMMY_PASSWORD_HASH = `pbkdf2_sha256$${PBKDF2_ITERATIONS}$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`;

// ---------- تشفير أسرار الـ TOTP: AES-GCM ----------
/**
 * المفتاح من secret `TOTP_ENC_KEY` (٣٢ بايت base64url) — مش في الكود ولا D1 ولا git.
 * الـ AAD = id المستخدم، فالسر المشفر ميتنقلش لمستخدم تاني.
 */
async function aesKey(keyB64: string | undefined): Promise<CryptoKey> {
  if (!keyB64) throw new Error('TOTP_ENC_KEY is not configured');
  const raw = fromB64url(keyB64);
  if (raw.length !== 32) throw new Error('TOTP_ENC_KEY must be 32 bytes (base64url)');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(plain: Uint8Array, keyB64: string | undefined, aad: string): Promise<string> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, await aesKey(keyB64), plain);
  return `v1.${b64url(iv)}.${b64url(new Uint8Array(ct))}`;
}

export async function decryptSecret(sealed: string, keyB64: string | undefined, aad: string): Promise<Uint8Array> {
  const [v, iv, ct] = sealed.split('.');
  if (v !== 'v1' || !iv || !ct) throw new Error('bad sealed secret');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv), additionalData: enc.encode(aad) }, await aesKey(keyB64), fromB64url(ct));
  return new Uint8Array(pt);
}

/** Unbiased random string from an alphabet (max 256 symbols): rejection sampling, so no symbol is likelier than another (a plain `byte % n` favours the first symbols when n does not divide 256). `source` is injectable for tests only. */
export function randomFromAlphabet(alphabet: string, length: number, source: (n: number) => Uint8Array = randomBytes): string {
  const n = alphabet.length;
  if (n < 2 || n > 256 || !Number.isInteger(length) || length < 0) throw new Error('invalid alphabet or length');
  const limit = 256 - (256 % n); // bytes at or above this are rejected
  let out = '';
  while (out.length < length) {
    for (const b of source(Math.max(16, (length - out.length) * 2))) {
      if (b >= limit) continue;
      out += alphabet[b % n];
      if (out.length === length) break;
    }
  }
  return out;
}
