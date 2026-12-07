import { cairoDateText } from '../../shared/arabic';
import { moneyText } from './validation';

// عيب 7 ديسمبر 2026: «بيانات مختلفة» مش سبب — الرسالة لازم تقول **الفرق في إيه وبكام**.
// مصدر واحد للصياغة: طلبات الدفع وتسجيل الدفعة المباشر بيستخدموا نفس الدالة.
export type DiffSide = { amount:number; currency:string; paid_at:string; family_id?:string; allocations:readonly {invoice_id:string;amount:number}[] };
export function differenceText(before:DiffSide,v:DiffSide):string {
  const d:string[]=[];
  if(before.amount!==v.amount)d.push('المبلغ: كان '+moneyText(before.amount,before.currency)+' وبقى '+moneyText(v.amount,v.currency));
  else if(before.currency!==v.currency)d.push('العملة: كانت '+before.currency+' وبقت '+v.currency);
  if(before.paid_at!==v.paid_at)d.push('تاريخ الدفع: كان '+cairoDateText(before.paid_at)+' وبقى '+cairoDateText(v.paid_at));
  const old=new Map(before.allocations.map(a=>[a.invoice_id,a.amount])),now=new Map(v.allocations.map(a=>[a.invoice_id,a.amount]));
  if(old.size!==now.size)d.push('عدد الفواتير المخصصة: كان '+old.size+' وبقى '+now.size);
  else for(const [id,amount] of now){if(old.get(id)!==amount){d.push('توزيع المبلغ على الفواتير اتغيّر (المجموع '+moneyText(v.amount,v.currency)+' زي ما هو)');break;}}
  if(before.family_id!==undefined&&v.family_id!==undefined&&before.family_id!==v.family_id)d.push('الأسرة اتغيّرت');
  return d.length?d.join('؛ '):'المرجع الخارجي للعملية (رقم التحويل) مختلف';
}
