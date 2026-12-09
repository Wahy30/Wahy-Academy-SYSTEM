// ٩ ديسمبر ٢٠٢٦: تأكيدات الواجهة لأهلية الأسرة — مكانها تست ويب، مش تست السيرفر.
// (تست السيرفر `test/booking-family-opt-out.test.ts` بيقيس الكود والنص المشترك؛ اللي هنا بيقيس
// إن كل سبب من أسباب عدم الأهلية ليه مفتاحه ونصه في الكتالوج، وإن الفلاج الصح بيرجّع السبب الصح.)
import { expect, it } from 'vitest';
import { formMessage } from '../../../../web/form';
import { familyEligibilityIssue } from '../validation';

it('أسباب عدم الأهلية: كل سبب ليه كوده، ووقف التواصل ليه كود لوحده', () => {
  const base = { deleted_at: null, merged_into_id: null, anonymized_at: null, stage_key: 'active', contact_opt_out: 0, children: [{ id: 'c1' }] } as never;
  expect(familyEligibilityIssue(base)).toBeNull();
  expect(familyEligibilityIssue({ ...(base as object), contact_opt_out: 1 } as never)).toBe('family_contact_stopped');
  expect(familyEligibilityIssue({ ...(base as object), deleted_at: 'x' } as never)).toBe('family_not_eligible');
  expect(familyEligibilityIssue({ ...(base as object), merged_into_id: 'f2' } as never)).toBe('family_not_eligible');
  expect(familyEligibilityIssue({ ...(base as object), anonymized_at: 'x' } as never)).toBe('family_not_eligible');
  expect(familyEligibilityIssue({ ...(base as object), stage_key: 'disqualified' } as never)).toBe('family_not_eligible');
});

it('لكل سبب نصه في الكتالوج، والنصوص مختلفة عن بعض', () => {
  const texts = (['family_not_eligible', 'family_contact_stopped'] as const)
    .map(key => formMessage(key, { label: 'الأسرة', value: '' }));
  expect(new Set(texts).size).toBe(2);
  expect(texts[1]).toBe('التواصل مع الأسرة دي متوقف. راجع حالة الأسرة قبل ما تحجز.');
});

// قرار (أ) ٩ ديسمبر ٢٠٢٦: «أسرة من غير أطفال» مش حالة عدم أهلية. الشاشة بتقول الرسالة اللي فيها
// زرار «افتح بطاقة الأسرة» (من #219) وبس — مش رسالتين لنفس الحالة.
it('أسرة من غير أطفال مش «غير مؤهلة» — الرسالة بتاعة الشاشة هي الوحيدة', () => {
  const base = { deleted_at: null, merged_into_id: null, anonymized_at: null, stage_key: 'active', contact_opt_out: 0, children: [] } as never;
  expect(familyEligibilityIssue(base)).toBeNull();
});
