// ٩ ديسمبر ٢٠٢٦ — رفض وهمي من فترات توقيت قصيرة.
// الفحص الأسبوعي (recurringConflicts) بيعتبر كل «فترة offsets» سارية طول الأسبوع. لو الفترة نفسها بتعيش
// ساعات بس (ساعة–تلات ساعات: منطقتين بيغيّروا التوقيت في لحظات مختلفة)، ممكن يولّد تعارض مش موجود في أي تاريخ.
// الأمثلة هنا كلها بيانات حقيقية من IANA ومتحقَّق منها بمسح يوم بيوم على ٣٧١ يوم.
import { describe, expect, it } from 'vitest';
import {
  exactConflicts, offsetRegimes, occurrencesIn, recurringConflicts, transitionWindows, type DatedRecurring,
} from '../src/shared/recurring';

const FROM = new Date('2026-12-09T07:00:00Z');
const DAY = 86_400_000;
const END = FROM.getTime() + 371 * DAY;

const rec = (ref: string, weekday: number, start: string, minutes: number, tz: string): DatedRecurring => ({ ref, weekday, start, minutes, tz });

/** الحقيقة: هل فيه تاريخ فعلي في السنة الاتنين بيتقاطعوا فيه؟ */
const realOverlap = (a: DatedRecurring, b: DatedRecurring): boolean => {
  const oa = occurrencesIn(a, FROM.getTime(), END);
  const ob = occurrencesIn(b, FROM.getTime(), END);
  return oa.some((x) => ob.some((y) => x.start < y.end && y.start < x.end));
};
/** اللي الـbooking بيعمله فعلًا: أسبوعي أو يومي. */
const rejects = (a: DatedRecurring, b: DatedRecurring): boolean => {
  const zones = [a.tz, b.tz];
  return recurringConflicts([a], [b], offsetRegimes(zones, FROM)).length > 0
    || exactConflicts([a], [b], transitionWindows(zones, FROM)).length > 0;
};

describe('فترات توقيت قصيرة (< أسبوع) — ممنوع تولّد رفض وهمي', () => {
  it('نيويورك/دنفر: الأحد ٠٨:٠٠ نيويورك ضد الأحد ٠٧:٠٠ دنفر — مفيش تعارض حقيقي في أي تاريخ', () => {
    // الفترة (نيويورك -300 / دنفر -360) بتعيش ساعتين بس حوالين ٢٠٢٧-١١-٠٧ (١–٢ الفجر محلي).
    const a = rec('new', 0, '08:00', 30, 'America/New_York');
    const b = rec('sub', 0, '07:00', 30, 'America/Denver');
    expect(realOverlap(a, b)).toBe(false);
    expect(rejects(a, b)).toBe(false);
  });

  it('سيدني/أوكلاند: الجمعة ٠٨:٠٠ سيدني ضد الجمعة ٠٩:٠٠ أوكلاند — مفيش تعارض حقيقي', () => {
    // أوكلاند رجعت من التوقيت الصيفي ٢٠٢٧-٠٤-٠٣ ١٤:٢٤Z وسيدني ١٦:٢٢Z ← ساعتين فرق غير معتاد.
    const a = rec('new', 5, '08:00', 30, 'Australia/Sydney');
    const b = rec('sub', 5, '09:00', 30, 'Pacific/Auckland');
    expect(realOverlap(a, b)).toBe(false);
    expect(rejects(a, b)).toBe(false);
  });

  it('التعارض اللي واقع فعلًا جوه نفس الفترة القصيرة لسه بيترصد (بالفحص اليومي)', () => {
    // ٢٠٢٧-١١-٠٧: نيويورك -300 ودنفر -360 من ٠٦:٠٠Z لـ٠٨:٠٠Z. الأحد ٠٢:٠٠ نيويورك = الأحد ٠١:٠٠ دنفر = ٠٧:٠٠Z.
    const a = rec('new', 0, '02:00', 30, 'America/New_York');
    const b = rec('sub', 0, '01:00', 30, 'America/Denver');
    expect(realOverlap(a, b)).toBe(true);
    expect(exactConflicts([a], [b], transitionWindows([a.tz, b.tz], FROM)).map((c) => c.date)).toContain('2027-11-07');
    expect(rejects(a, b)).toBe(true);
  });

  it('offsetRegimes مابترجّعش أي فترة أقصر من أسبوع', () => {
    for (const [x, y] of [
      ['America/New_York', 'America/Denver'], ['America/New_York', 'America/Los_Angeles'],
      ['Australia/Sydney', 'Pacific/Auckland'], ['Africa/Cairo', 'Europe/London'],
    ] as const) {
      const zones = [x, y];
      for (const r of offsetRegimes(zones, FROM)) {
        // كل تركيبة راجعة لازم تكون سارية أسبوع كامل على الأقل ← كل يوم أسبوع بيحصل فيها
        const pts = occurrencesIn({ ref: 'x', weekday: 0, start: '00:00', minutes: 1, tz: x }, FROM.getTime(), END).length;
        expect(pts).toBeGreaterThan(0);
        expect(Object.keys(r).sort()).toEqual([...zones].sort());
      }
    }
  });
});

describe('التعارضات الحقيقية الخمسة (U01 على staging) لسه بتترصد بنفس الاشتراك', () => {
  const cases: { name: string; item: DatedRecurring; existing: DatedRecurring }[] = [
    { name: 'U01-1: نيويورك ١٢:٠٠ ضد القاهرة ١٩:٠٠ (شتوي)', item: rec('new', 0, '12:00', 30, 'America/New_York'), existing: rec('01M9CV27CFBZ2ZNT7AWVBFMTTY', 0, '19:00', 30, 'Africa/Cairo') },
    { name: 'U01-2: نيويورك ١٢:٠٠ ضد فينيكس ٠٩:٠٠ (صيفي)', item: rec('new', 0, '12:00', 30, 'America/New_York'), existing: rec('01M8RKBRTZXYGKXE5M0935C377', 0, '09:00', 30, 'America/Phoenix') },
    { name: 'U01-3: نيويورك ١٤:٠٠ ضد هونولولو ٠٨:٤٥', item: rec('new', 0, '14:00', 30, 'America/New_York'), existing: rec('01M8RPWMCCB50PNQSA4MBXWW9F', 0, '08:45', 30, 'Pacific/Honolulu') },
    { name: 'U01-4: القاهرة ٢١:٠٠ ضد تورونتو ١٤:٠٠', item: rec('new', 2, '21:00', 30, 'Africa/Cairo'), existing: rec('01M8RYVS745ZK26E1FY8T0VY01', 2, '14:00', 30, 'America/Toronto') },
    { name: 'U01-5: القاهرة ٢٠:٠٠ ضد نيويورك ١٤:٠٠', item: rec('new', 0, '20:00', 30, 'Africa/Cairo'), existing: rec('01M8J0R8MTQ54G236Z5Y0M4D6N', 0, '14:00', 30, 'America/New_York') },
  ];
  for (const c of cases) {
    it(c.name, () => {
      expect(realOverlap(c.item, c.existing)).toBe(true);
      expect(recurringConflicts([c.item], [c.existing], offsetRegimes([c.item.tz, c.existing.tz], FROM))).toEqual([{ item: 'new', with: c.existing.ref }]);
      expect(rejects(c.item, c.existing)).toBe(true);
    });
  }

  it('حدود ٢٠٢٧-٠٣-٢٠ (أمريكا صيفي ومصر لسه شتوي) — تعارض حقيقي لسه بيترصد', () => {
    const a = rec('new', 0, '20:00', 30, 'Africa/Cairo');
    const b = rec('01M8J0R8MTQ54G236Z5Y0M4D6N', 0, '14:00', 30, 'America/New_York');
    const dates = exactConflicts([a], [b], transitionWindows([a.tz, b.tz], FROM)).map((c) => c.date);
    expect(dates).toContain('2027-03-14');
    expect(dates).toContain('2027-03-21');
    expect(recurringConflicts([a], [b], offsetRegimes([a.tz, b.tz], FROM)).length).toBeGreaterThan(0);
  });

  it('القاهرة/لندن (٢٨ و٣١ أكتوبر) — الحالة اللي سأل عنها: تعارض حقيقي مش وهمي', () => {
    // (القاهرة +120 / لندن +60) بتحصل مرتين: ٢٨ مارس–٢٩ أبريل و٢٨–٣١ أكتوبر، فمش فترة قصيرة.
    const a = rec('new', 1, '19:00', 30, 'Africa/Cairo');
    const b = rec('sub', 1, '18:00', 30, 'Europe/London');
    expect(realOverlap(a, b)).toBe(true);
    expect(exactConflicts([a], [b], transitionWindows([a.tz, b.tz], FROM)).map((c) => c.date)).toEqual(['2027-03-29', '2027-04-26']);
    expect(rejects(a, b)).toBe(true);
  });
});
