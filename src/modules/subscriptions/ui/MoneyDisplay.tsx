import type { Me } from '../../../web/api';
import { moneyText } from '../../../shared/ui/money';
import { seeMoney } from './client';
import { validCurrency, validMoney } from './validation';
// Stored integer minor units shown as a normal amount (e.g. 40.00 USD).
export function MoneyDisplay({me,amount,currency}:{me:Me;amount:unknown;currency:unknown}){
  if(!seeMoney(me))return null;
  const ok=validMoney(amount)&&validCurrency(currency);
  return <span className="sub-money">{ok?<span className="money" dir="ltr">{moneyText(amount,currency)}</span>:'مش متاح'}</span>;
}
