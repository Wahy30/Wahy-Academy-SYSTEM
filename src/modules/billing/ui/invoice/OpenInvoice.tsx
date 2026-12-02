import { useEffect, useRef, useState } from 'react';
import type { Me } from '../../../../web/api';
import { PACKAGE_LABELS } from '../../../subscriptions/keys';
import { invoiceDocument } from '../client';
import { buildStoredInvoiceModel, invoiceFileName, renderInvoicePng, shareOrDownload } from './invoice-image';

/** فتح الفاتورة / صورة: بتتجاب من السيرفر وتتبني من السجل المخزن، وبتشتغل لأي فاتورة صادرة. المسودة بتتوضح برسالة بدل صورة. */
export function OpenInvoice({me,id,onClose}:{me:Me;id:string;onClose:()=>void}){
  const [file,setFile]=useState<{blob:Blob;name:string;url:string}|null>(null),[draft,setDraft]=useState<string|null>(null),[note,setNote]=useState('جارٍ تجهيز الفاتورة…'),[retry,setRetry]=useState(0),sharing=useRef(false),ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=ref.current;if(d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[]);
  useEffect(()=>{const ac=new AbortController();let url='';setFile(null);setDraft(null);setNote('جارٍ تجهيز الفاتورة…');(async()=>{try{
    const doc=await invoiceDocument(me,id,ac.signal);
    if('draft' in doc){setDraft(doc.draft.status);setNote('');return;}
    const logo=await new Promise<HTMLImageElement|null>(r=>{const i=new Image(),t=setTimeout(()=>r(null),3000);i.onload=()=>{clearTimeout(t);r(i);};i.onerror=()=>{clearTimeout(t);r(null);};i.src='/logo.png';});
    const blob=await renderInvoicePng(buildStoredInvoiceModel({...doc.invoice,family_name:doc.family_name,lines:doc.lines},PACKAGE_LABELS),logo);
    if(ac.signal.aborted)return;url=URL.createObjectURL(blob);setFile({blob,name:invoiceFileName(id),url});setNote('');
  }catch{if(!ac.signal.aborted)setNote('تعذر فتح الفاتورة، حاول مرة أخرى.');}})();return()=>{ac.abort();if(url)URL.revokeObjectURL(url);};},[me,id,retry]);
  const saveShare=async()=>{if(!file||sharing.current)return;sharing.current=true;try{const out=await shareOrDownload(file.blob,file.name);setNote(out==='shared'?'تم فتح المشاركة. مفيش تأكيد إن الرسالة اتسلمت.':out==='downloaded'?'تم طلب تنزيل الصورة؛ راجع تنزيلات الجهاز وابعتها يدويًا للعميل.':'');}catch{setNote('تعذر المشاركة، حاول مرة أخرى.');}finally{sharing.current=false;}};
  const savePdf=async()=>{if(!file||sharing.current)return;sharing.current=true;try{const {pngToPdf}=await import('./invoice-pdf');const pdf=await pngToPdf(file.blob);const out=await shareOrDownload(pdf,invoiceFileName(id,'pdf'),'application/pdf');setNote(out==='shared'?'تم فتح المشاركة. مفيش تأكيد إن الرسالة اتسلمت.':out==='downloaded'?'تم طلب تنزيل ملف PDF؛ راجع تنزيلات الجهاز وابعته يدويًا للعميل.':'');}catch{setNote('تعذر تجهيز ملف PDF، حاول مرة أخرى.');}finally{sharing.current=false;}};
  return <dialog ref={ref} className="screen-dialog open-invoice" aria-label="صورة الفاتورة" onCancel={e=>{e.preventDefault();onClose();}}>
    <h3>صورة الفاتورة</h3>
    {draft!==null&&<p role="status">الفاتورة دي لسه مسودة ومتصدرتش، فمفيش صورة لها. أصدرها الأول من شاشة إصدار الفاتورة.</p>}
    {file&&<img className="open-invoice-image" src={file.url} alt="معاينة صورة الفاتورة" style={{maxWidth:'100%'}}/>}
    {note&&<p role="status">{note}</p>}
    <div className="screen-actions">{draft===null&&<button type="button" className="primary-action" disabled={!file} onClick={saveShare}>حفظ / مشاركة الصورة</button>}{draft===null&&<button type="button" className="billing-secondary" disabled={!file} onClick={savePdf}>حفظ / مشاركة PDF</button>}{note.startsWith('تعذر فتح')&&<button type="button" className="link" onClick={()=>setRetry(n=>n+1)}>إعادة المحاولة</button>}<button type="button" className="link" onClick={onClose}>إغلاق</button></div>
  </dialog>;
}
