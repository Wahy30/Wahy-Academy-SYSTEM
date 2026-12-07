// قرار الأب ٧ ديسمبر ٢٠٢٦: أي كود بند لازم يكون له ليبل عربي في الشاشة. كود من غير ليبل = بند بيظهر
// بـ«مشكلة مطابقة» العامة، وده اللي خلّى أحمد يدوّر في مبالغ سليمة. القايمة والليبلات من مصدر واحد.
import { expect, it } from 'vitest';
import { ISSUE_CODES } from '../../shared/reconciliation-codes';
import { ISSUE_LABELS } from '../../modules/billing/ui/LedgerReports';

it('كل كود في ISSUE_CODES له ليبل عربي، ومفيش ليبل لاتيني', () => {
  expect(ISSUE_CODES.filter((c) => !(c in ISSUE_LABELS))).toEqual([]);
  for (const code of ISSUE_CODES) {
    expect(ISSUE_LABELS[code]).toBeTruthy();
    expect(ISSUE_LABELS[code]).not.toMatch(/[A-Za-z]/);
  }
});
