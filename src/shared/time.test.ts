// تحويل المواعيد المتكررة حوالين تغيير التوقيت الصيفي (CLAUDE.md §١٣ — اختبارات التوقيت إجبارية). تواريخ ثابتة.
// ٢٠٢٦: أمريكا صيفي من الحد ٨ مارس لحد الحد ١ نوفمبر · مصر صيفي من الجمعة ٢٤ أبريل لحد آخر الخميس ٢٩ أكتوبر.
import { describe, expect, it } from 'vitest';
import { addDays, isIanaZone, isIsoDate, isLocalTime, offsetMinutes, utcToZoned, weekdayOf, zonedToUtc } from './time';

const C = 'Africa/Cairo';
const at = (date: string, time: string, tz = C) => zonedToUtc(date, time, tz).toISOString();

describe('tzdata: تواريخ التغيير ٢٠٢٦', () => {
  it('القاهرة +2 شتاءً و+3 صيفًا · نيويورك −5/−4 · لوس أنجلوس −8/−7', () => {
    expect(offsetMinutes(Date.parse('2026-04-23T12:00:00Z'), C)).toBe(120);
    expect(offsetMinutes(Date.parse('2026-04-24T12:00:00Z'), C)).toBe(180);
    expect(offsetMinutes(Date.parse('2026-10-29T12:00:00Z'), C)).toBe(180);
    expect(offsetMinutes(Date.parse('2026-10-30T12:00:00Z'), C)).toBe(120);
    expect(offsetMinutes(Date.parse('2026-03-07T12:00:00Z'), 'America/New_York')).toBe(-300);
    expect(offsetMinutes(Date.parse('2026-03-09T12:00:00Z'), 'America/New_York')).toBe(-240);
    expect(offsetMinutes(Date.parse('2026-11-02T12:00:00Z'), 'America/Los_Angeles')).toBe(-480);
  });
});

describe('zonedToUtc / utcToZoned', () => {
  it('وقت عادي', () => {
    expect(at('2026-01-05', '20:00')).toBe('2026-01-05T18:00:00.000Z');
    expect(at('2026-07-06', '20:00')).toBe('2026-07-06T17:00:00.000Z');
    expect(utcToZoned(new Date('2026-01-05T18:00:00Z'), 'America/New_York')).toEqual({ tz: 'America/New_York', date: '2026-01-05', weekday: 1, time: '13:00' });
  });

  it('24:00 = نص الليل اللي بعده', () => {
    expect(at('2026-01-05', '24:00')).toBe(at('2026-01-06', '00:00'));
  });

  it('وقت مش موجود (فجوة الصيفي في القاهرة ٢٤ أبريل ٠٠:٠٠ ← ٠١:٠٠) بيتأخر بطول الفجوة', () => {
    expect(at('2026-04-24', '00:30')).toBe('2026-04-23T22:30:00.000Z');
    expect(utcToZoned(new Date(at('2026-04-24', '00:30')), C).time).toBe('01:30');
  });

  it('وقت متكرر (آخر ساعة يوم ٢٩ أكتوبر في القاهرة، و٠١:٣٠ يوم ١ نوفمبر في نيويورك) ← أول مرة', () => {
    expect(at('2026-10-29', '23:30')).toBe('2026-10-29T20:30:00.000Z'); // +3 (قبل الرجوع)
    expect(at('2026-11-01', '01:30', 'America/New_York')).toBe('2026-11-01T05:30:00.000Z'); // EDT −4
  });

  it('أدوات التواريخ والتحقق', () => {
    expect(weekdayOf('2026-11-25')).toBe(3);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isLocalTime('24:00')).toBe(false);
    expect(isLocalTime('24:00', true)).toBe(true);
    expect(isLocalTime('7:00')).toBe(false);
    expect(isIanaZone('America/New_York')).toBe(true);
    expect(isIanaZone('Mars/Base')).toBe(false);
  });
});
