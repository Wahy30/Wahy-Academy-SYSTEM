import { moneyText } from './money';

/** المبلغ بعرض موحّد: نفس `moneyText` بس كعنصر — كان في `billing/ui/parts.tsx` وبقى في الطبقة المشتركة. */
export function Money({ amount, currency }: { amount: unknown; currency: unknown }) {
  return <bdi className="billing-money" dir="ltr">{moneyText(amount, currency)}</bdi>;
}
