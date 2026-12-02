// م112/P8: تطبيع الهويات لسجل الكبت — نفس الشخص = نفس الـ hash مهما اختلف شكل الكتابة.
import { describe, expect, it } from 'vitest';
import { suppressionIdentities } from '../src/modules/families/opt-out';

const phoneHash = async (raw: string) => (await suppressionIdentities({ phones: [raw] }))[0]?.hash ?? null;
const emailHash = async (raw: string) => (await suppressionIdentities({ email: raw }))[0]?.hash ?? null;

describe('تطبيع هويات سجل الكبت (P8)', () => {
  it('أشكال كتابة الرقم المختلفة = نفس الـ hash', async () => {
    const base = await phoneHash('+201001234567');
    expect(base).not.toBeNull();
    expect(await phoneHash('00201001234567')).toBe(base); // البادئة الدولية 00
    expect(await phoneHash('+20 100 123 4567')).toBe(base); // مسافات
    expect(await phoneHash('+٢٠١٠٠١٢٣٤٥٦٧')).toBe(base); // أرقام عربية مشرقية
    expect(await phoneHash('+20 100 123 4567‎')).toBe(base); // علامة اتجاه LRM
  });

  it('أشكال كتابة الإيميل المختلفة = نفس الـ hash', async () => {
    const base = await emailHash('ab@gmail.com');
    expect(base).not.toBeNull();
    expect(await emailHash('a.b@gmail.com')).toBe(base); // نقط جيميل
    expect(await emailHash('ab+x@gmail.com')).toBe(base); // +tag
    expect(await emailHash('A.B@Gmail.com')).toBe(base); // حروف كبيرة
    expect(await emailHash(' ab@gmail.com ')).toBe(base); // مسافات
    expect(await emailHash('ab+promo@googlemail.com')).toBe(base); // googlemail = gmail
    // خارج جيميل: النقط بتحسب (ممنوع دمج هويات مختلفة) لكن الـ +tag بيتشال
    expect(await emailHash('a.b+tag@example.test')).toBe(await emailHash('a.b@example.test'));
  });

  it('إيميلات مختلفة فعلًا مبتتدمجش', async () => {
    expect(await emailHash('ab@gmail.com')).not.toBe(await emailHash('abc@gmail.com'));
    expect(await emailHash('ab@example.test')).not.toBe(await emailHash('ab@gmail.com'));
  });
});
