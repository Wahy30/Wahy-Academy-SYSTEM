// م112/P8: تطبيع الهويات لسجل الكبت — نفس الشخص = نفس الـ hash مهما اختلف شكل الكتابة.
import { describe, expect, it } from 'vitest';
import { suppressionIdentities } from '../src/modules/families/opt-out';
import { normalizePhone } from '../src/shared/phone';
import { sha256Hex } from '../src/shared/crypto';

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
    expect(await phoneHash('01001234567')).toBe(base); // محلي مصري بلا كود (N2)
    expect(await phoneHash('+20 (0)100 123 4567')).toBe(base); // صفر الـ trunk بالقوس (N2)
    expect(await phoneHash('+200100 123 4567')).toBe(base); // صفر بعد كود الدولة (N2)
    expect(await phoneHash('٠١٠٠١٢٣٤٥٦٧')).toBe(base); // محلي بأرقام مشرقية
  });

  it('اتفاق المسارين: تطبيع الكبت = تطبيع مسار الإنشاء المشترك لكل صيغة (N5)', async () => {
    const forms = ['+201001234567', '01001234567', '00201001234567', '+20 (0)100 123 4567', '+2001001234567', '+1 (212) 555-0100', '2125550100'];
    for (const f of forms) {
      expect(await phoneHash(f)).toBe(await sha256Hex(normalizePhone(f).slice(1)));
    }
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
    expect(await emailHash('ab＠gmail.com')).toBe(base); // @ بعرض كامل (N3)
    expect(await emailHash('ａｂ@gmail.com')).toBe(base); // حروف بعرض كامل (NFKC)
    expect(await emailHash('ab@gmail.com.')).toBe(base); // نقطة نهائية في النطاق (N3)
  });

  it('رقم مرفوض من المُطبّع المشترك = غير قابل للتجزئة (null)', async () => {
    expect(await phoneHash('12345')).toBeNull();
    expect(await phoneHash('مش رقم')).toBeNull();
  });

  it('إيميلات مختلفة فعلًا مبتتدمجش', async () => {
    expect(await emailHash('ab@gmail.com')).not.toBe(await emailHash('abc@gmail.com'));
    expect(await emailHash('ab@example.test')).not.toBe(await emailHash('ab@gmail.com'));
  });
});
