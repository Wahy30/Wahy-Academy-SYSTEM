// حقول «سعر جديد» في شاشة الأسعار — الوصف هنا، والشاشة بتربط بس.
import type { FieldSpec } from '../../../web/form';
import { parseMinor } from './money';

export type NewPriceDraft = { package_id: string; amount: string; effective_from: string };

/** الباقة والسعر وتاريخ البداية. `today` تاريخ القاهرة: السعر مايبدأش قبل النهارده. */
export const newPriceFields = (today: string, packages: readonly { id: string }[]): FieldSpec<NewPriceDraft>[] => [
  { name: 'package_id', label: 'الباقة', id: 'price-package', required: true, kind: 'select', rule: (value) => packages.some((p) => p.id === value) ? null : 'choiceSingle' },
  { name: 'amount', label: 'السعر الشهري', id: 'price-amount', required: true, rule: (value) => parseMinor(value) === null ? 'moneyAmount' : null },
  { name: 'effective_from', label: 'تاريخ البداية', id: 'price-from', required: true, kind: 'date', rule: (value) => value >= today ? null : 'dateTooEarly' },
];
