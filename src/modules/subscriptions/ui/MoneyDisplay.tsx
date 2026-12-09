import type { Me } from '../../../web/api';
import { moneyText } from '../../../shared/ui/money';
import { seeMoney, seePrices } from './client';
import { validCurrency, validMoney } from './validation';
// Stored integer minor units shown as a normal amount (e.g. 40.00 USD).
// قرار ٩ ديسمبر ٢٠٢٦: سعر الباقة السارية ليه بوابته الضيقة (seePrices) — مش agreed_amount ولا فاتورة.
export function MoneyDisplay({me,amount,currency}:{me:Me;amount:unknown;currency:unknown}){
  if(!seeMoney(me))return null;
  return <MoneyText amount={amount} currency={currency}/>;
}
export function PriceDisplay({me,amount,currency}:{me:Me;amount:unknown;currency:unknown}){
  if(!seePrices(me))return null;
  return <MoneyText amount={amount} currency={currency}/>;
}
function MoneyText({amount,currency}:{amount:unknown;currency:unknown}){
  const ok=validMoney(amount)&&validCurrency(currency);
  return <span className="sub-money">{ok?<span className="money" dir="ltr">{moneyText(amount,currency)}</span>:'مش متاح'}</span>;
}
