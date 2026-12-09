import { Panel, useConfirm, LabelSelect, SearchSelect, PageHeader, LoadingState, EmptyState, ErrorState, StatusBadge, DateField, ActionButton, FormSection } from '../../../web/ui';
import './billing.css';
import { REASON_TEXT } from '../../../shared/reason-text';
import { RETRY_LABEL, registeredText } from '../../../shared/error-text';
import { useEffect,useRef,useState,type FormEvent,type ReactNode } from 'react';
import { useFinanceHeadingFocus } from './useFinanceHeadingFocus';
import { usePanelHistory } from '../../../web/use-panel-history';

import type { Me } from '../../../web/api';
import { TextField } from '../../../web/form/TextField';
import { CheckField } from '../../../web/form/CheckField';
import { accessKey } from '../../../web/access';
import { useResource,type Resource } from '../../../web/useResource';
import { useMutation } from '../../../web/useMutation';
import { cairoToday } from '../../../shared/time';
import { CURRENCIES } from '../../../contracts/types';
import { listTeachers,type Teacher } from '../../teachers/ui/client';
import { Pager } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { ListView } from '../../../web/list/ListView';
/** ملخص التصنيفات: نفس جدول billing-table بعنوانه (caption)، والصفوف من الليست الموحد. */
function CategoryTable({label,children}:{label:string;children:ReactNode}){return <table className="billing-table"><caption>{label}</caption>{children}</table>;}
import { FormErrorSummary, useValidatedForm } from '../../../web/form';
import { payrollDraftFields, payrollPayFields, payrollReasonField, payrollReportFields } from './payroll-fields';
import { canReadPayroll,canManagePayroll,canReadOwnPayroll,canVoidPayroll,listPayroll,listOwnPayroll,payrollDetail,ownPayrollDetail,payrollCategories,parsePayrollInput,validPayrollPeriod,PAYROLL_PERIOD_ERROR,draftAttempt,createPayrollDraft,revisePayrollDraft,confirmPayrollDraft,cancelPayrollDraft,voidPayrollDraft,cancelReasons,voidReasons,payrollPeriodReport,unavailable,NoLinkedTeacher,parsePaymentAmount,recordPayrollPaymentDraft,type PayrollFacts,type PayrollRow,type PayrollDetail,type PayrollDraftInput,type CancelReason,type VoidReason,type PayrollPeriodReport,type PayrollTotal } from './payroll-client';
import { formatDate } from '../../../web/format';
// مقياس 7 ديسمبر: مسودة محايد · معتمد أخضر · ملغي أحمر · معكوس تيل.
const PAYROLL_TONES: Record<string, 'neutral' | 'success' | 'danger' | 'info'> = { draft: 'neutral', confirmed: 'success', cancelled: 'danger', voided: 'info' };
type Load<T>={kind:'data';data:T}|{kind:'unavailable'}|{kind:'not_teacher'};
function useLoad<T>(key:string|null,load:(signal:AbortSignal)=>Promise<T>){
  return useResource<Load<T>>(key,async s=>{try{return {kind:'data',data:await load(s)};}catch(e){if(e instanceof NoLinkedTeacher)return {kind:'not_teacher'};if(unavailable(e))return {kind:'unavailable'};throw e;}});
}
function data<T>(r:Resource<Load<T>>):T|undefined{return r.status==='ready'&&r.data.kind==='data'?r.data.data:undefined;}
function Unavailable({retry,children}:{retry?:()=>void;children?:ReactNode}){return <div className="payroll-unavailable" role="alert"><strong>مش متاح حاليًا</strong><p>{children??registeredText('payroll_unavailable')}</p>{retry&&<ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>{RETRY_LABEL}</>} onClick={retry} />}</div>;}
function Result<T>({resource,reload,children}:{resource:Resource<Load<T>>;reload:()=>void;children:(v:T)=>ReactNode}){
  if(resource.status==='error')return <ErrorState message={resource.message} retry={reload}/>;
  if(resource.status!=='ready')return <LoadingState/>;
  if(resource.data.kind==='not_teacher')return <Unavailable retry={reload}>مفيش ملف مدرس نشط مرتبط بحسابك.</Unavailable>;
  return resource.data.kind==='unavailable'?<Unavailable retry={reload}/>:<>{children(resource.data.data)}</>;
}
const statusLabel={draft:'مسودة',confirmed:'معتمد',cancelled:'ملغي',voided:'معكوس'};
const teacherName=(teachers:readonly Teacher[]|undefined,id:string)=>teachers?.find(t=>t.id===id)?.name.trim()||'مش متاح';
/**
 * إجماليات السجل لكل عملة، فوق الكروت (طلب أحمد ٧ ديسمبر). الأرقام جاية من السيرفر بنفس فلتر القايمة،
 * فمش بتتأثر بالصفحة اللي مفتوحة. «ملغي» = الملغي واللي اتعمله عكس اعتماد، والتفصيل بيظهر تحتها لو فيه معكوس.
 */
function PayrollTotals({totals}:{totals:PayrollTotal[]}){
  return <div className="payroll-totals" aria-label="إجماليات المرتبات">
    {totals.map(t=><dl key={t.currency} className="payroll-total">
      <div className="payroll-total-head"><dt>الإجمالي</dt><dd><bdi>{t.currency}</bdi></dd></div>
      <div><dt>معتمد</dt><dd><Money amount={t.confirmed} currency={t.currency}/></dd></div>
      <div><dt>مدفوع</dt><dd><Money amount={t.paid} currency={t.currency}/></dd></div>
      <div><dt>متبقي</dt><dd><Money amount={t.outstanding} currency={t.currency}/></dd></div>
      <div><dt>مسودة</dt><dd><Money amount={t.draft} currency={t.currency}/></dd></div>
      <div><dt>ملغي</dt><dd><Money amount={t.cancelled+t.voided} currency={t.currency}/>{t.voided>0&&<small className="payroll-total-note">منها معكوس <Money amount={t.voided} currency={t.currency}/></small>}</dd></div>
    </dl>)}
  </div>;
}
function Period({start,end}:{start:string;end:string}){return <bdi>{formatDate(start)} — {formatDate(end)}</bdi>;}
function Facts({row,name,category}:{row:PayrollFacts;name:string;category:string}){return <dl className="payroll-facts"><div><dt>المدرس</dt><dd>{name}</dd></div><div><dt>التصنيف</dt><dd>{category}</dd></div><div><dt>فترة الاستحقاق</dt><dd><Period start={row.period_start} end={row.period_end}/></dd></div><div><dt>قيمة الاستحقاق</dt><dd><Money amount={row.amount} currency={row.currency}/></dd></div></dl>;}
function Balances({row}:{row:PayrollRow}){return <dl className="payroll-facts"><div><dt>المصروف</dt><dd><Money amount={row.paid_amount} currency={row.currency}/></dd></div><div><dt>المتبقي للصرف</dt><dd>{row.status==='confirmed'?<Money amount={row.outstanding} currency={row.currency}/>:'مش مستحق للصرف'}</dd></div></dl>;}
/** م٤٦ (عيب QA R-58، ٩ ديسمبر ٢٠٢٦): كارت «مرتباتي» كان `article` مفيهوش لينك و`cursor:auto`، فالموظف مش قادر يفتح استحقاقه.
 *  كارت المدرس بقى **لينك حقيقي** لمسار التفاصيل (`#/payrollOwn/<id>`)، والقايمة الإدارية زي ما هي (زرار «فتح التفاصيل»). */
function Row({row,name,own,onOpen}:{row:PayrollRow;name:string;own:boolean;onOpen?:()=>void}){
  const body=<><header className="payroll-card-heading"><strong>{own?'استحقاق مرتب':name}</strong><StatusBadge tone={PAYROLL_TONES[row.status]}>{statusLabel[row.status]}</StatusBadge></header><Facts row={row} name={name} category={row.category_label??'مش متاح'}/><Balances row={row}/>{onOpen&&<footer><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" ariaLabel={'فتح التفاصيل: '+name+' — '+row.period_start+' إلى '+row.period_end} label={<>فتح التفاصيل</>} onClick={onOpen} /></footer>}</>;
  return <article className="billing-row-card payroll-card" role={onOpen||own?'listitem':undefined}>{own?<a className="payroll-card-link" href={'#/payrollOwn/'+encodeURIComponent(row.payroll_id)} aria-label={'تفاصيل استحقاق '+name+' — من '+row.period_start+' إلى '+row.period_end}>{body}</a>:body}</article>;
}
// م٤: السجل المفتوح مسار (`#/payroll/<id>`، و`#/payrollRead/<id>`، و`#/payrollOwn/<id>`) مش state جوه الشاشة،
// فإعادة التحميل والرابط المباشر بيفتحوا نفس السجل. المحرّر (جديد/مسودة) بيفضل حالة محلية لأنه مش هوية سجل.
export function Payroll({me,mode='manage',record,onOpen,onBack}:{me:Me;mode?:'manage'|'read'|'own';record?:string;onOpen:(id:string)=>void;onBack:()=>void}){
  if(mode==='own'?!canReadOwnPayroll(me):mode==='manage'?!canManagePayroll(me):!canReadPayroll(me))return <Unavailable>الصفحة مش متاحة لحسابك.</Unavailable>;
  return <Screen key={me.user.id+accessKey(me)+mode} me={me} mode={mode} record={record} onOpen={onOpen} onBack={onBack}/>;
}
function Screen({me,mode,record,onOpen,onBack}:{me:Me;mode:'manage'|'read'|'own';record?:string;onOpen:(id:string)=>void;onBack:()=>void}){
  const own=mode==='own',manage=mode==='manage',[cursors,setCursors]=useState<string[]>([]),selected=record??null,[revision,setRevision]=useState(0);
  // 8 ديسمبر 2026: محرر الاستحقاق (جديد أو تعديل مسودة) خطوة جوه الشاشة، فبيدخل الهيستوري —
  // الرجوع بيقفله ويرجّع للسجل، ولو فيه تعديل مش محفوظ بيسأل قبل ما يضيّعه.
  const [formDirty,setFormDirty]=useState(false),rowRef=useRef<PayrollRow|null>(null);
  const {ask,node:dialogNode}=useConfirm();
  const editor=usePanelHistory<string>(()=>{setFormDirty(false);rowRef.current=null;},{isDirty:()=>formDirty,onBlocked:()=>{void askDiscard();}});
  const editing=editor.open===null?undefined:rowRef.current;
  const openEditor=(r:PayrollRow|null)=>{rowRef.current=r;editor.openPanel(r?r.payroll_id:'new');};
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، اللي كتبته في استحقاق المرتب هيتلغي.',confirmLabel:'سيب التعديل'}))editor.closePanel();}
  const teachers=useLoad(!own?'payroll-teachers':null,s=>listTeachers(me,'',s));
  const listing=useLoad(editing===undefined&&!selected?JSON.stringify([mode,cursors,revision]):null,s=>own?listOwnPayroll(me,s,cursors.at(-1)):listPayroll(me,s,cursors.at(-1)));
  const names=data(teachers.resource),heading=useFinanceHeadingFocus(editing!==undefined?'editor':selected?'detail':'list');
  function saved(id:string){editor.closePanel();setRevision(n=>n+1);onOpen(id);}
  function back(){editor.dismiss();setRevision(n=>n+1);onBack();}
  return <section className={'billing-screen payroll-screen payroll-' + mode} dir="rtl">{dialogNode}<PageHeader action={manage&&!selected&&editing===undefined&&data(listing.resource)?<ActionButton shape="legacy" reasonVisible={false} className="primary-action" label={<>+ إضافة استحقاق</>} onClick={()=>openEditor(null)} />:undefined}><p className="billing-intro">{own?'عرض استحقاقاتك المسجلة فقط.':'تسجيل الاستحقاقات يدويًا من غير حساب تلقائي أو صرف.'}</p></PageHeader>
    {editing!==undefined?<Editor key={editor.open} me={me} original={editing} teachers={teachers} onDirtyChange={setFormDirty} onSaved={saved} onBack={()=>{const wasNew=editor.open==='new';editor.closePanel();if(wasNew)back();}}/>:selected?<Detail key={selected} me={me} id={selected} manage={manage} own={own} name={id=>teacherName(names,id)} onEdit={(r)=>openEditor(r)} onBack={back}/>:<Panel variant="billing" ><header className="billing-list-heading"><div><h3 ref={heading} tabIndex={-1}>{own?'استحقاقاتي':'سجل الاستحقاقات'}</h3><p className="hint">كل مبلغ بعملته الأصلية. اعتماد الاستحقاق لا يعني صرفه.</p></div><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>تحديث</>} onClick={()=>{listing.reload();if(!own)teachers.reload();}} /></header><Result resource={listing.resource} reload={listing.reload}>{p=><>{p.totals?.length?<PayrollTotals totals={p.totals}/>:null}{p.rows.length?<div className="payroll-grid" role="list" aria-label="استحقاقات المرتبات">{p.rows.map(r=><Row key={r.payroll_id} row={r} name={own?p.teacher_name??'مش متاح':teacherName(names,r.teacher_id)} own={own} onOpen={own?undefined:()=>onOpen(r.payroll_id)}/>)}</div>:<EmptyState message="مفيش استحقاقات مسجلة في هذه الصفحة."/>}<Pager count={cursors.length} next={p.next_cursor} onBack={()=>setCursors(c=>c.slice(0,-1))} onNext={c=>setCursors(old=>[...old,c])}/></>}</Result></Panel>}{mode==='read'&&<PeriodReport me={me}/>}
  </section>;
}
function initial(r:PayrollRow|null):PayrollDraftInput{const today=cairoToday(new Date());return r?{teacher_id:r.teacher_id,category_code:r.category_code,period_start:r.period_start,period_end:r.period_end,amount:String(BigInt(r.amount)/100n)+'.'+String(BigInt(r.amount)%100n).padStart(2,'0'),currency:r.currency}:{teacher_id:'',category_code:'',period_start:today.slice(0,7)+'-01',period_end:today,amount:'',currency:''};}
function Editor({me,original,teachers,onSaved,onBack,onDirtyChange}:{me:Me;original:PayrollRow|null;teachers:ReturnType<typeof useLoad<Teacher[]>>;onSaved:(id:string)=>void;onBack:()=>void;onDirtyChange?:(dirty:boolean)=>void}){
  const [form,setForm]=useState(()=>initial(original)),[review,setReview]=useState<PayrollFacts|null>(null),[error,setError]=useState(''),[missing,setMissing]=useState(false);
  // 8 ديسمبر 2026: المحرر بيقول للشاشة لو فيه تعديل مش محفوظ، عشان الرجوع يسأل قبل ما يضيّعه.
  useEffect(()=>{onDirtyChange?.(JSON.stringify(form)!==JSON.stringify(initial(original)));},[form,original,onDirtyChange]);
  const attempt=useRef<{payroll:PayrollFacts;idempotency_key:string}|null>(null),mutation=useMutation(),categories=useLoad('payroll-categories',s=>payrollCategories(me,s)),ts=data(teachers.resource),cs=data(categories.resource),busy=mutation.pending||mutation.uncertain;
  const heading=useFinanceHeadingFocus(review?'review':'editor',true);
  const patch=(k:keyof PayrollDraftInput,v:string)=>{setForm(f=>({...f,[k]:v}));setError('');};
  // الخانات والرسايل من العقد (`payroll-fields.ts`). `prepare` بيتنده بس لما كل الخانات سليمة،
  // فمفيش هنا «أول خانة ناقصة» ولا نص رسالة: الملخص والفوكس والعدّاد شغل العقد.
  const fields=useValidatedForm(payrollDraftFields(form),form,()=>prepare());
  function prepare(){if(busy||review||missing)return;
    const f=parsePayrollInput(form);if(!f||!ts?.some(t=>t.id===f.teacher_id)||!cs?.some(c=>c.code===f.category_code)){setError('راجع المدرس والتصنيف والمبلغ والعملة والفترة. مينفعش تسجل تاريخ في المستقبل.');return;}setError('');setReview(f);}
  async function send(){if(!review||mutation.pending||missing)return;
    let request:ReturnType<typeof draftAttempt>|null=null;
    if(!original){try{request=draftAttempt(review,attempt.current);attempt.current=request;}catch{setError(REASON_TEXT.insecure_context);return;}}
    if(mutation.uncertain)mutation.resetAfterReview();
    const result=await mutation.run(s=>original?revisePayrollDraft(me,original,review,s):createPayrollDraft(me,request!,s));
    if(result.status==='success'){onSaved(result.data.payroll_id);return;}
    if(result.status==='error'){if(result.code==='forbidden'||result.code==='not_found')setMissing(true);else setError(result.message);}
    if(result.status==='uncertain')setError(REASON_TEXT.result_uncertain);
  }
  const today=cairoToday(new Date()),teacher=review?teacherName(ts,review.teacher_id):'',category=review?cs?.find(c=>c.code===review.category_code)?.label??'مش متاح':'';
  return <Panel variant="billing" className="payroll-editor" aria-busy={mutation.pending}><h3 ref={!review?heading:undefined} tabIndex={-1}>{original?'تعديل المسودة':'استحقاق جديد'}</h3><p className="hint">إدخال يدوي، وتاريخ الترحيل الطبيعي هو نهاية الفترة بتوقيت القاهرة. لازم نهاية الفترة تكون بعد البداية.</p>
    {missing?<Unavailable>الحفظ مش متاح. ارجع للسجل وحدّث البيانات.</Unavailable>:null}{error&&<ErrorState message={error}/>}
    {review?<div className="payroll-review"><h4 ref={heading} tabIndex={-1}>مراجعة المسودة قبل الحفظ</h4><Facts row={review} name={teacher} category={category}/><p className="hint">حفظ المسودة مبيعملش قيد محاسبي. الاعتماد خطوة مستقلة.</p>{mutation.uncertain&&<Unavailable>نتيجة المحاولة السابقة مش مؤكدة. أعد نفس الطلب بس.</Unavailable>}<div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(mutation.pending||missing) }} label={<>{mutation.uncertain?'إعادة نفس الطلب':'حفظ المسودة'}</>} onClick={()=>void send()} /><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>رجوع للتعديل</>} onClick={()=>{setReview(null);setMissing(false);setError('');}} /></div></div>:<><Result resource={teachers.resource} reload={teachers.reload}>{v=>!v.length?<EmptyState message="مفيش مدرس متاح للاختيار."/>:null}</Result><Result resource={categories.resource} reload={categories.reload}>{v=>!v.length?<EmptyState message="مفيش تصنيف مصروف نشط."/>:null}</Result><form className="payroll-form" onSubmit={fields.onSubmit} noValidate><FormErrorSummary {...fields.summary}/><FormSection disabled={busy||missing||!ts?.length||!cs?.length}><div className="payroll-fields"><SearchSelect label="المدرس" {...fields.field('teacher_id')} value={form.teacher_id} emptyLabel="اختيار المدرس" options={(ts ?? []).map(t => ({ key: t.id, label: t.name + (t.active ? '' : ' (مش نشط)') }))} onChange={v => patch('teacher_id', v)} /><SearchSelect label="تصنيف المصروف" {...fields.field('category_code')} value={form.category_code} emptyLabel="اختيار التصنيف" noResultsLabel="مفيش تصنيف قريب من الاسم ده." options={(cs ?? []).map(c => ({ key: c.code, label: c.number ? c.number + ' ' + c.label : c.label }))} onChange={v => patch('category_code', v)} /><DateField label="بداية الفترة" {...fields.field('period_start')} name={undefined} max={today} value={form.period_start} onChange={v=>patch('period_start',v)}/><DateField label="نهاية الفترة / تاريخ الترحيل" {...fields.field('period_end')} name={undefined} max={today} value={form.period_end} onChange={v=>patch('period_end',v)}/><TextField label="المبلغ" {...fields.field('amount')} inputMode="decimal" dir="ltr" value={form.amount} onChange={v=>patch('amount',v)} placeholder="0.00"/><LabelSelect label="العملة" {...fields.field('currency')} value={form.currency} emptyLabel="اختيار العملة" options={CURRENCIES.map(c => ({ key: c, label: c }))} onChange={v => patch('currency', v)} /></div>{fields.remainingText&&<span className="hint" role="status" data-wahy-form-remaining>{fields.remainingText}</span>}<ActionButton shape="legacy" reasonVisible={false} type="submit" className="primary-action" label={<>مراجعة المسودة</>} /></FormSection></form></>}
    <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>العودة</>} onClick={onBack} /></Panel>;
}
function Block({detail}:{detail:PayrollDetail}){const b=detail.confirmation_block;return b?<div className="screen-error" role="alert">{b.kind==='closed_period'?<p>الفترة المحاسبية مقفولة. مينفعش تعتمد الاستحقاق دلوقتي. الترحيل المؤجل مش متاح في الشاشة دي.</p>:<p>الفترة متداخلة مع استحقاق معتمد لنفس المدرس: <Period start={b.period_start} end={b.period_end}/>. راجع الفترة قبل الاعتماد.</p>}</div>:null;}
function Detail({me,id,manage,name,onEdit,onBack,own}:{me:Me;id:string;manage:boolean;own:boolean;name:(id:string)=>string;onEdit:(r:PayrollRow)=>void;onBack:()=>void}){
  // م٤٦: المدرس بيقرا استحقاقه من مسار own (صلاحية المدرس نفسه)، مش من مسار الإدارة.
  const resource=useLoad(id,s=>own?ownPayrollDetail(me,id,s):payrollDetail(me,id,s)),mutation=useMutation(),[review,setReview]=useState<{detail:PayrollDetail;kind:'confirm'|'cancel'|'void';reason:CancelReason|VoidReason|''}|null>(null),[error,setError]=useState(''),[missing,setMissing]=useState(false);
  const busy=mutation.pending||mutation.uncertain,heading=useFinanceHeadingFocus(review?.kind??'detail',true);
  async function send(){if(!review||mutation.pending||missing||(review.kind==='cancel'||review.kind==='void')&&!review.reason)return;const a=review;if(mutation.uncertain)mutation.resetAfterReview();
    const result=await mutation.run(s=>a.kind==='confirm'?confirmPayrollDraft(me,a.detail,s):a.kind==='cancel'?cancelPayrollDraft(me,a.detail.row,a.reason as CancelReason,s):voidPayrollDraft(me,a.detail.row,a.reason as VoidReason,s));
    if(result.status==='success'){setReview(null);setError('');resource.reload();return;}
    if(result.status==='error'){setReview(null);if(result.code==='forbidden'||result.code==='not_found')setMissing(true);else{setError(result.message);resource.reload();}}
    if(result.status==='uncertain')setError(REASON_TEXT.result_uncertain);
  }
  return <Panel variant="billing" className="payroll-detail" aria-busy={mutation.pending}><header className="billing-list-heading"><h3 ref={!review?heading:undefined} tabIndex={-1}>تفاصيل الاستحقاق</h3><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>العودة للسجل</>} onClick={onBack} /></header>{error&&<ErrorState message={error}/>}
    {missing?<Unavailable retry={()=>{setMissing(false);resource.reload();}}/>:review?<div className="payroll-review"><h4 ref={heading} tabIndex={-1}>{review.kind==='confirm'?'تأكيد اعتماد الاستحقاق':review.kind==='cancel'?'تأكيد إلغاء المسودة':'تأكيد عكس اعتماد الاستحقاق'}</h4><Facts row={review.detail.row} name={name(review.detail.row.teacher_id)} category={review.detail.row.category_label??'مش متاح'}/>
      {review.kind==='confirm'?<><p>هيتسجل استحقاق مالي بنفس المبلغ والعملة في تاريخ نهاية الفترة، من غير صرف نقدي. الاستحقاق مينفعش يتعدل بعد الاعتماد.</p>{mutation.uncertain&&<Unavailable>نتيجة الطلب السابق مش مؤكدة. أعد نفس الطلب بس.</Unavailable>}<div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !mutation.pending }} label={<>{mutation.uncertain?'إعادة نفس الطلب':'اعتماد الاستحقاق'}</>} onClick={()=>void send()} /><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !busy }} label={<>رجوع</>} onClick={()=>setReview(null)} /></div></>:<ReasonForm kind={review.kind} reason={review.reason} busy={busy} uncertain={mutation.uncertain} onChange={v=>setReview(r=>r?{...r,reason:v as CancelReason|VoidReason}:r)} onConfirm={()=>void send()} onBack={()=>setReview(null)} />}</div>:<Result resource={resource.resource} reload={resource.reload}>{d=><><Row row={d.row} name={name(d.row.teacher_id)} own={false}/><p>تاريخ الترحيل: {d.row.posting_date?<bdi dir="ltr">{d.row.posting_date}</bdi>:'مش متاح'}</p><Block detail={d}/>{manage&&d.row.status==='draft'?<>{!validPayrollPeriod(d.row.period_start,d.row.period_end)&&<ErrorState message={PAYROLL_PERIOD_ERROR}/>}<div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(!validPayrollPeriod(d.row.period_start,d.row.period_end)||d.confirmation_block!==null||d.row.period_end>cairoToday(new Date())) }} label={<>مراجعة الاعتماد</>} onClick={()=>setReview({detail:d,kind:'confirm',reason:''})} /><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>تعديل المسودة</>} onClick={()=>onEdit(d.row)} /><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>إلغاء المسودة</>} onClick={()=>setReview({detail:d,kind:'cancel',reason:''})} /></div></>:manage&&d.row.status==='confirmed'?<>{d.row.outstanding!==null&&d.row.outstanding>0?<PayForm me={me} row={d.row} onDone={resource.reload}/>:null}<div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(!canVoidPayroll(me)) }} title={canVoidPayroll(me)?undefined:'عكس الاعتماد مسموح للمالك فقط.'} label={<>مراجعة عكس الاعتماد</>} onClick={()=>setReview({detail:d,kind:'void',reason:''})} /></div>{!canVoidPayroll(me)&&<p className="hint" role="note">عكس الاعتماد مسموح للمالك فقط. الأدمن بيسجّل الصرف ويعدّل المسودات.</p>}</>:<p className="hint">السجل للقراءة فقط.</p>}</>}</Result>}
  </Panel>;
}
/** سبب الإلغاء/العكس على عقد الحقول: قايمة واحدة إجبارية، والزرار شغّال وبيقول الناقص. */
function ReasonForm({kind,reason,busy,uncertain,onChange,onConfirm,onBack}:{kind:'cancel'|'void';reason:CancelReason|VoidReason|'';busy:boolean;uncertain:boolean;onChange:(v:string)=>void;onConfirm:()=>void;onBack:()=>void}){
  const draft={reason:reason as string},spec=payrollReasonField(kind);
  const form=useValidatedForm([spec],draft,()=>onConfirm());
  const options=kind==='cancel'?cancelReasons:voidReasons;
  return <form className="payroll-reason" onSubmit={form.onSubmit} noValidate><FormErrorSummary {...form.summary}/>
    {kind==='void'&&<p>العكس بيسجّل قيد عكسي كامل في دفتر الحسابات وبيحوّل الاستحقاق لحالة «معكوس». مينفعش تعكسه لو فيه أي صرف مسجّل.</p>}
    <LabelSelect {...form.field('reason')} label={spec.label} disabled={busy} value={draft.reason} emptyLabel="اختيار السبب" options={options.map(([v,l])=>({key:v,label:l}))} onChange={v=>onChange(v)} />
    {uncertain&&<Unavailable>نتيجة الطلب السابق مش مؤكدة. أعد نفس الطلب بس.</Unavailable>}
    <div className="screen-actions">{form.remainingText&&<span className="hint" role="status" data-wahy-form-remaining>{form.remainingText}</span>}
      <ActionButton shape="legacy" reasonVisible={false} type="submit" className="primary-action" action={{visible:true,allowed:!busy}} label={<>{uncertain?'إعادة نفس الطلب':kind==='cancel'?'إلغاء المسودة':'عكس الاعتماد'}</>} />
      <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{visible:true,allowed:!busy}} label={<>رجوع</>} onClick={onBack} /></div></form>;
}
/** م230/F2: تقرير الفترة — تاريخ الترحيل المحاسبي بعملة صريحة، ومجموع لكل تصنيف. قراءة بس. */
function PeriodReport({me}:{me:Me}){
  const today=cairoToday(new Date()),[start,setStart]=useState(today.slice(0,7)+'-01'),[end,setEnd]=useState(today),[currency,setCurrency]=useState('EGP'),[report,setReport]=useState<PayrollPeriodReport|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  // تقرير الفترة كمان على العقد: الخانات بتتحقق زي أي فورم، والزرار شغّال.
  const draft={period_start:start,period_end:end,currency};
  const form=useValidatedForm(payrollReportFields(draft),draft,()=>load());
  async function load(){if(busy)return;setBusy(true);setError('');try{setReport(await payrollPeriodReport(me,{period_start:start,period_end:end,currency},new AbortController().signal));}catch{setError('مش قادرين نطلع تقرير الفترة دي. اتأكد إن التاريخ صح وإن العملة من ضمن عملات الحساب، وبعدها جرّب تاني.');}finally{setBusy(false);}}
  return <Panel variant="billing" className="payroll-period" aria-busy={busy}><h3>تقرير الفترة</h3><p className="hint">المجموع بيتحسب على تاريخ الترحيل المحاسبي، مش على تاريخ الخدمة. الاعتماد بيضيف، والعكس بيطرح.</p>
    <form className="payroll-form" onSubmit={form.onSubmit} noValidate><FormErrorSummary {...form.summary}/><FormSection disabled={busy}><div className="payroll-fields"><DateField {...form.field('period_start')} name={undefined} label="من" value={start} onChange={setStart}/><DateField {...form.field('period_end')} name={undefined} label="إلى" value={end} onChange={setEnd}/><LabelSelect {...form.field('currency')} label="العملة" allowEmpty={false} value={currency} options={CURRENCIES.map(c=>({key:c,label:c}))} onChange={setCurrency} /></div>{form.remainingText&&<span className="hint" role="status" data-wahy-form-remaining>{form.remainingText}</span>}<ActionButton shape="legacy" reasonVisible={false} type="submit" className="billing-secondary" label={<>عرض التقرير</>} /></FormSection></form>
    {error&&<ErrorState message={error}/>}
    {report&&<><dl className="payroll-facts"><div><dt>إجمالي المستحق</dt><dd><Money amount={report.recognized_amount} currency={report.currency}/></dd></div><div><dt>إجمالي المصروف</dt><dd><Money amount={report.paid_amount} currency={report.currency}/></dd></div></dl>{report.categories.length?<ListView label="حسب التصنيف" rows={report.categories} rowKey={c=>c.category_code} tableAdapter={CategoryTable} columns={[
      {key:'category',label:'التصنيف',render:c=><>{c.category_label}</>},
      {key:'recognized',label:'المستحق',render:c=><Money amount={c.recognized_amount} currency={report.currency}/>},
      {key:'paid',label:'المصروف',render:c=><Money amount={c.paid_amount} currency={report.currency}/>}]}/>:<EmptyState message="مفيش حركات مرتبات مرحّلة في الفترة دي."/>}</>}
  </Panel>;
}
/** Slice D (Ahmed, 29 Nov 2026): the administration records each salary payment by hand. The system never transfers money. */
function PayForm({me,row,onDone}:{me:Me;row:PayrollRow;onDone:()=>void}){
  // قرار أحمد ٩ ديسمبر ٢٠٢٦: خانة المبلغ بتيجي متعبّية بالمتتبقي — الرقم متاح للموظف أصلًا،
  // فمفيش سبب يكتبه. **قيمة مبدئية مش مقفولة**: يقدر يغيّرها لو بيدفع جزء.
  const initialAmount=(n:number|null)=>{if(n===null)return '';const b=BigInt(n);return String(b/100n)+'.'+String(b%100n).padStart(2,'0');};
  const today=cairoToday(new Date()),[amount,setAmount]=useState(()=>initialAmount(row.outstanding)),[day,setDay]=useState(today),[error,setError]=useState(''),[ok,setOk]=useState(false),mutation=useMutation(),key=useRef<string|null>(null);
  // الخانات والرسايل من العقد (`payroll-fields.ts`): المبلغ مش أكبر من المتبقي، والتاريخ في نطاقه.
  const draft={amount,paid_on:day};
  const form=useValidatedForm(payrollPayFields(draft,row),draft,()=>submit());
  const minor=parsePaymentAmount(amount);
  async function submit(){if(mutation.pending)return;setError('');setOk(false);
    if(!mutation.uncertain||!key.current)key.current=crypto.randomUUID();else mutation.resetAfterReview();
    const r=await mutation.run(s=>recordPayrollPaymentDraft(me,row,minor!,day,key.current!,s));
    if(r.status==='success'){key.current=null;setAmount('');setOk(true);onDone();return;}
    if(r.status==='error')setError(r.message);if(r.status==='uncertain')setError(REASON_TEXT.result_uncertain);
  }
  return <form className="billing-form payroll-pay" aria-label="تسجيل صرف المرتب" onSubmit={form.onSubmit} noValidate><FormSection disabled={mutation.pending} legend="تسجيل صرف"><FormErrorSummary {...form.summary}/>
    <p className="hint">سجّل المبلغ اللي اتصرف فعلًا للمدرس. السيستم مبيحولش فلوس. المتبقي: <Money amount={row.outstanding} currency={row.currency}/></p>
    {error&&<ErrorState message={error}/>}{ok&&<p role="status">اتسجل الصرف.</p>}
    <div className="payroll-fields"><TextField {...form.field('amount')} label={`المبلغ (${row.currency})`} inputMode="decimal" dir="ltr" value={amount} disabled={mutation.uncertain} onChange={v=>{setAmount(v);setOk(false);}} placeholder="0.00"/><DateField {...form.field('paid_on')} name={undefined} label="تاريخ الصرف" max={today} min={row.posting_date??undefined} value={day} disabled={mutation.uncertain} onChange={setDay}/></div>
    {form.remainingText&&<span className="hint" role="status" data-wahy-form-remaining>{form.remainingText}</span>}<ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !mutation.pending }} type="submit" className="primary-action" label={<>{mutation.uncertain?'إعادة نفس الطلب':'حفظ'}</>} /></FormSection></form>;
}
