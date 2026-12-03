import { useEffect, useRef, useState } from 'react';
import { errorText, type Me } from '../../../../web/api';
import { canOpenPage } from '../../../../web/access';
import { PACKAGE_LABELS } from '../../../subscriptions/keys';
import { canReturn, canVoid, invoiceDocument, returnToDraft, voidInvoice, VOID_REASONS, type InvoiceDocument } from '../client';
import { loadAcademy, loadLogo } from './academy';
import { buildStoredInvoiceModel, invoiceFileName, invoiceReference, NO_ACADEMY, renderInvoicePng, shareOrDownload, type AcademyInfo, type InvoiceLang } from './invoice-image';

/** فتح الفاتورة / صورة: بتتجاب من السيرفر وتتبني من السجل المخزن، وبتشتغل لأي فاتورة صادرة. المسودة بتتوضح برسالة بدل صورة. */
export function OpenInvoice({me,id,onClose,onEditDraft}:{me:Me;id:string;onClose:()=>void;onEditDraft?:(familyId:string,draftId:string)=>void}){
  const [file,setFile]=useState<{blob:Blob;name:string;url:string}|null>(null),[draft,setDraft]=useState<string|null>(null),[draftFam,setDraftFam]=useState<string|null>(null),[draftRef,setDraftRef]=useState<string|null>(null),[note,setNote]=useState('جارٍ تجهيز الفاتورة…'),[retry,setRetry]=useState(0),[lang,setLang]=useState<InvoiceLang>('ar'),[src,setSrc]=useState<{doc:Extract<InvoiceDocument,{invoice:unknown}>;academy:AcademyInfo}|null>(null),sharing=useRef(false),ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=ref.current;if(d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[]);
  // الجلب مرة واحدة (الفاتورة + بيانات الأكاديمية)، والرسم بيتعاد لما اللغة تتغير من غير جلب تاني.
  useEffect(()=>{const ac=new AbortController();setSrc(null);setFile(null);setDraft(null);setDraftFam(null);setDraftRef(null);setNote('جارٍ تجهيز الفاتورة…');(async()=>{try{
    const doc=await invoiceDocument(me,id,ac.signal);
    if('draft' in doc){setDraft(doc.draft.status);setDraftFam(doc.draft.family_id??null);setDraftRef(doc.draft.reference??null);setNote('');return;}
    const academy=await loadAcademy(ac.signal).catch(()=>NO_ACADEMY);
    if(!ac.signal.aborted)setSrc({doc,academy});
  }catch{if(!ac.signal.aborted)setNote('تعذر فتح الفاتورة، حاول مرة أخرى.');}})();return()=>ac.abort();},[me,id,retry]);
  useEffect(()=>{if(!src)return;let live=true,url='';setFile(null);setNote('جارٍ تجهيز الفاتورة…');(async()=>{try{
    const logo=await loadLogo(src.academy.logo_url);
    const blob=await renderInvoicePng(buildStoredInvoiceModel({...src.doc.invoice,reference:src.doc.reference,void_reason:src.doc.void_reason,returned_as_credit:src.doc.returned_as_credit,family_name:src.doc.family_name,family_name_state:src.doc.family_name_state,paid_amount:src.doc.paid_amount,credit_applied:src.doc.credit_applied,credit_note_reduction:src.doc.credit_note_reduction,remaining:src.doc.remaining,lines:src.doc.lines},PACKAGE_LABELS,{lang,academy:src.academy}),logo);
    if(!live)return;url=URL.createObjectURL(blob);setFile({blob,name:invoiceFileName(src.doc.reference??invoiceReference(id),'png',lang),url});setNote('');
  }catch(e){if(live)setNote(e instanceof Error&&e.message==='balance unavailable'?'رصيد الفاتورة غير متاح حاليًا، فالتصدير متوقف. حاول بعد لحظات.':'تعذر فتح الفاتورة، حاول مرة أخرى.');}})();return()=>{live=false;if(url)URL.revokeObjectURL(url);};},[src,lang,id]);
  const saveShare=async()=>{if(!file||sharing.current)return;sharing.current=true;try{const out=await shareOrDownload(file.blob,file.name);setNote(out==='shared'?'تم فتح المشاركة. مفيش تأكيد إن الرسالة اتسلمت.':out==='downloaded'?'تم طلب تنزيل الصورة؛ راجع تنزيلات الجهاز وابعتها يدويًا للعميل.':'');}catch{setNote('تعذر المشاركة، حاول مرة أخرى.');}finally{sharing.current=false;}};
  const savePdf=async()=>{if(!file||sharing.current)return;sharing.current=true;try{const {pngToPdf}=await import('./invoice-pdf');const pdf=await pngToPdf(file.blob);const out=await shareOrDownload(pdf,invoiceFileName(src&&'invoice' in src.doc?(src.doc.reference??invoiceReference(id)):invoiceReference(id),'pdf',lang),'application/pdf');setNote(out==='shared'?'تم فتح المشاركة. مفيش تأكيد إن الرسالة اتسلمت.':out==='downloaded'?'تم طلب تنزيل ملف PDF؛ راجع تنزيلات الجهاز وابعته يدويًا للعميل.':'');}catch{setNote('تعذر تجهيز ملف PDF، حاول مرة أخرى.');}finally{sharing.current=false;}};
  const [voidReason,setVoidReason]=useState(''),[voidOpen,setVoidOpen]=useState(false),[voidBusy,setVoidBusy]=useState(false),[voidText,setVoidText]=useState('');
  const doVoid=async()=>{if(voidBusy||!voidReason||(hasPay&&voidText.trim().length<8))return;setVoidBusy(true);try{await voidInvoice(me,id,voidReason,voidText);setVoidOpen(false);setRetry(n=>n+1);setNote('الفاتورة اتلغت.');}catch(e){setNote(errorText(e));}finally{setVoidBusy(false);}};
  const [retOpen,setRetOpen]=useState(false),[retReason,setRetReason]=useState(''),[retBusy,setRetBusy]=useState(false);
  const doReturn=async()=>{if(retBusy||retReason.trim().length<3)return;setRetBusy(true);try{
    const r=await returnToDraft(me,id,retReason.trim());
    setRetOpen(false);
    if(src&&!( 'draft' in src.doc)&&onEditDraft){onEditDraft(src.doc.invoice.family_id,r.draft_id);return;}
    setRetry(n=>n+1);setNote('الفاتورة رجعت لمسودة.');
  }catch(e){setNote(errorText(e));}finally{setRetBusy(false);}};
  // Gemini 35: hasPay لازم تشمل الرصيد المطبق كمان، وإلا فاتورة اتسددت من الرصيد بتفتح إلغاء من غير تحذير ولا سبب مكتوب.
  const hasCredit=(src?.doc.credit_applied??0)>0||(src?.doc.credit_note_reduction??0)>0;
  const hasPay=(src?.doc.paid_amount??0)>0||hasCredit;
  const canVoidNow=draft===null&&src!==null&&canVoid(me)&&src.doc.invoice.status!=='void'&&typeof src.doc.paid_amount==='number'&&!hasCredit;
  const canReturnNow=draft===null&&src!==null&&canReturn(me)&&src.doc.invoice.status!=='void'&&typeof src.doc.paid_amount==='number'&&!hasPay;
  return <dialog ref={ref} className="screen-dialog open-invoice" aria-label="صورة الفاتورة" onCancel={e=>{e.preventDefault();onClose();}}>
    <h3>صورة الفاتورة</h3>
    {draft===null&&<div className="screen-actions" role="group" aria-label="لغة الفاتورة">{(['en','ar'] as const).map(l=><button key={l} type="button" className={lang===l?'primary-action':'billing-secondary'} aria-pressed={lang===l} onClick={()=>setLang(l)}>{l==='en'?'English':'العربية'}</button>)}</div>}
    {draft!==null&&<p role="status">دي مسودة محفوظة. بعد ما تحفظ التعديل راجعها وبعدين أكّد الإصدار.</p>}{draft!==null&&draftRef&&<p className="hint">رقمها عند الإصدار: <bdi dir="ltr">{draftRef}</bdi></p>}
    {file&&<img className="open-invoice-image" src={file.url} alt="معاينة صورة الفاتورة" style={{maxWidth:'100%'}}/>}
    {note&&<p role="status">{note}</p>}
    <div className="screen-actions">{draft!==null&&draftFam&&onEditDraft&&me?.user&&canOpenPage(me,'issueInvoice')?<button type="button" className="primary-action" onClick={()=>onEditDraft(draftFam,id)}>فتح شاشة إصدار الفاتورة</button>:null}{draft===null&&<button type="button" className="primary-action" disabled={!file} onClick={saveShare}>حفظ / مشاركة الصورة</button>}{draft===null&&<button type="button" className="billing-secondary" disabled={!file} onClick={savePdf}>حفظ / مشاركة PDF</button>}{note.startsWith('تعذر فتح')&&<button type="button" className="link" onClick={()=>setRetry(n=>n+1)}>إعادة المحاولة</button>}<button type="button" className="link" onClick={onClose}>إغلاق</button></div>
    {hasCredit&&<p className="hint" data-void-credit>مينفعش تلغي الفاتورة أو ترجعها لمسودة، لأن اتطبق عليها رصيد من الأسرة. عكس تطبيق الرصيد مش متاح حاليًا.</p>}
    {canReturnNow&&(retOpen?<div className="screen-actions open-invoice-void" role="group" aria-label="إرجاع الفاتورة لمسودة"><label>سبب الإرجاع (من 3 لـ300 حرف — هيظهر في سجل التغييرات)<input value={retReason} onChange={e=>setRetReason(e.target.value)}/></label><button type="button" className="billing-danger" disabled={retReason.trim().length<3||retBusy} onClick={doReturn}>تأكيد الإرجاع لمسودة</button><button type="button" className="link" onClick={()=>setRetOpen(false)}>تراجع</button></div>:<p className="open-invoice-void"><button type="button" className="link" onClick={()=>setRetOpen(true)}>إرجاع لمسودة</button></p>)}
    {canVoidNow&&(voidOpen?<div className="screen-actions open-invoice-void" role="group" aria-label="إلغاء الفاتورة"><label>سبب الإلغاء<select value={voidReason} onChange={e=>setVoidReason(e.target.value)}><option value="">اختار السبب</option>{VOID_REASONS.map(r=><option key={r[0]} value={r[0]}>{r[1]}</option>)}</select></label>{hasPay&&!hasCredit&&<><p className="hint">الفاتورة عليها دفعات. هتتعكس الدفعات الأول وتتحول لرصيد للأسرة (مفيش فلوس بتخرج)، وبعدين الفاتورة تتلغي.</p><label>سبب عكس الدفعات (8 حروف على الأقل)<input value={voidText} onChange={e=>setVoidText(e.target.value)}/></label></>}<button type="button" className="billing-danger" disabled={!voidReason||voidBusy||(hasPay&&voidText.trim().length<8)} onClick={doVoid}>تأكيد إلغاء الفاتورة</button><button type="button" className="link" onClick={()=>setVoidOpen(false)}>تراجع</button></div>:<p className="open-invoice-void"><button type="button" className="link billing-danger-link" onClick={()=>setVoidOpen(true)}>إلغاء الفاتورة</button></p>)}
  </dialog>;
}
