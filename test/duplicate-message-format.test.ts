import { describe,expect,it } from 'vitest';
import { matchedSentence } from '../src/modules/billing/duplicates';

// عيب 7 ديسمبر 2026 (قياس Gemini على البيلد الحقيقي): الرسالة كانت بتطلع «بمبلغ 15000» و«بتاريخ 2026-12-07»
// و«رقم 01M9802JMM3Y1RS7V5WSF2GW4Y». التلاتة دول ممنوعين يرجعوا تاني.
const ULID=/\b[0-9A-HJKMNP-TV-Z]{26}\b/;
const ISO=/\d{4}-\d{2}-\d{2}/;

describe('نص ٤٠٩ للسجل المتطابق',()=>{
  it('الطلب: مبلغ بعملته، تاريخ مقروء، ومفيش معرّف داخلي',()=>{
    const text=matchedSentence('request',{amount:15000,currency:'EGP',created_at:'2026-12-07T09:30:00.000Z',status:'pending'});
    expect(text).toContain('150.00 EGP');
    expect(text).toContain('ديسمبر 2026');
    expect(text).not.toMatch(ULID);
    expect(text).not.toMatch(ISO);
    expect(text).toContain('معلّق');
  });
  it('الدفعة: رقم السجل المخزّن بس، ومفيش رقم لو مش موجود',()=>{
    const withRef=matchedSentence('payment',{amount:15000,currency:'USD',created_at:'2026-12-07T09:30:00.000Z',reference:'PAY-1042'});
    expect(withRef).toContain('PAY-1042');
    expect(withRef).toContain('150.00 USD');
    const noRef=matchedSentence('payment',{amount:250,currency:'EGP',created_at:'2026-12-07T09:30:00.000Z',reference:null});
    expect(noRef).not.toMatch(/رقم/);
    expect(noRef).toContain('2.50 EGP');
  });
  it('يوم القاهرة هو اللي بيتكتب، مش يوم UTC',()=>{
    // 22:30 UTC يوم 7 = 00:30 يوم 8 في القاهرة
    expect(matchedSentence('payment',{amount:100,currency:'EGP',created_at:'2026-12-07T22:30:00.000Z',reference:null})).toContain('8 ديسمبر 2026');
  });
});
