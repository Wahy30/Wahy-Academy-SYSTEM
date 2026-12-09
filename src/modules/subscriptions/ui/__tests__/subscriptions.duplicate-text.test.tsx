// ٩ ديسمبر ٢٠٢٦ (QA): تحذير التكرار كان لسه بيطلّع الـULID الخام لما الاشتراك القديم مالوش رقم
// (مستورد/قديم). النص ده بيتقال للأسرة، فالمعرّف الداخلي ممنوع فيه.
import { expect, it } from 'vitest';
import { duplicateText } from '../SubscriptionForm';
import { sub, subLabels } from './fixtures';
import { bookingDraftFixture as draft } from './fixtures.booking';

it('اشتراك برقم: التحذير بيقول الرقم المقروء ومابيقولش الـULID', () => {
  const text = duplicateText(sub, draft, subLabels);
  expect(text).toContain('SUB/2026/00001');
  expect(text).not.toContain(sub.id);
});

it('اشتراك بلا رقم: بيقول «من غير رقم» ومابيطبعش المعرّف الداخلي', () => {
  const text = duplicateText({ ...sub, reference: null }, draft, subLabels);
  expect(text).toContain('اشتراك قديم من غير رقم');
  expect(text).not.toContain(sub.id);
  expect(text).not.toContain('SUB/2026');
});
