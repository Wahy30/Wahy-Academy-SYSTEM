import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, stepAt, totpAt, verifyTotp } from './totp';
import { decryptSecret, encryptSecret, hashPassword, randomBytes, verifyPassword, b64url } from './crypto';

// متجهات RFC 6238 (SHA-1، ٨ أرقام، السر "12345678901234567890").
const RFC_SECRET = new TextEncoder().encode('12345678901234567890');

describe('TOTP', () => {
  it('بيطابق متجهات RFC 6238', async () => {
    expect(await totpAt(RFC_SECRET, stepAt(new Date(59_000)), 8)).toBe('94287082');
    expect(await totpAt(RFC_SECRET, stepAt(new Date(1111111109_000)), 8)).toBe('07081804');
    expect(await totpAt(RFC_SECRET, stepAt(new Date(2000000000_000)), 8)).toBe('69279037');
  });
  it('base32 رايح جاي', () => {
    const b = randomBytes(20);
    expect(base32Decode(base32Encode(b))).toEqual(b);
  });
  it('خطوة قبل/بعد مقبولة، أبعد لأ، والخطوة المستخدمة مرفوضة', async () => {
    const now = new Date(1_800_000_000_000);
    const s = stepAt(now);
    expect(await verifyTotp(RFC_SECRET, await totpAt(RFC_SECRET, s - 1), now)).toBe(s - 1);
    expect(await verifyTotp(RFC_SECRET, await totpAt(RFC_SECRET, s + 1), now)).toBe(s + 1);
    expect(await verifyTotp(RFC_SECRET, await totpAt(RFC_SECRET, s + 3), now)).toBeNull();
    expect(await verifyTotp(RFC_SECRET, await totpAt(RFC_SECRET, s), now, s)).toBeNull();
    expect(await verifyTotp(RFC_SECRET, 'abc123', now)).toBeNull();
  });
});

describe('crypto', () => {
  it('PBKDF2: الصح بيعدي والغلط لأ، والـ hash فيه salt عشوائي', async () => {
    const h = await hashPassword('fake-pass-123');
    expect(h).toMatch(/^pbkdf2_sha256\$100000\$/);
    expect(await verifyPassword('fake-pass-123', h)).toBe(true);
    expect(await verifyPassword('fake-pass-124', h)).toBe(false);
    expect(await hashPassword('fake-pass-123')).not.toBe(h);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
  it('AES-GCM: مربوط بالمستخدم (AAD) ومحتاج نفس المفتاح', async () => {
    const key = b64url(randomBytes(32));
    const sealed = await encryptSecret(new Uint8Array([1, 2, 3]), key, 'user-a');
    expect(await decryptSecret(sealed, key, 'user-a')).toEqual(new Uint8Array([1, 2, 3]));
    await expect(decryptSecret(sealed, key, 'user-b')).rejects.toThrow();
    await expect(decryptSecret(sealed, b64url(randomBytes(32)), 'user-a')).rejects.toThrow();
    await expect(encryptSecret(new Uint8Array([1]), undefined, 'u')).rejects.toThrow(/TOTP_ENC_KEY/);
  });
});
