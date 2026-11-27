import { InvoicePreview } from './InvoicePreview';
import type { Facts,FamilyData,LineEdit } from './types';
export function InvoiceReceipt({id,facts,data,edits}:{id:string;facts:Facts;data:FamilyData;edits:Record<string,LineEdit>}){
  return <section className="invoice-panel invoice-receipt"><h3 role="status">تم إصدار الفاتورة</h3><p className="invoice-note">تم تسجيل الفاتورة؛ هذا ليس إيصال سداد. لا يمكن تعديلها بعد الإصدار. التصحيح بقيد عكسي أو إشعار دائن حسب الحالة.</p><InvoicePreview facts={facts} data={data} edits={edits}/><details><summary>مرجع الفاتورة</summary><bdi className="invoice-id" dir="ltr">{id}</bdi></details></section>;
}
