// عيب ميوس 7 ديسمبر 2026: `#/billing/families/<id>` من غير `/statement` كان بيفتح قايمة الفواتير العامة
// (المقطع «families» كان بيتقرا كأنه معرّف سجل). الشكلين لازم يفتحوا كشف الأسرة بنفس المعرّف.
import { expect, it } from 'vitest';
import { parseHash, toHash } from '../hash-route';

const ID = '01M9399V1FEQYT3MJ1AMK7DGQA';

it('رابط الأسرة المختصر بيفتح كشف الحساب زي الرابط الكامل', () => {
  const short = parseHash('#/billing/families/' + ID);
  const full = parseHash('#/billing/families/' + ID + '/statement');
  expect(short).toEqual(full);
  expect(short?.page).toBe('billingStatement');
  expect(short?.familyId).toBe(ID);
  // ومفيش تسريب لمعرّف سجل غلط على قايمة الفواتير.
  expect(short?.args.record).toBe(ID);
  // الرابط الرسمي اللي بيتكتب في الهاش هو الكامل.
  expect(toHash(short!)).toBe('#/billing/families/' + ID + '/statement');
});
