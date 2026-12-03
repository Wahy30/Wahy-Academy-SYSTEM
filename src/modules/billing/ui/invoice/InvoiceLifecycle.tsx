import { useEffect, useRef, useState } from 'react';
import { errorText, type Me } from '../../../../web/api';
import { canReturn, canVoid, invoiceDocument, returnToDraft, voidInvoice, VOID_REASONS, type InvoiceDocument } from '../client';

/**
 * إلغاء الفاتورة / إرجاعها لمسودة — قرار أحمد 3 Dec 2026 (رِلي المنسق 1:02 ص): مكانهم صفحة الفاتورة/صف القايمة،
 * مش نافذة الصورة. النافذة دي بتتنادى من صف الفاتورة في «الفواتير والمدفوعات»، وبتقرأ مستند الفاتورة بنفسها
 * عشان تحرس على الرصيد المطبق/الإشعار الدائن زي ما كان قبل النقل (السيرفر هو الحكم النهائي برضه).
 */
export function InvoiceLifecycle({me,id,onClose,onChanged,onEditDraft}:{me:Me;id:string;onClose:()=>void;onChanged?:()=>void;onEditDraft?:(familyId:string,draftId:string)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [doc,setDoc]=useState<Extract<InvoiceDocument,{invoice:unknown}>|null>(null),[status,setStatus]=useState<string|null>(null),[loadError,setLoadError]=useState<string|null>(null),[note,setNote]=useState('');
  const [voidReason,setVoidReason]=useState(''),[voidOpen,setVoidOpen]=useState(false),[voidBusy,setVoidBusy]=useState(false),[voidText,setVoidText]=useState('');
  const [retOpen,setRetOpen]=useState(false),[retReason,setRetReason]=useState(''),[retBusy,setRetBusy]=useState(false);
  useEffect(()=>{const d=ref.current;if(d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[]);
  useEffect(()=>{const ac=new AbortController();setDoc(null);setStatus(null);setLoadError(null);(async()=>{try{
    const r=await invoiceDocument(me,id,ac.signal);
    if(ac.signal.aborted)return;
    if('draft' in r){setStatus(r.draft.status);return;}
    setDoc(r);
  }catch(e){if(!ac.signal.aborted)setLoadError(errorText(e));}})();return()=>ac.abort();},[me,id]);
  // Gemini 35: الرصيد المطبق والإشعار الدائن جزء من «عليه فلوس» — فاتورة اتسددت من الرصيد ممنوع إلغاؤها من هنا.
  const hasCredit=(doc?.credit_applied??0)>0||(doc?.credit_note_reduction??0)>0;
  const hasPay=(doc?.paid_amount??0)>0||hasCredit;
  const ready=doc!==null&&status===null;
  const canVoidNow=ready&&canVoid(me)&&doc!.invoice.status!=='void'&&typeof doc!.paid_amount==='number'&&!hasCredit;
  const canReturnNow=ready&&canReturn(me)&&doc!.invoice.status!=='void'&&typeof doc!.paid_amount==='number'&&!hasPay;
  const doVoid=async()=>{if(voidBusy||!voidReason||(hasPay&&voidText.trim().length<8))return;setVoidBusy(true);try{await voidInvoice(me,id,voidReason,voidText);setVoidOpen(false);setNote('الفاتورة اتلغت.');onChanged?.();}catch(e){setNote(errorText(e));}finally{setVoidBusy(false);}};
  const doReturn=async()=>{if(retBusy||retReason.trim().length<3)return;setRetBusy(true);try{
    const r=await returnToDraft(me,id,retReason.trim());
    setRetOpen(false);
    if(doc&&onEditDraft){onEditDraft(doc.invoice.family_id,r.draft_id);return;}
    setNote('الفاتورة رجعت لمسودة.');onChanged?.();
  }catch(e){setNote(errorText(e));}finally{setRetBusy(false);}};
  return <dialog ref={ref} className="screen-dialog open-invoice" aria-label="إلغاء الفاتورة أو إرجاعها لمسودة" onCancel={e=>{e.preventDefault();onClose();}}>
    <h3>إلغاء الفاتورة أو إرجاعها لمسودة</h3>
    {status!==null&&<p role="status">دي مسودة، مش فاتورة صادرة — مفيش حاجة تتلغي أو تترجع من هنا.</p>}
    {loadError&&<p role="alert" className="billing-notice">{loadError}</p>}
    {ready&&!canVoidNow&&!canReturnNow&&<p className="hint">مفيش إجراء متاح للفاتورة دي بحسابك الحالي{hasCredit?'، لأن اتطبق عليها رصيد من الأسرة':''}.</p>}
    {canReturnNow&&(retOpen?<div className="screen-actions open-invoice-void" role="group" aria-label="إرجاع الفاتورة لمسودة"><label>سبب الإرجاع (من 3 لـ300 حرف — هيظهر في سجل التغييرات)<input value={retReason} onChange={e=>setRetReason(e.target.value)}/></label><button type="button" className="billing-danger" disabled={retReason.trim().length<3||retBusy} onClick={doReturn}>تأكيد الإرجاع لمسودة</button><button type="button" className="link" onClick={()=>setRetOpen(false)}>تراجع</button></div>:<p className="open-invoice-void"><button type="button" className="link" onClick={()=>setRetOpen(true)}>إرجاع لمسودة</button></p>)}
    {canVoidNow&&(voidOpen?<div className="screen-actions open-invoice-void" role="group" aria-label="إلغاء الفاتورة"><label>سبب الإلغاء<select value={voidReason} onChange={e=>setVoidReason(e.target.value)}><option value="">اختار السبب</option>{VOID_REASONS.map(r=><option key={r[0]} value={r[0]}>{r[1]}</option>)}</select></label>{hasPay&&!hasCredit&&<><p className="hint">الفاتورة عليها دفعات. هتتعكس الدفعات الأول وتتحول لرصيد للأسرة (مفيش فلوس بتخرج)، وبعدين الفاتورة تتلغي.</p><label>سبب عكس الدفعات (8 حروف على الأقل)<input value={voidText} onChange={e=>setVoidText(e.target.value)}/></label></>}<button type="button" className="billing-danger" disabled={!voidReason||voidBusy||(hasPay&&voidText.trim().length<8)} onClick={doVoid}>تأكيد إلغاء الفاتورة</button><button type="button" className="link" onClick={()=>setVoidOpen(false)}>تراجع</button></div>:<p className="open-invoice-void"><button type="button" className="link billing-danger-link" onClick={()=>setVoidOpen(true)}>إلغاء الفاتورة</button></p>)}
    {hasCredit&&<p className="hint" data-void-credit>مينفعش تلغي الفاتورة أو ترجعها لمسودة، لأن اتطبق عليها رصيد من الأسرة. عكس تطبيق الرصيد مش متاح حاليًا.</p>}
    {note&&<p role="status" className="billing-notice">{note}</p>}
    <div className="screen-actions"><button type="button" className="link" onClick={onClose}>إغلاق</button></div>
  </dialog>;
}
