import { describe, expect, it } from 'vitest';
import { normalizePhone, PhoneError } from './phone';

// Fictional format fixtures only; no calls or real contacts.
describe('Egyptian mobile and localized digits', () => {
  it.each(['01000000001', '00201000000001', '+20 (10) 0000-0001', '٠١٠٠٠٠٠٠٠٠١', '۰۱۰۰۰۰۰۰۰۰۱', '٠٠٢٠ (۱۰) ۰۰۰۰.۰۰۰۱', '+٢٠ ٠١٠ ٠٠٠٠ ٠٠٠١'])('normalizes %s', (input) => {
    expect(normalizePhone(input)).toBe('+201000000001');
  });
  it.each(['0', '1', '2', '5'])('accepts Egyptian mobile prefix 01%s', (prefix) => {
    expect(normalizePhone('01' + prefix + '00000001')).toBe('+201' + prefix + '00000001');
  });
  it.each(['01300000001', '01600000001', '0100000001', '010000000001', '+201300000001', '00201600000001', '+20100000001', '+2010000000001', '+202000000001'])('rejects invalid Egyptian mobile %s', (input) => {
    expect(() => normalizePhone(input)).toThrow(PhoneError);
  });
  it('keeps existing international and NANP normalization without guessing another country', () => {
    expect(normalizePhone('+١ (٢١٢) ٥٥٥-٠١٠٠')).toBe('+12125550100');
    expect(normalizePhone('+۴۴ ۷۷۰۰ ۹۰۰۰۰۱')).toBe('+447700900001');
    expect(normalizePhone('+20 2 0000 0001')).toBe('+20200000001');
    expect(() => normalizePhone('07700900001')).toThrow(PhoneError);
    for (const input of ['+0447700900001', '+4477009000010000', '+44x7700900001', '+1 212 055 0100']) expect(() => normalizePhone(input)).toThrow(PhoneError);
  });
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it('normalizes fullwidth and mixed decimal digits without relaxing other validation', () => {
    for (const input of ['０１００００００００１', '００２０１００００００００１', '+２０ (１０) ００００-０００１', '０١۰０００００００١']) expect(normalizePhone(input)).toBe('+201000000001');
    expect(normalizePhone('+１ (２１２) ５５５-０１００')).toBe('+12125550100');
    expect(normalizePhone('+４４ ７７００ ９００００１')).toBe('+447700900001');
    for (const input of ['０１３０００００００１', '+１ ２１２ ０５５ ０１００', '+４４x７７００９００００１', '①2125550100']) expect(() => normalizePhone(input)).toThrow(PhoneError);
  });
  it('drops invisible direction marks before validation (RLM/LRM/bidi controls)', () => {
    expect(normalizePhone('\u200f+20 100 000 0001\u200e')).toBe('+201000000001');
    expect(normalizePhone('\u202a01000000001\u202c')).toBe('+201000000001');
  });
});
