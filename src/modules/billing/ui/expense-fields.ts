// حقول فورم المصروف وإدخال الصرف الإعلاني — الوصف هنا، والشاشة بتربط بس.
import type { FieldProblem, FieldSpec } from '../../../web/form';
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { isIsoDate } from '../../../shared/time';
import { parseMinor } from './money';
import { adReasons, descriptions, parseSpendMinor, payees } from './expense-client';

export type ExpenseFormDraft = { category: string; payee: string; description: string; currency: string; amount: string; date: string; receipt: boolean };
export type AdFormDraft = { account: string; day: string; amount: string; kind: 'base' | 'adjustment'; reason: string };

/** تاريخ المصروف: يوم موجود في التقويم ومش بعد النهارده. */
const dayRule = (today: string) => (value: string): FieldProblem | null => !isIsoDate(value) ? 'dateInvalid' : value > today ? 'dateInFuture' : null;

export const expenseFormFields = (categories: readonly { code: string }[], today: string): FieldSpec<ExpenseFormDraft>[] => [
  { name: 'category', label: 'تصنيف المصروف', id: 'expense-category', required: true, kind: 'select', rule: (value) => categories.some((c) => c.code === value) ? null : 'choiceSingle' },
  { name: 'payee', label: 'الجهة المستفيدة', id: 'expense-payee', required: true, kind: 'select', rule: (value) => Object.hasOwn(payees, value) ? null : 'choiceSingle' },
  { name: 'currency', label: 'العملة', id: 'expense-currency', required: true, kind: 'select', rule: (value) => CURRENCIES.includes(value as Currency) ? null : 'choiceSingle' },
  { name: 'amount', label: 'المبلغ', id: 'expense-amount', required: true, rule: (value) => parseMinor(value) === null ? 'moneyAmount' : null },
  { name: 'date', label: 'تاريخ المصروف', id: 'expense-date', required: true, kind: 'date', rule: dayRule(today) },
  { name: 'description', label: 'وصف المصروف', id: 'expense-description', required: true, kind: 'select', rule: (value) => Object.hasOwn(descriptions, value) ? null : 'choiceSingle' },
];

/** إدخال الصرف الإعلاني: الحساب واليوم والمبلغ والنوع والسبب (السبب إجباري في التسوية بس). */
export const adFormFields = (accounts: readonly { id: string; sync_start_date: string | null }[], today: string): FieldSpec<AdFormDraft>[] => [
  { name: 'account', label: 'الحساب الإعلاني', id: 'ad-account', required: true, kind: 'select', rule: (value) => accounts.some((a) => a.id === value) ? null : 'choiceSingle' },
  {
    name: 'day', label: 'اليوم', id: 'ad-day', required: true, kind: 'date',
    rule: (value, values): FieldProblem | null => {
      const problem = dayRule(today)(value);
      if (problem) return problem;
      // بعد بدء المزامنة مفيش إجمالي أساسي يدوي: البديل تسوية بسبب.
      const sync = accounts.find((a) => a.id === values.account)?.sync_start_date ?? null;
      return values.kind === 'base' && sync !== null && value >= sync ? 'adBaseAfterSync' : null;
    },
  },
  {
    name: 'amount', label: 'المبلغ', id: 'ad-amount', required: true,
    rule: (value, values) => {
      if (parseSpendMinor(value, values.kind) !== null) return null;
      // تسوية صفرية: المبلغ سليم كصيغة بس مش مسموح يكون صفر.
      return /^[-−]?0+(?:\.0{1,2})?$/.test(value.trim()) && values.kind === 'adjustment' ? 'amountZero' : 'spendAmount';
    },
  },
  { name: 'kind', label: 'نوع السجل', id: 'ad-kind', required: true, kind: 'select' },
  { name: 'reason', label: 'سبب التسوية', id: 'ad-reason', kind: 'select', rule: (value, values) => values.kind !== 'adjustment' || Object.hasOwn(adReasons, value) ? null : 'choiceSingle' },
];
