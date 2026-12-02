import { useEffect, useRef, useState, type Ref } from 'react';
import { buildInvoiceImageModel, invoiceFileName, renderInvoicePng, shareOrDownload } from './invoice-image';
import { InvoicePreview } from './InvoicePreview';
import type { Facts,FamilyData,LineEdit } from './types';
export function InvoiceReceipt({id,facts,data,edits,headingRef}:{id:string;facts:Facts;data:FamilyData;edits:Record<string,LineEdit>;headingRef?:Ref<HTMLHeadingElement>}){
  const [file,setFile]=useState<{blob:Blob;name:string}|null>(null),[note,setNote]=useState('جارٍ تجهيز الفاتورة…'),[retry,setRetry]=useState(0),sharing=useRef(false);
  // F4: الملف بيتجهز قبل الضغط عشان المشاركة تتم جوه حركة المستخدم (iOS). F10: بيتلغي لو الشاشة اتقفلت.
  useEffect(()=>{let live=true;setFile(null);setNote('جارٍ تجهيز الفاتورة…');(async()=>{try{
    const logo=await new Promise<HTMLImageElement|null>(r=>{const i=new Image(),t=setTimeout(()=>r(null),3000);i.onload=()=>{clearTimeout(t);r(i);};i.onerror=()=>{clearTimeout(t);r(null);};i.src='/logo.jpg';});
    const blob=await renderInvoicePng(buildInvoiceImageModel(facts,data,id),logo);
    if(live){setFile({blob,name:invoiceFileName(id)});setNote('');}
  }catch{if(live)setNote('تعذر تجهيز الفاتورة، حاول مرة أخرى.');}})();return()=>{live=false;};},[facts,data,id,retry]);
  const saveShare=async()=>{if(!file||sharing.current)return;sharing.current=true;try{const out=await shareOrDownload(file.blob,file.name);setNote(out==='shared'?'تم فتح المشاركة. مفيش تأكيد إن الرسالة اتسلمت.':out==='downloaded'?'تم طلب تنزيل الصورة؛ راجع تنزيلات الجهاز وابعتها يدويًا للعميل.':'');}catch{setNote('تعذر المشاركة، حاول مرة أخرى.');}finally{sharing.current=false;}};
  return <section className="invoice-panel invoice-receipt"><h3 ref={headingRef} tabIndex={-1} role="status">تم إصدار الفاتورة</h3><p className="invoice-note">تم تسجيل الفاتورة؛ هذا ليس إيصال سداد. لا يمكن تعديلها بعد الإصدار. التصحيح بقيد عكسي أو إشعار دائن حسب الحالة.</p><InvoicePreview facts={facts} data={data} edits={edits}/><button type="button" className="invoice-secondary" disabled={!file} onClick={saveShare}>حفظ ومشاركة</button>{note&&<p className="invoice-note" role="status">{note}{note.startsWith('تعذر تجهيز')&&<> <button type="button" className="link" onClick={()=>setRetry(r=>r+1)}>إعادة المحاولة</button></>}</p>}<p className="invoice-note">الصورة فيها بيانات خاصة بالأسرة؛ الملف المحفوظ أو المبعوت خارج تحكم النظام.</p><details><summary>مرجع الفاتورة</summary><bdi className="invoice-id" dir="ltr">{id}</bdi></details></section>;
}
