// ULID بسيط (Crockford base32) من غير مكتبات خارجية.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

// تنبيه: المولّد ده مش monotonic — ١٦ حرف عشوائي بعد الطابع الزمني، فترتيب ULID
// مش ترتيب إدخال (اتقاس: اتقلب في ١٦٦ من ٢٠٠ محاولة في نفس المللي ثانية).
// أي قارئ محتاج ترتيب إدخال يستخدم rowid أو changed_at, rowid — مش ORDER BY id.
export function ulid(now: number = Date.now()): string {
  let time = '';
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let rand = '';
  for (const b of bytes) rand += ALPHABET[b % 32];
  return time + rand;
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const isUlid=(v:unknown):v is string=>typeof v==='string'&&v.length===26&&/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(v);
