import { describe, expect, it } from 'vitest';
import { _canadaZoneCodes, normalizePhone, phoneDefaults } from './phone';

// أرقام وهمية بس (555-01xx).
describe('تطبيع الأرقام لـ E.164', () => {
  it('نفس الرقم بأشكال مختلفة ← نفس القيمة', () => {
    const forms = ['+1 (212) 555-0100', '1212-555-0100', '12125550100', '(212) 555-0100', '212.555.0100', '+1 212 555 0100', '0012125550100', ' +1-212-555-0100 '];
    for (const f of forms) expect(normalizePhone(f)).toBe('+12125550100');
  });
  it('أرقام دولية بكود الدولة', () => {
    expect(normalizePhone('+20 100 000 0001')).toBe('+201000000001');
    expect(normalizePhone('00201000000001')).toBe('+201000000001');
  });
  it('صفر الـ trunk بعد كود الدولة بيتشال (مفيش كارتين لنفس الخط)', () => {
    expect(normalizePhone('+20 0 100 000 0001')).toBe('+201000000001');
    expect(normalizePhone('+20 100 000 0001')).toBe('+201000000001');
    expect(normalizePhone('0020 0100 000 0001')).toBe('+201000000001');
    expect(normalizePhone('+44 07700 900001')).toBe('+447700900001');
    expect(normalizePhone('+966 05 0000 0001')).toBe('+966500000001');
  });
  it('من غير كود دولة ومش شكل أمريكي أو موبايل مصري ← مرفوض (مفيش تخمين)', () => {
    for (const f of ['5550100', '', 'abc', '+1 (112) 555-0100', '+1 212 055 0100', '++12125550100', '+1 212 555 010']) {
      expect(() => normalizePhone(f)).toThrow();
    }
  });
});

describe('القيم الافتراضية من كود الرقم', () => {
  it('+1 جوه أمريكا ← US + منطقة زمنية من الـ area code', () => {
    expect(phoneDefaults('+12125550100')).toEqual({ country: 'US', timezone: 'America/New_York', outOfMarket: false });
    expect(phoneDefaults('+13105550100')).toEqual({ country: 'US', timezone: 'America/Los_Angeles', outOfMarket: false });
    expect(phoneDefaults('+13125550100').timezone).toBe('America/Chicago');
    expect(phoneDefaults('+16025550100').timezone).toBe('America/Phoenix');
  });
  it('area code بيعدي حدود منطقتين ← null (الموظف يحدد) بس جوه السوق', () => {
    expect(phoneDefaults('+18505550100')).toEqual({ country: 'US', timezone: null, outOfMarket: false });
  });
  it('برّا السوق: كندا والكاريبي وأي دولة تانية', () => {
    expect(phoneDefaults('+14165550100')).toMatchObject({ country: 'CA', outOfMarket: true });
    expect(phoneDefaults('+18765550100').outOfMarket).toBe(true);
    expect(phoneDefaults('+201000000001')).toEqual({ country: 'EG', timezone: 'Africa/Cairo', outOfMarket: true });
    expect(phoneDefaults('+447700900001').outOfMarket).toBe(true);
  });
});

// المرحلة ٤ (Q46): كندا كسوق — مقفولة افتراضيًا، ولما تتفعل المنطقة الزمنية من الـ area code (والمتشاركة بين منطقتين ← null).
describe('كندا كسوق', () => {
  it('افتراضيًا برّا السوق، ولما تتفعل جوه السوق بمنطقتها', () => {
    expect(phoneDefaults('+14165550100')).toEqual({ country: 'CA', timezone: null, outOfMarket: true });
    expect(phoneDefaults('+14165550100', { canada: true })).toEqual({ country: 'CA', timezone: 'America/Toronto', outOfMarket: false });
    expect(phoneDefaults('+16045550100', { canada: true }).timezone).toBe('America/Vancouver');
    expect(phoneDefaults('+14035550100', { canada: true }).timezone).toBe('America/Edmonton');
    expect(phoneDefaults('+13065550100', { canada: true }).timezone).toBe('America/Regina');
    expect(phoneDefaults('+19025550100', { canada: true }).timezone).toBe('America/Halifax');
    expect(phoneDefaults('+18675550100', { canada: true })).toEqual({ country: 'CA', timezone: null, outOfMarket: false });
    // الإعداد مبيأثرش على أمريكا ولا الكاريبي
    expect(phoneDefaults('+12125550100', { canada: true })).toEqual(phoneDefaults('+12125550100'));
    expect(phoneDefaults('+18765550100', { canada: true }).outOfMarket).toBe(true);
  });
  it('كل كود في جدول المناطق كندي فعلًا', () => expect(_canadaZoneCodes()).toEqual([]));
});
