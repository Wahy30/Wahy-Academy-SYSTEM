import type { Me } from '../../../web/api';
import { seeMoney } from './client';
import { validCurrency, validMoney } from './validation';
// Display raw integer minor units, not a quote or a computed price.
export function MoneyDisplay({me,amount,currency}:{me:Me;amount:unknown;currency:unknown}){
  if(!seeMoney(me))return null;
  const value=validMoney(amount)&&validCurrency(currency)?amount+' '+currency:null;
  return <span className="sub-money">{value===null?'غير متاح':<><span dir="ltr">{value}</span><small> (سنت/قرش)</small></>}<small> غير مؤكد، المالك يأكد</small></span>;
}
