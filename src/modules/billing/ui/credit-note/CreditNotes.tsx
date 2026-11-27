import { useId,useRef,useState } from 'react';
import { useFinanceHeadingFocus } from '../useFinanceHeadingFocus';
import { accessKey,canOpenPage } from '../../../../web/access';
import type { Me } from '../../../../web/api';
import type { ApiErrorCode } from '../../../../contracts/api';
import { PageHeader,LoadingState,EmptyState } from '../../../../web/components';
import { useResource } from '../../../../web/useResource';
import { useMutation,type MutationResult } from '../../../../web/useMutation';
import { formatDate } from '../../../../web/format';
import { parseMinor } from '../money';
import { listChoices,getPreview,createNote,readNote,cancelNote,postCorrection } from './client';
import { VOID_REASONS,intentValid } from './validation';
import { Money,Identifier,CorrectionAmount,CorrectionPreview,CorrectionReceipt } from './CorrectionPreview';
import type { InvoiceChoice,Intent,Operation,Reason,Receipt } from './types';
const statusLabels={open:'مفتوحة',partial:'مدفوعة جزئيًا',paid:'مدفوعة'};
function Unavailable({retry}:{retry?:()=>void}){return <div className="correction-state correction-unavailable" role="alert"><h3>خدمة التصحيح غير متاحة</h3><p>تعذر الوصول إلى الخدمة أو البيانات المطلوبة. لا يمكن تنفيذ تصحيح بدون بيانات مؤكدة.</p>{retry&&<button type="button" className="correction-secondary" onClick={retry}>إعادة تحميل البيانات</button>}</div>;}
function ErrorPanel({message,retry,retryLabel='إعادة المعاينة'}:{message:string;retry?:()=>void;retryLabel?:string}){return <div className="correction-state correction-error" role="alert"><h3>تعذر إكمال العملية</h3><p>{message}</p>{retry&&<button type="button" className="correction-secondary" onClick={retry}>{retryLabel}</button>}</div>;}
const CREDIT_VALIDATION='رفض الخادم العملية: راجع سقف مبلغ الإشعار الدائن والسبب والعملة. لا يمكن تجاوز الحد المتاح.';
const isUnavailable=(code:ApiErrorCode)=>['forbidden','not_found','csrf','unauthorized','internal'].includes(code);
function ReadFailure({code,message,retry,credit=false,preview=false}:{code:ApiErrorCode;message:string;retry:()=>void;credit?:boolean;preview?:boolean}){
  return isUnavailable(code)?<Unavailable retry={retry}/>:<ErrorPanel message={code==='conflict'?(preview?'المعاينة غير ممكنة: '+message:message):code==='validation'&&credit?CREDIT_VALIDATION:message} retry={retry} retryLabel={preview?'إعادة المعاينة':'إعادة تحميل البيانات'}/>;
}
const canVoid=(r:InvoiceChoice)=>r.void_allowed&&r.status==='open'&&r.draft_id!==null&&r.currency!==null&&r.total!==null;
const canCredit=(r:InvoiceChoice,reasons:readonly Reason[]|null)=>r.credit_allowed&&r.draft_id!==null&&r.currency!==null&&r.total!==null&&r.creditable_amount!==null&&r.creditable_amount>0&&!!reasons?.length;
export function CreditNotes({me}:{me:Me}){if(!canOpenPage(me,'creditNote'))return <Unavailable/>;return <Screen key={JSON.stringify([me.user.id,accessKey(me)])} me={me}/>;}
function Screen({me}:{me:Me}){
  const [cursors,setCursors]=useState<string[]>([]),[search,setSearch]=useState(''),[selected,setSelected]=useState<{row:InvoiceChoice;reasons:Reason[]|null}|null>(null),r=useResource(selected?null:JSON.stringify(cursors),s=>listChoices(me,s,cursors.at(-1)));
  const picked=useRef(false),heading=useFinanceHeadingFocus(selected?'editor':picked.current&&r.resource.status==='ready'?'list-return':'list');
  return <section className="correction-screen" dir="rtl"><PageHeader title="الإلغاء والإشعارات الدائنة"><p>تصحيح الفواتير المرحلة فقط بقيد عكسي أو إشعار دائن. لا يشمل رد المدفوعات نقدًا.</p></PageHeader>{selected?<Editor key={selected.row.id} me={me} row={selected.row} creditReasons={selected.reasons} back={()=>setSelected(null)}/>:r.resource.status==='error'?<ReadFailure code={r.resource.code} message={r.resource.message} retry={r.reload}/>:r.resource.status!=='ready'?<div className="correction-state correction-loading"><LoadingState/></div>:<section className="correction-panel"><h3 ref={heading} tabIndex={-1}>١ · اختيار فاتورة مرحلة</h3><label>بحث باسم الأسرة (الصفحة الحالية)<input value={search} onChange={e=>setSearch(e.target.value)} autoComplete="off"/></label>{r.resource.data.credit_reasons===null&&<p className="correction-warn">أسباب الإشعار الدائن غير متاحة؛ لا يمكن إصداره حاليًا.</p>}
    {!r.resource.data.rows.some(row=>!search.trim()||row.family_name?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))&&<div className="correction-state correction-empty"><h4>لا توجد نتائج</h4><EmptyState message="لا توجد فواتير مرحلة مطابقة في الصفحة الحالية."/></div>}<div className="correction-grid">{r.resource.data.rows.filter(row=>!search.trim()||row.family_name?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).map(row=>{const reasons=r.resource.status==='ready'?r.resource.data.credit_reasons:null,available=canVoid(row)||canCredit(row,reasons);return <article className="correction-card" key={row.id}><h4>{row.family_name??'غير متاح'}</h4><dl><CorrectionAmount label="قيمة الفاتورة" amount={row.total} currency={row.currency}/><div><dt>الحالة</dt><dd><span className="correction-status" data-status={row.status}>{statusLabels[row.status]}</span></dd></div><div><dt>الفترة</dt><dd>{formatDate(row.period_start)} — {formatDate(row.period_end)}</dd></div></dl>{!available&&<p className="correction-note">التصحيح غير متاح لهذه الفاتورة.</p>}<Identifier label="مرجع الفاتورة" id={row.id}/><button type="button" className="correction-secondary" disabled={!available} aria-label={'اختيار الفاتورة — '+(row.family_name??'غير متاح')+' — '+row.period_start+' إلى '+row.period_end} onClick={()=>{picked.current=true;setSelected({row,reasons});}}>اختيار الفاتورة</button></article>;})}</div><div className="correction-actions"><button type="button" className="correction-secondary" disabled={!cursors.length} onClick={()=>{setCursors(old=>old.slice(0,-1));setSearch('');}}>السابقة</button><button type="button" className="correction-secondary" disabled={!r.resource.data.next_cursor} onClick={()=>{const next=r.resource.status==='ready'?r.resource.data.next_cursor:null;if(next)setCursors(old=>[...old,next]);setSearch('');}}>التالية</button></div></section>}</section>;
}
function Editor({me,row,creditReasons,back}:{me:Me;row:InvoiceChoice;creditReasons:Reason[]|null;back:()=>void}){
  const [operation,setOperation]=useState<Operation>(canVoid(row)?'void':'credit'),[reason,setReason]=useState(''),[amount,setAmount]=useState(''),[intent,setIntent]=useState<Intent|null>(null),[noteId,setNoteId]=useState<string|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null),[cancelled,setCancelled]=useState(false),[message,setMessage]=useState<string|null>(null),[unavailable,setUnavailable]=useState(false),[conflict,setConflict]=useState(false);
  const key=useRef<string|null>(null),mutation=useMutation(),locked=mutation.pending||mutation.uncertain||unavailable,choices=operation==='void'?VOID_REASONS:creditReasons??[];
  const noteResource=useResource(noteId&&intent?noteId:null,s=>readNote(me,intent!,noteId!,s)),note=noteResource.resource.status==='ready'?noteResource.resource.data:null;
  const previewResource=useResource(intent&&(!noteId||note?.status==='draft')?JSON.stringify([intent,noteId]):null,s=>getPreview(me,intent!,row,choices,noteId,s)),p=previewResource.resource.status==='ready'?previewResource.resource.data:null;
  const recovered:Receipt|null=note?.status==='confirmed'&&note.journal_id?{operation:'credit',credit_note_id:note.id,debt_reduction:note.debt_reduction,credit_amount:note.credit_amount,journal_id:note.journal_id}:null;
  function prepare(){
    setMessage(null);if(locked||!row.currency||!row.draft_id)return;
    const a=operation==='void'?row.total:parseMinor(amount);if(a===null||!reason){setMessage(operation==='void'?'اختر السبب لإلغاء الفاتورة.':'اختر السبب وأدخل مبلغًا صحيحًا أكبر من صفر.');return;}
    const i:Intent={operation,invoice_id:row.id,draft_id:row.draft_id,currency:row.currency,amount:a,reason_code:reason};
    if(!intentValid(i,row,choices)){setMessage('العملية أو المبلغ أو السبب غير متاح لهذه الفاتورة. راجع الحد المتاح للإشعار الدائن.');return;}
    key.current=null;setConflict(false);setIntent(i);
  }
  function outcome<T>(r:MutationResult<T>,action:'save'|'confirm'|'cancel'){
    if(r.status==='error'){if(isUnavailable(r.code)){setUnavailable(true);return;}if(r.code==='conflict'){setConflict(true);setMessage(r.message);return;}if(r.code==='validation'&&intent?.operation==='credit'&&action!=='cancel'){setConflict(true);setMessage(CREDIT_VALIDATION);return;}setMessage(r.message);}
    if(r.status==='uncertain'){setUnavailable(true);setMessage('نتيجة الكتابة غير مؤكدة. لا تعِد إرسالها؛ راجع السجل المحاسبي أولًا.');}
  }
  async function save(){
    if(!intent||intent.operation!=='credit'||!p||noteId||locked||conflict)return;setMessage(null);
    const r=await mutation.run(s=>{key.current??=crypto.randomUUID();return createNote(me,intent,row,choices,key.current,s);});
    if(r.status==='success')setNoteId(r.data);else outcome(r,'save');
  }
  async function confirm(){
    if(!intent||!p||locked||conflict||(intent.operation==='credit'&&note?.status!=='draft'))return;setMessage(null);
    const r=await mutation.run(s=>{if(intent.operation==='void')key.current??=crypto.randomUUID();return postCorrection(me,intent,p,note,s,intent.operation==='void'?key.current??undefined:undefined);});if(r.status==='success')setReceipt(r.data);else outcome(r,'confirm');
  }
  async function cancel(){
    if(!intent||!note||note.status!=='draft'||locked||conflict)return;setMessage(null);
    const r=await mutation.run(s=>cancelNote(me,intent,note,s));if(r.status==='success')setCancelled(true);else outcome(r,'cancel');
  }
  function reloadPreview(){if(locked)return;setConflict(false);setMessage(null);if(noteId)noteResource.reload();previewResource.reload();}
  const result=receipt??recovered,limitId=useId(),heading=useFinanceHeadingFocus(result?'receipt':cancelled||note?.status==='cancelled'?'cancelled':!intent?'edit':noteId?'note-preview':'preview',true);
  if(result&&intent)return <>{!receipt&&<p className="correction-warn" role="status">تم التحقق من حالة الإشعار بالقراءة من السجل المحاسبي؛ القيم التالية هي المسجلة فعليًا.</p>}<CorrectionReceipt receipt={result} row={row} amount={intent.amount} reasons={choices} reason={intent.reason_code} headingRef={heading}/><button type="button" className="correction-secondary" onClick={back}>عودة إلى الفواتير</button></>;
  if(cancelled||note?.status==='cancelled')return <section className="correction-state"><h3 ref={heading} tabIndex={-1} role="status">تم إلغاء مسودة الإشعار الدائن</h3><p>لم يتم ترحيل قيد من هذه المسودة.</p><button type="button" className="correction-secondary" onClick={back}>عودة إلى الفواتير</button></section>;
  return <section className="correction-panel" aria-busy={mutation.pending}><h3>{row.family_name??'غير متاح'}</h3><p className="correction-note">قيمة الفاتورة الأصلية: <Money amount={row.total} currency={row.currency}/> · الحالة: {statusLabels[row.status]}</p><Identifier label="مرجع الفاتورة" id={row.id}/>
    {message&&<ErrorPanel message={message} retry={conflict&&!locked?reloadPreview:undefined}/>}
    {unavailable&&<Unavailable/>}{mutation.uncertain&&noteId&&<button type="button" className="correction-secondary" onClick={noteResource.reload}>مراجعة حالة الإشعار من الخادم</button>}
    {!intent?<fieldset disabled={locked}><h4 ref={heading} tabIndex={-1}>٢ · تحديد التصحيح والسبب</h4><label>نوع التصحيح<select required value={operation} onChange={e=>{setOperation(e.target.value as Operation);setReason('');setMessage(null);}}>{canVoid(row)&&<option value="void">إلغاء الفاتورة بالكامل (قيد عكسي)</option>}{canCredit(row,creditReasons)&&<option value="credit">إشعار دائن</option>}</select></label>
      <p className="correction-note">{operation==='void'?'الإلغاء للفواتير غير المسددة المؤهلة فقط؛ يتم عكس القيد الأصلي بالكامل.':'الإشعار الدائن يخفض المديونية أو ينشئ رصيدًا دائنًا للأسرة، وليس ردًا نقديًا.'}</p>
      {operation==='credit'&&<><p id={limitId}>الحد المتاح للإشعار الدائن: <Money amount={row.creditable_amount} currency={row.currency}/></p><label>قيمة الإشعار ({row.currency??'غير متاح'})<input required aria-describedby={limitId} inputMode="decimal" dir="ltr" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="غير متاح"/></label></>}
      <label>سبب التصحيح<select required value={reason} onChange={e=>setReason(e.target.value)}><option value="">اختر السبب</option>{choices.map(r=><option value={r.code} key={r.code}>{r.label}</option>)}</select></label><div className="correction-actions"><button type="button" className="primary-action" onClick={prepare}>معاينة القيد</button><button type="button" className="correction-secondary" onClick={back}>اختيار فاتورة أخرى</button></div>
    </fieldset>:<><h4 ref={heading} tabIndex={-1}>٣ · المعاينة والتأكيد</h4>{noteId&&noteResource.resource.status==='error'?<ReadFailure code={noteResource.resource.code} message={noteResource.resource.message} retry={noteResource.reload}/>:noteId&&!note?<div className="correction-state correction-loading"><LoadingState/></div>:previewResource.resource.status==='error'?<ReadFailure code={previewResource.resource.code} message={previewResource.resource.message} retry={previewResource.reload} credit={intent.operation==='credit'} preview/>:!p?<div className="correction-state correction-loading"><LoadingState/></div>:<><CorrectionPreview p={p} row={row} reasons={choices} status={note?.status==='draft'?'مسودة محفوظة · معاينة القيد':'معاينة القيد'}/>{intent.operation==='credit'&&!noteId?<><p className="correction-warn">حفظ المسودة عملية كتابة منفصلة، ولا يرحّل القيد. بعد الحفظ تُراجع المسودة ومعاينة القيد من جديد.</p><button type="button" className="primary-action" disabled={locked||conflict} onClick={()=>void save()}>حفظ مسودة إشعار دائن</button></>:<><p className="correction-warn">التأكيد يرحّل التصحيح ولا يمكن تعديله لاحقًا. لا يتم رد نقدي.</p><button type="button" className="primary-action" disabled={locked||conflict} onClick={()=>void confirm()}>{intent.operation==='void'?'تأكيد إلغاء الفاتورة':'تأكيد الإشعار الدائن'}</button></>}</>}
      {noteId?<><Identifier label="مرجع مسودة الإشعار" id={noteId}/>{note?.status==='draft'&&<button type="button" className="correction-secondary" disabled={locked||conflict} onClick={()=>void cancel()}>تأكيد إلغاء المسودة</button>}</>:<button type="button" className="correction-secondary" disabled={locked} onClick={()=>{setIntent(null);setMessage(null);setConflict(false);}}>رجوع للتعديل</button>}
    </>}
  </section>;
}
