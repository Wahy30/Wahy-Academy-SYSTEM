import { ActionButton, LOCAL_ACTION, ScreenContainer, ViewContainer, DateField, LabelSelect, EmptyState, LoadingState, PageHeader, ErrorState, FormSection, useToolbar } from '../../../../web/ui';
import { ListView } from '../../../../web/list/ListView';
import { DisabledReason, reasonAttrs } from '../../../../web/ui/disabled-reason';
import '../billing.css';
import { useEffect,useId,useRef,useState } from 'react';
import { FormViewLayout, FormSheet, FormGrid, FormField, FormStatusbar, CheckField, TextField } from '../../../../web/form';
import { useDebouncedValue } from '../../../../web/search';
import { RETRY_LABEL, registeredText } from '../../../../shared/error-text';
import { useFinanceHeadingFocus } from '../useFinanceHeadingFocus';
import { accessKey,canOpenPage } from '../../../../web/access';
import type { Me } from '../../../../web/api';
import type { ApiErrorCode } from '../../../../contracts/api';
import { useResource } from '../../../../web/useResource';
import { useOptionalRead } from '../../../../web/use-optional-read';
import { formatInstant } from '../../../../web/format';
import { arabicDateText } from '../../../../shared/arabic';
import { api } from '../../../../web/api';
import { loadAcademy } from './academy';
import { useMutation,type MutationResult } from '../../../../web/useMutation';
import { policy,families,familyData,saveDraft,readDraft,reviseDraft,cancelDraft,confirmDraft,InvoiceConfirmValidation,invoiceConflictMessage,CREATE_CONFLICT,RECORD_CONFLICT } from './client';
import { currentPeriod,defaultDueDate,todayDate,dueBeforeIssue,decimalMinor,decimalText,overlaps,percent,preview,sameFacts,dateProblem,dueBounds,confirmationProblem } from './validation';
import { InvoicePreview } from './InvoicePreview';
import { InvoiceReceipt } from './InvoiceReceipt';
import { siblingLineDiscounts } from '../../../../shared/sibling-discount';
import type { Discount,DraftInput,DraftView,Facts,FamilyData,InvoiceSubscription,LineEdit,Policy,Reason } from './types';
import { loadLocalDraft,storeLocalDraft,dropLocalDraft } from '../../../../web/local-drafts';
import { parseHash,toHash } from '../../../../web/hash-route';
import { Chatter,canReadChatter } from '../../../chatter/ui/Chatter';
function Unavailable({retry,onBack}:{retry?:()=>void;onBack?:()=>void}){return <div className="invoice-state invoice-unavailable" role="alert"><h3>خدمة إصدار الفواتير مش متاحة</h3><p>{registeredText('invoice_unavailable')}</p><div className="invoice-actions">{retry&&<ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>{RETRY_LABEL}</>} onClick={retry} />}{onBack&&<ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>اختيار أسرة أخرى</>} onClick={onBack} />}</div></div>;}
const reasons:Record<Reason,string>={correction:'تصحيح',duplicate:'فاتورة مكررة',service_cancelled:'إلغاء الخدمة',other:'سبب تاني'};
// QA 5 ديسمبر (P2): الرسالة كانت بتقول «اتلغت من مكان تاني» في حالات عادية (مثلاً بعد الإرجاع لمسودة). كل حالة ليها كلامها: إيه حصل + أعمل إيه.
function deadDraftMessage(status?:string){switch(status){case 'cancelled':return 'المسودة دي اتلغت، فمفيش حاجة قابلة للتعديل هنا. لو محتاج، ابدأ مسودة جديدة.';case 'returned':return 'الفاتورة دي اترجعت لمسودة (اتعمل لها قيد عكسي)، فمش بتتعدل من الشاشة دي. راجع الفواتير وابدأ مسودة جديدة لو محتاج تعديل.';case 'superseded':return 'المسودة دي اتحل محلها إصدار أحدث، فمش بتتعدل من هنا. افتح الإصدار الأحدث.';case 'voided':return 'الفاتورة دي ملغاة، فمش بتتعدل من هنا.';default:return 'المسودة دي مبقاش فيها مسودة قابلة للتعديل. فتحنالك فورم جديد.';}}
/** أكواد معناها «الخدمة نفسها واقفة/مش متاحة ليك» — دي بس اللي بتروح تنبيه `Unavailable`.
 *  `not_found` مش منهم: «السجل مش موجود» حاجة تانية خالص، وبيتقال بنص السجل في `ErrorState`. */
export const UNAVAILABLE_CODES: readonly ApiErrorCode[] = ['forbidden','csrf','unauthorized','internal'];
function ReadFailure({code,message,retry,onBack}:{code:ApiErrorCode;message:string;retry:()=>void;onBack?:()=>void}){return UNAVAILABLE_CODES.includes(code)?<Unavailable retry={retry} onBack={onBack}/>:code==='conflict'?<><ErrorState code="invoice_policy_conflict" detail={message} retry={retry}/>{onBack&&<ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>اختيار أسرة أخرى</>} onClick={onBack} />}</>:<><ErrorState code={code} detail={message} retry={retry}/>{onBack&&<ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>اختيار أسرة أخرى</>} onClick={onBack} />}</>;}
function InvoiceSteps({step}:{step:1|2|3}){return <FormStatusbar states={['1 الأسرة','2 إعداد ومعاينة','3 تأكيد وإصدار'].map((label,i)=>({key:String(i+1),label}))} activeKey={String(step)} statusLabel="خطوات إصدار الفاتورة" actionsLabel="إجراءات إصدار الفاتورة"/>;}
function ReasonSelect({value,onChange}:{value:Reason|'';onChange:(v:Reason|'')=>void}){return <LabelSelect label="سبب التعديل أو الإلغاء" value={value} emptyLabel="اختار السبب" options={Object.entries(reasons).map(([k,v])=>({key:k,label:v}))} onChange={v=>onChange(v as Reason|'')} />;}
function DiscountFields({label,mode,value,onMode,onValue,context}:{label:string;mode:Discount['mode'];value:string;onMode:(v:Discount['mode'])=>void;onValue:(v:string)=>void;context?:string}){
  const fieldId=useId();
  const valueLabel=(mode==='bps'?'نسبة ':'مبلغ ')+label+(mode==='bps'?' (%)':'');
  return <FormGrid items={[{key:'mode',span:context?undefined:6,content:<FormField label={'نوع '+label} htmlFor={fieldId+'-mode'}><LabelSelect bare id={fieldId+'-mode'} label={'نوع '+label} ariaLabel={context?'نوع '+label+'، '+context:undefined} value={mode} allowEmpty={false} options={[{key:'amount',label:'مبلغ'},{key:'bps',label:'نسبة مئوية'}]} onChange={v=>onMode(v as Discount['mode'])} /></FormField>},{key:'value',span:context?undefined:6,content:<TextField label={valueLabel} id={fieldId+'-value'} ariaLabel={context?valueLabel+'، '+context:undefined} dir="ltr" inputMode="decimal" value={value} onChange={onValue}/>}]}/>;
}
export function IssueInvoice({me,initialFamilyId,initialDraftId,onIssued}:{me:Me;initialFamilyId?:string;initialDraftId?:string;onIssued?:(invoiceId:string)=>void}){if(!canOpenPage(me,'issueInvoice'))return <Unavailable/>;return <Screen key={JSON.stringify([me.user.id,accessKey(me)])} me={me} initialFamilyId={initialFamilyId} initialDraftId={initialDraftId} onIssued={onIssued}/>;}
// initialFamilyId: لينك «تعديل المسودة» من قائمة الفواتير بيفتح المحرر على الأسرة مباشرة من غير اختيار (طلب أحمد 2:20 ص)
function Screen({me,initialFamilyId,initialDraftId,onIssued}:{me:Me;initialFamilyId?:string;initialDraftId?:string;onIssued?:(invoiceId:string)=>void}){
  // قرار المالك 5 ديسمبر: **مفيش استرجاع تلقائي لآخر أسرة**. الشاشة بتبدأ دايمًا باختيار الأسرة،
  // عشان ما تتفتحش فاتورة على أسرة اتاختارت قبل كده بالغلط. المسودة المحلية لسه بتتحفظ لكل (مستخدم + أسرة)
  // وبترجع لما الأسرة نفسها تتاختار تاني.
  const p=useResource('invoice-policy',s=>policy(me,s)),[family,setFamily]=useState<string|null>(()=>initialFamilyId??null),picked=useRef(false);
  const pick=(id:string)=>{picked.current=true;setFamily(id);};
  const unpick=()=>{setFamily(null);window.history.replaceState(window.history.state,'','#/issueInvoice');};
  // initialDraftId: لينك «تعديل المسودة» بيحمّل مسودة محددة من الخادم بقيمها (Gemini 121) — والعنوان بيقول إنك بتعدّل مسودة قائمة مش فاتورة جديدة
  return <ScreenContainer className="invoice-screen" width="wide"><ViewContainer view="form" dir="rtl"><PageHeader><p>{initialDraftId?'مسودة قائمة بقيمها المحفوظة في النظام. التأكيد والإصدار من مراجعة المسودة بعد الحفظ.':'فاتورة مبيعات للأسرة عن اشتراكات محددة. مفيش تسجيل دفعة من الشاشة دي.'}</p></PageHeader>
    {p.resource.status==='error'?<ReadFailure code={p.resource.code} message={p.resource.message} retry={p.reload}/>:p.resource.status!=='ready'?<div className="invoice-state"><LoadingState/></div>:family?<FamilyScreen key={family+':'+(initialDraftId??'')} me={me} id={family} draftId={initialDraftId} policy={p.resource.data} back={unpick} onIssued={onIssued}/>:<FormViewLayout record statusbar={<InvoiceSteps step={1}/>}><FormSheet><FamilyPicker me={me} restoreFocus={picked.current} onPick={pick}/></FormSheet></FormViewLayout>}
  </ViewContainer></ScreenContainer>;
}
function FamilyPicker({me,onPick,restoreFocus}:{me:Me;onPick:(id:string)=>void;restoreFocus:boolean}){
  // كل صفحة بتعرف بدايتها من عدد صفوف اللي قبلها — مفيش حجم صفحة مخترع ولا أرقام مش حقيقية في الترقيم.
  const [pages,setPages]=useState<{cursor:string|null;from:number}[]>([{cursor:null,from:1}]),[search,setSearch]=useState('');
  // بحث الاسم بالكومبوننت المشترك وعلى السيرفر على كل الأسر.
  const query=useDebouncedValue(search.trim());
  useEffect(()=>{setPages([{cursor:null,from:1}]);},[query]);
  const cursor=pages.at(-1)!.cursor;
  const r=useResource(JSON.stringify([cursor,query]),s=>families(me,s,cursor??undefined,query));
  const heading=useFinanceHeadingFocus('family-picker',restoreFocus);
  const rows=r.resource.status==='ready'?r.resource.data.rows:[],next=r.resource.status==='ready'?r.resource.data.next:null,from=pages.at(-1)!.from;
  // ٩ ديسمبر ٢٠٢٦ (طلب أحمد): البحث والترقيم في شريط التحكم المشترك — الشاشة ما بترسمش ترقيم ولا بحث بنفسها.
  useToolbar({
    search:{label:'بحث بالاسم',value:search,onChange:setSearch,placeholder:'اكتب اسم الأسرة'},
    pager:{from,to:from+Math.max(rows.length-1,0),canPrev:pages.length>1,canNext:!!next,onPrev:()=>setPages(p=>p.slice(0,-1)),onNext:()=>{if(next)setPages(p=>[...p,{cursor:next,from:from+rows.length}]);}},
  },'family-picker:'+JSON.stringify([pages.length,query,r.resource.status,rows.length,next??null]));
  return <section className="wahy-form-content"><h3 ref={heading} tabIndex={-1}>1 · اختيار الأسرة</h3>
    {r.resource.status==='error'?<ReadFailure code={r.resource.code} message={r.resource.message} retry={r.reload}/>:r.resource.status!=='ready'?<LoadingState/>:
      <ListView label="الأسر" rows={rows} rowKey={f=>f.id} tableLayout="responsive" tableRowLabel={f=>'اختيار الأسرة، '+(f.name??'أسرة بدون اسم')} onRowClick={f=>onPick(f.id)} empty={<EmptyState message={query?'مفيش أسر مطابقة للبحث.':'مفيش أسر في الصفحة دي.'}/>} columns={[{key:'name',label:'الأسرة',grow:true,rowHeader:true,render:f=><strong title={f.id}>{f.name??'أسرة بدون اسم'}</strong>}]} />}
  </section>;
}
function FamilyScreen({me,id,draftId,policy:p,back,onIssued}:{me:Me;id:string;draftId?:string;policy:Policy;back:()=>void;onIssued?:(invoiceId:string)=>void}){
  const r=useResource(id,s=>familyData(me,id,s)),d=useResource(draftId??null,s=>readDraft(me,draftId!,s));
  if(r.resource.status==='error')return <ReadFailure code={r.resource.code} message={r.resource.message} retry={r.reload} onBack={back}/>;
  if(r.resource.status!=='ready')return <div className="invoice-state"><LoadingState/></div>;
  if(draftId){
    if(d.resource.status==='error')return <ReadFailure code={d.resource.code} message={d.resource.message} retry={d.reload} onBack={back}/>;
    if(d.resource.status!=='ready')return <div className="invoice-state"><LoadingState/></div>;
    const draft=d.resource.data;
    if(draft.family_id!==id)return <section className="invoice-state" role="alert"><h4>المسودة دي مش للأسرة دي</h4><p>الرابط ده بتاع مسودة لأسرة تانية. الإصدار موقوف. افتح المسودة من قائمة الفواتير.</p><ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>اختيار أسرة أخرى</>} onClick={back} /></section>; // Gemini 16/ChatGPT 11: من غير المطابقة دي جهاز تاني كان ممكن يفتح شاشة إصدار على مسودة غلط
    if(draft.status!=='draft')return <section className="invoice-state" role="alert"><h4>المسودة ما بقتش متاحة</h4><p>المسودة دي اتقفلت أو اتأكدت من مكان آخر. ممنوع تعديلها من هنا.</p><ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>اختيار أسرة أخرى</>} onClick={back} /></section>;
    return <Editor me={me} data={r.resource.data} policy={p} back={back} fromDraft={draft} onIssued={onIssued}/>;
  }
  return <Editor me={me} data={r.resource.data} policy={p} back={back} onIssued={onIssued}/>;
}
type Review={input:DraftInput;facts:Facts};
type Saved={id:string;facts:Facts};
type LocalInvoiceDraft={v:1;at:string;period:{start:string;end:string};due:string;invoiceDate?:string;edits:Record<string,LineEdit>;mode:Discount['mode'];discount:string;saved:Saved|null;editing:boolean};
const isLineEdit=(x:unknown):x is LineEdit=>!!x&&typeof x==='object'&&typeof (x as LineEdit).amount==='string'&&((x as LineEdit).source==='subscription'||(x as LineEdit).source==='manual')&&((x as LineEdit).discountMode==='amount'||(x as LineEdit).discountMode==='bps')&&typeof (x as LineEdit).discountValue==='string';
/** تحقق شكل المسودة (M9/D13): أي حقل اتغير طرازه بعد ديبلوي ← المسودة تتساقط كلها بأمان بدل ما الفورم يكسر على حقول ناقصة. */
const validInvoiceDraft=(x:unknown):boolean=>{const d=x as LocalInvoiceDraft;return !!d&&typeof d==='object'
  &&!!d.period&&typeof d.period==='object'&&typeof d.period.start==='string'&&typeof d.period.end==='string'
  &&typeof d.due==='string'&&(d.invoiceDate===undefined||typeof d.invoiceDate==='string')&&!!d.edits&&typeof d.edits==='object'&&!Array.isArray(d.edits)&&Object.values(d.edits).every(isLineEdit)
  &&(d.mode==='amount'||d.mode==='bps')&&typeof d.discount==='string'
  &&(d.saved===null||(!!d.saved&&typeof d.saved==='object'&&typeof d.saved.id==='string'&&!!d.saved.facts&&typeof d.saved.facts==='object'))
  &&typeof d.editing==='boolean';};
/** قيم محرر التعديل من مسودة الخادم (Gemini 121): الفترة والاستحقاق والخصم الإضافي وبنود المسودة نفسها — مش افتراضيات فاتورة جديدة. الخصومات بتتعرض زي ما اتحفظت (auto:false) ومفيش إعادة حساب أخوات تلقائية تغطي عليها. */
function editsFromDraft(draft:DraftView,data:FamilyData):Record<string,LineEdit>{
  const out:Record<string,LineEdit>={};
  for(const l of draft.lines){const sub=data.subscriptions.find(s=>s.id===l.subscription_id);out[l.subscription_id]={amount:decimalText(l.amount),source:sub&&sub.agreedAmount===l.amount?'subscription':'manual',discountMode:l.discount_mode,discountValue:decimalText(l.discount_value),auto:false};}
  return out;
}
function Editor({me,data,policy:p,back,fromDraft,onIssued}:{me:Me;data:FamilyData;policy:Policy;back:()=>void;fromDraft?:DraftView;onIssued?:(invoiceId:string)=>void}){
  const fieldId=useId();
  const draftKey='wahy.draft.issueInvoice.'+me.user.id+'.'+data.family.id; // مسودة محلية لكل مستخدم + لكل أسرة (تسجيل = فاتورة جديدة للأسرة)
  const boot=useRef<LocalInvoiceDraft|null|undefined>(undefined);
  // QA 5 ديسمبر (ك8): تعديل مسودة محفوظة كان بيضيع بعد الريفريش — كان تحميل المسودة المحلية متوقف خالص لما فيه fromDraft.
  // القاعدة الجديدة: لو المسودة المحلية بتاعة نفس مسودة الخادم (نفس الـid) تعديلات الجهاز بتكسب وتظهر مع تنبيه الاستعادة؛ ولو بتاعة مسودة تانية قيم الخادم بتكسب. المسودة المحلية 24 ساعة بس (سعر الاشتراك ممكن يتغير).
  if(boot.current===undefined){const local=loadLocalDraft<LocalInvoiceDraft>(draftKey,validInvoiceDraft,24*60*60*1000);boot.current=!fromDraft?local:(local&&local.saved?.id===fromDraft.id?local:null);}
  const restored=boot.current;
  const initialDue=restored?.due??(fromDraft?fromDraft.due_date:defaultDueDate(p.payment_terms_days??0)),initialInvoiceDate=restored?.invoiceDate??(fromDraft?fromDraft.invoice_date??todayDate():todayDate());
  const [period,setPeriod]=useState(()=>restored?.period??(fromDraft?{start:fromDraft.period_start,end:fromDraft.period_end}:currentPeriod())),[due,setDue]=useState(()=>initialDue),[invoiceDate,setInvoiceDate]=useState(()=>initialInvoiceDate),[edits,setEdits]=useState<Record<string,LineEdit>>(()=>restored?.edits??(fromDraft?editsFromDraft(fromDraft,data):{})),[mode,setMode]=useState<Discount['mode']>(()=>restored?.mode??(fromDraft?fromDraft.discount_mode:'amount')),[discount,setDiscount]=useState(()=>restored?.discount??(fromDraft?decimalText(fromDraft.discount_value):'0')),[reason,setReason]=useState<Reason|''>(''),[review,setReview]=useState<Review|null>(null),[saved,setSaved]=useState<Saved|null>(()=>restored?.saved??(fromDraft?{id:fromDraft.id,facts:fromDraft}:null)),[editing,setEditing]=useState(()=>restored?.editing??true),[receipt,setReceipt]=useState<string|null>(null),[cancelled,setCancelled]=useState(false),[message,setMessage]=useState<string|null>(null),[unavailable,setUnavailable]=useState(false);
  const [dirty,setDirty]=useState(false),[restoredAt,setRestoredAt]=useState<string|null>(()=>restored?.at??null),[issuedElsewhere,setIssuedElsewhere]=useState<string|null>(null);
  useEffect(()=>{if((dirty||restoredAt!==null)&&!receipt&&!cancelled&&!issuedElsewhere)storeLocalDraft(draftKey,{v:1,at:new Date().toISOString(),period,due,invoiceDate,edits,mode,discount,saved,editing});},[dirty,restoredAt,issuedElsewhere,draftKey,period,due,invoiceDate,edits,mode,discount,saved,editing,receipt,cancelled]); // M1: فتح فورم جديد مبيخزنش قبل أول تعديل (الفترة الافتراضية مترجعش قديمة)؛ لكن مسودة مستعادة بتتكتب مع كل تغيير حالة — وإلا حفظ مسودة على الخادم بعد استعادة مكانش بيتسجل محليًا وبيخلق مسودة تانية بعد التحديث (A2)
  function discardRestored(){dropLocalDraft(draftKey);setPeriod(currentPeriod());setDue(defaultDueDate(p.payment_terms_days??0));setInvoiceDate(todayDate());setEdits({});setMode('amount');setDiscount('0');setSaved(null);setEditing(true);setReview(null);setReason('');setDirty(false);setRestoredAt(null);}
  const attempt=useRef<{key:string;review:Review}|null>(null),[createConflict,setCreateConflict]=useState(false);
  const mutation=useMutation(),busy=mutation.pending||mutation.uncertain,read=useResource(saved?.id??null,s=>readDraft(me,saved!.id,s)),remote=read.resource.status==='ready'?read.resource.data:null,matched=!!(saved&&remote&&sameFacts(saved.facts,remote)),issued=receipt??(matched&&remote?.status==='confirmed'?remote.invoice_id:null);
  useEffect(()=>{ // M2: مسودة الخادم اتلغت/اتأكدت/اتحذفت من مكان تاني ← رجوع لفورم نضيف مع إعلام، مش شاشة عالقة على مُعرّف ميت
    if(!saved||receipt)return;const st=read.resource; // receipt: تأكيدنا إحنا — الشاشة بتعرض الإيصال، ممنوع نلمس الحالة (A1c)
    if(st.status==='ready'&&remote&&remote.status==='confirmed'&&!matched){ // اتأكدت من مكان/شخص تاني: ممنوع فورم فاضي لنفس الأسرة (خطر فاتورة مكررة) — شاشة نهائية بتقول إنها اتصدرت (A1a)
      dropLocalDraft(draftKey);setIssuedElsewhere(remote.invoice_id);setDirty(false);setRestoredAt(null);return;
    }
    const dead=(st.status==='error'&&(st.code==='not_found'||st.code==='validation'))||(st.status==='ready'&&remote&&remote.status!=='draft'&&remote.status!=='confirmed'); // validation: المُعرّف نفسه ميت. forbidden مش موت: تغيير صلاحية ميمسحش شغل المستخدم — بيظهر خطأ القراءة والمسودة بتفضل (A1d)
    if(!dead)return;
    dropLocalDraft(draftKey);setSaved(null);setEditing(true);setReview(null);setReason('');setMessage(deadDraftMessage(remote?.status));setDirty(false);setRestoredAt(null);
  },[read.resource,remote,matched,saved,draftKey,receipt]);
  const confirmProblem=remote?.status==='draft'?confirmationProblem(remote,p):null;
  const heading=useFinanceHeadingFocus(issued?'issued':cancelled?'cancelled':editing?review?'preview':'edit':'saved',true);
  const chosen=data.subscriptions.filter(s=>Object.hasOwn(edits,s.id)),currency=chosen[0]?.currency??null,eligible=(s:InvoiceSubscription)=>overlaps(s.start,s.end,period.start,period.end),locked=busy||unavailable||createConflict;
  const siblingRecomputed=useRef(false); // A3: خصم الأخوات التلقائي بيتعاد حسابه بعد الاستعادة أول ما السياسة والبيانات توصل (القيمة المحفوظة ممكن تكون قديمة)
  useEffect(()=>{if(restoredAt!==null&&!siblingRecomputed.current){siblingRecomputed.current=true;setEdits(old=>withSibling(old));}},[restoredAt]); // eslint-disable-line react-hooks/exhaustive-deps — الشاشة الداخلية بتترندر بس لما السياسة والبيانات يكونوا جاهزين
  const drifted=restoredAt!==null?chosen.filter(s=>{const e=edits[s.id];if(!e||e.source!=='subscription'||s.agreedAmount===null)return false;const stored=decimalMinor(e.amount);return stored!==null&&stored!==s.agreedAmount;}):[]; // A3: سعر بند من الاشتراك اتغير من وقت حفظ المسودة
  function toggle(s:InvoiceSubscription){
    if(locked)return;setMessage(null);setDirty(true);
    if(Object.hasOwn(edits,s.id)){setEdits(old=>{const next={...old};delete next[s.id];return withSibling(next);});return;}
    if(!s.currency){setMessage('عملة الاشتراك مش متاحة، ومينفعش تختار البند ده.');return;}
    if((currency&&currency!==s.currency)||(saved&&saved.facts.currency!==s.currency)){setMessage('مينفعش تجمع اشتراكات بعملات مختلفة في فاتورة واحدة.');return;}
    if(chosen.length>=20){setMessage('الحد الأقصى 20 اشتراك في الفاتورة.');return;}
    setEdits(old=>withSibling({...old,[s.id]:{amount:s.agreedAmount===null?'':decimalText(s.agreedAmount),source:s.agreedAmount===null?'manual':'subscription',discountMode:'amount',discountValue:'0',auto:true}}));
  }
  // Sibling discount (Q39): recomputed for lines still on the automatic value; a manual discount edit turns it off for that line.
  const siblingOn=!!p.sibling&&p.sibling.mode!=='off',activeCount=data.subscriptions.filter(eligible).length;
  function withSibling(next:Record<string,LineEdit>):Record<string,LineEdit>{
    if(!siblingOn)return next;const cur=data.subscriptions.find(x=>Object.hasOwn(next,x.id))?.currency;if(!cur)return next;
    const lines=Object.entries(next).flatMap(([id,l])=>{const a=decimalMinor(l.amount);return a===null?[]:[{subscription_id:id,amount:a}];});
    const d=siblingLineDiscounts(p.sibling!,cur,activeCount,lines),out={...next};
    for(const [id,l] of Object.entries(next))if(l.auto!==false)out[id]={...l,discountMode:'amount',discountValue:decimalText(d.get(id)??0),auto:true};
    return out;
  }
  function change(id:string,patch:Partial<LineEdit>){setDirty(true);setEdits(old=>{const next={...old,[id]:{...old[id]!,...patch,...('discountValue' in patch||'discountMode' in patch?{auto:false}:{})}};return 'amount' in patch?withSibling(next):next;});setMessage(null);}
  // بند 5: الشروط والأحكام اللي هتطبع أسفل الفاتورة — نفس نص إعدادات الأكاديمية (invoice_notes)، معروض هنا
  // عشان المستخدم يشوف المستند كامل قبل الإصدار. التعديل من إعدادات الأكاديمية، مش من المستند.
  const [terms,setTerms]=useState<string|null>(null);
  useEffect(()=>{const ac=new AbortController();loadAcademy(ac.signal).then(a=>{if(!ac.signal.aborted)setTerms(a.invoice_notes.trim());}).catch(()=>{if(!ac.signal.aborted)setTerms(null);});return()=>ac.abort();},[]);
  // بند 4: بانر الفترة المقفولة — لو شهر تاريخ الفاتورة مقفول في الحسابات، القيد بيتسجل في أول فترة مفتوحة
  // وتاريخ الفاتورة ما بيتغيّرش (نفس سلوك الخادم). بنسأل حالة الفترة، والفشل بيسكت (مفيش ادعاء إنها مفتوحة).
  // ٩ ديسمبر ٢٠٢٦: الفشل كان بيقع على `setPeriodLocked(false)` = «الشهر مفتوح»، فيظن المحاسب إن القيد
  // هيتسجل في شهر الفاتورة وهو بيروح أول فترة مفتوحة. دلوقتي الفشل معناه «مش عارفين» وبيقول كده.
  const periodMonth=invoiceDate.slice(0,7);
  const periodRead=useOptionalRead<boolean>(/^\d{4}-\d{2}$/.test(periodMonth)?'period:'+periodMonth:null,async(signal)=>{const r=await api<{locked?:unknown}>('GET','/billing/ledger/periods/'+periodMonth,undefined,signal);return r?.locked===true;});
  const periodLocked=periodRead.data===true,periodUnknown=periodRead.failed;
  const alertRef=useRef<HTMLDivElement>(null);
  // الرسالة فوق والزر تحت؛ على الموبايل كانت بتتكتب برا الشاشة والزر يبان ميت. بنوصّل المستخدم لها.
  useEffect(()=>{if(message)alertRef.current?.scrollIntoView?.({block:'center'});},[message]);
  function prepare(){
    setMessage(null);if(locked){setMessage(unavailable?'خدمة الفواتير مش متاحة دلوقتي. حاول تاني بعد شوية.':createConflict?'فيه فاتورة أو مسودة موجودة لنفس الأسرة والفترة. افتحها بدل ما تعمل واحدة جديدة.':'فيه عملية جارية، استنى لحظة وحاول تاني.');return;}const dates=dateProblem(period.start,period.end,due,invoiceDate);if(dates){setMessage(dates);return;}
    if(!chosen.length){setMessage('اختار اشتراك الأول عشان تعمل معاينة للفاتورة.');return;} // عيب QA 5 ديسمبر: الضغط من غير اشتراك مكانش بيرد برسالة واضحة
    if(!currency||chosen.some(s=>!eligible(s)||s.currency!==currency)){setMessage('اختار اشتراكات جوه الفترة وبعملة واحدة.');return;}
    if(saved&&(currency!==saved.facts.currency||period.start!==saved.facts.period_start||period.end!==saved.facts.period_end||!reason)){setMessage('راجع سبب التعديل. مينفعش تغيّر الأسرة أو العملة أو الفترة في مسودة محفوظة.');return;}
    const value=decimalMinor(discount),lines=chosen.map(s=>({subscription_id:s.id,currency:s.currency!,amount:decimalMinor(edits[s.id]!.amount),discount:{mode:edits[s.id]!.discountMode,value:decimalMinor(edits[s.id]!.discountValue)}}));
    if(value===null||lines.some(l=>l.amount===null||l.discount.value===null)){setMessage('راجع المبالغ والخصومات. القيمة الناقصة مش صفر.');return;}
    const input:DraftInput={family_id:data.family.id,period_start:period.start,period_end:period.end,due_date:due,invoice_date:invoiceDate,currency,discount:{mode,value},lines:lines.map(l=>({...l,amount:l.amount!,discount:{...l.discount,value:l.discount.value!}}))};
    // اسم/كود البند في رسالة الخصم: «مين» + «كام» + «الحد» (قاعدة 7 ديسمبر).
    const labels=Object.fromEntries(chosen.map(s=>[s.id,[s.childName,s.packageName].filter(Boolean).join(' · ')||s.id]));
    const result=preview(input,p,labels);if(!result.ok){setMessage(result.message);return;}setReview({input,facts:result.facts});
  }
  function outcome(result:MutationResult<string>,validationMessage?:string,conflictMessage?:string){
    if(result.status==='error'){if(result.code==='forbidden'||result.code==='not_found'||result.code==='csrf'){setUnavailable(true);return;}
      setMessage(result.code==='conflict'?(conflictMessage??RECORD_CONFLICT):result.code==='validation'&&validationMessage?validationMessage:result.message);}
    if(result.status==='uncertain'){setUnavailable(true);setMessage('نتيجة العملية مش مؤكدة. متبعتهاش تاني. راجع دفتر الحسابات الأول.');}
  }
  async function persist(retry=false){
    if(!review||!editing||(saved&&!reason)||(!retry&&locked)||(retry&&(!mutation.uncertain||mutation.pending||saved||!attempt.current||createConflict||unavailable)))return;
    if(retry)mutation.resetAfterReview();setMessage(null);
    const snapshot=retry?attempt.current!.review:review,previous=saved;let conflictMessage:string|undefined;
    const result=await mutation.run(async s=>{try{
      if(previous)return await reviseDraft(me,previous.id,snapshot.input,p,reason as Reason,s);
      if(!attempt.current)attempt.current={key:crypto.randomUUID(),review:snapshot};
      if(attempt.current.review!==snapshot)throw new Error('invoice attempt facts changed');
      return await saveDraft(me,attempt.current.review.input,p,attempt.current.key,s);
    }catch(e){conflictMessage=invoiceConflictMessage(e);throw e;}});
    if(result.status==='success'){attempt.current=null;setSaved({id:result.data,facts:snapshot.facts});setEditing(false);setReview(null);setReason('');
      if(previous&&previous.id!==result.data){const current=parseHash(window.location.hash);if(current?.args.draft===previous.id)window.history.replaceState(window.history.state,'',toHash({...current,args:{...current.args,draft:result.data}}));} // المراجعة بتنشئ مسودة جديدة: الهاش يتبع المُعرّف الجديد وإلا الريفرش يفتح القديمة الملغاة (Dot/Codex)
      return;}
    if(!previous&&result.status==='uncertain'&&attempt.current){setMessage('نتيجة حفظ المسودة مش مؤكدة. تقدر تعيد نفس محاولة الحفظ بنفس المفتاح والبيانات من غير ما تغيّرها.');return;}
    if(!previous&&result.status==='error'&&result.code==='conflict'){setCreateConflict(true);setMessage(conflictMessage??CREATE_CONFLICT);return;}
    if(!previous&&result.status==='error'){if(retry){setCreateConflict(true);setMessage('تعذر استرداد نتيجة محاولة الحفظ السابقة. راجع دفتر الحسابات قبل ما تعمل مسودة تانية.');if(['forbidden','not_found','csrf'].includes(result.code))setUnavailable(true);return;}attempt.current=null;}
    outcome(result,undefined,conflictMessage);
  }
  async function issue(){if(!saved||!matched||remote?.status!=='draft'||editing||locked||issued||confirmProblem)return;setMessage(null);
    let validationMessage:string|undefined,conflictMessage:string|undefined;
    const result=await mutation.run(async s=>{try{return await confirmDraft(me,remote,s);}catch(e){if(e instanceof InvoiceConfirmValidation)validationMessage=e.safeMessage;conflictMessage=invoiceConflictMessage(e);throw e;}});
    if(result.status==='success'){dropLocalDraft(draftKey);setReceipt(result.data);onIssued?.(result.data);}else outcome(result,validationMessage,conflictMessage); // الإصدار الناجح بيمسح المسودة المحلية (D4) وبيرجع الفورم للبداية في الزيارة الجاية
  }
  async function cancel(){if(!saved||remote?.status!=='draft'||editing||locked||!reason)return;setMessage(null);
    const result=await mutation.run(s=>cancelDraft(me,saved.id,reason as Reason,s));if(result.status==='success'){dropLocalDraft(draftKey);setCancelled(true);}else outcome(result); // الإلغاء الناجح بيمسحها (D6)
  }
  if(issued&&saved)return <FormViewLayout><FormSheet><InvoiceReceipt id={issued} reference={fromDraft?.reference??undefined} facts={saved.facts} data={data} edits={edits} headingRef={heading}/></FormSheet></FormViewLayout>;
  if(issuedElsewhere)return <section className="invoice-state" role="alert"><h4>الفاتورة اتصدرت من مكان آخر</h4><p>اتأكدت واتصدرت فاتورة للأسرة دي والفترة دي من جهاز أو مستخدم تاني. ممنوع تصدر فاتورة تانية لنفس الفترة من هنا.</p><p>رقم الفاتورة: <bdi className="invoice-id" dir="ltr">{issuedElsewhere}</bdi></p><ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>العودة لاختيار أسرة</>} onClick={()=>{setIssuedElsewhere(null);back();}} /></section>;
  if(cancelled)return <section className="invoice-state"><h3 ref={heading} tabIndex={-1} role="status">المسودة اتلغت</h3><ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>اختيار أسرة</>} onClick={back} /></section>;
  const chatterDraftId = saved?.id ?? fromDraft?.id ?? null;
  return <FormViewLayout statusbar={<InvoiceSteps step={editing?2:3}/>} aside={chatterDraftId&&canReadChatter(me,'invoice_draft')?<aside><Chatter me={me} entityType="invoice_draft" entityId={chatterDraftId} emptyHint="مفيش تعليقات أو ملاحظات على المسودة دي لسه." /></aside>:null}><FormSheet>
    <section className="wahy-form-content" aria-busy={mutation.pending}><h3 ref={editing&&!review?heading:undefined} tabIndex={-1}>{data.family.name??'مش متاح'}</h3>{fromDraft?.reference&&<p className="invoice-note">المسودة دي رجعت للتعديل بعد الإصدار، والفاتورة هتصدر بنفس رقم الأصلية <bdi dir="ltr">{fromDraft.reference}</bdi>.</p>}<p className="invoice-note">{p.cap_bps===p.standard_cap_bps
            ? <>أقصى خصم على الفاتورة دي <bdi dir="ltr">{percent(p.cap_bps)}</bdi> — ده حدك في إعدادات الأكاديمية.</>
            : <>أقصى خصم على الفاتورة دي <bdi dir="ltr">{percent(p.cap_bps)}</bdi>، والحد العادي <bdi dir="ltr">{percent(p.standard_cap_bps)}</bdi>، وانت بتقدر توصل للسقف الأعلى لأنك المالك.</>} سعر الاشتراك ممكن يكون فيه خصم مسجل قبل كده، فمتضيفهوش تاني.</p>
      {restoredAt&&!receipt&&!cancelled&&<div className="invoice-state" role="status">اتفتحت مسودة محفوظة على الجهاز ده من {formatInstant(restoredAt)}. راجعها كويس قبل ما تكمل. <ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>تجاهلها وابدأ من جديد</>} onClick={discardRestored} /></div>}
      {due&&period.start&&due<period.start&&<div className="invoice-warn" role="alert">تاريخ الاستحقاق قبل بداية الفترة. مسموح زي أودو، بس راجع التاريخين قبل الحفظ.</div>}
      {saved&&saved.facts.invoice_date&&saved.facts.invoice_date===saved.facts.period_end&&invoiceDate===saved.facts.invoice_date&&<div className="invoice-warn" role="status">تاريخ الفاتورة ده تاريخ نهاية الفترة (مسودة قديمة) — راجعه وحدّده بتاريخ الإصدار.</div>}
      {dueBeforeIssue(due,invoiceDate)&&<div className="invoice-warn" role="status">{dueBeforeIssue(due,invoiceDate)}</div>}
      {periodLocked&&<div className="invoice-warn" role="status">شهر تاريخ الفاتورة ({arabicDateText(invoiceDate)}) مقفول في الحسابات. القيد هيتسجل في أول فترة مفتوحة، وتاريخ الفاتورة نفسه ما بيتغيّرش.</div>}
      {periodUnknown&&<div className="invoice-warn" role="status">حالة الشهر مش متاحة دلوقتي، فمش قادرين نتأكد إن كان مقفول. حدّث الصفحة قبل الإصدار.</div>}
      {(remote?.recomputed_mismatch||fromDraft?.recomputed_mismatch)&&<div className="invoice-warn" role="alert">قيم المسودة المحفوظة مختلفة عن إعادة الحساب الحالية — مثل مبلغ بند اتغيّر بعد الحفظ، أو تاريخ استحقاق قبل بداية الفترة. المعروض هو قيم المسودة زي ما اتحفظت في النظام؛ راجعها قبل التأكيد.</div>}
      {drifted.length>0&&<div className="invoice-warn" role="alert">سعر {drifted.length===1?'بند':'بنود ('+drifted.length+')'} اتغير من وقت ما اتخزنت المسودة — القيمة المعروضة هي القديمة، راجعها قبل الإصدار.</div>}
      {message&&<div className="invoice-state" role="alert" tabIndex={-1} ref={alertRef}>{message}</div>}{unavailable&&<Unavailable/>}{mutation.uncertain&&!saved&&attempt.current&&!createConflict&&!unavailable&&<div className="invoice-state"><p>هيتبعت نفس الطلب بنفس المفتاح بس. متعدّلش البيانات ومتسيبش الشاشة قبل ما النتيجة ترجع.</p><ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label="إعادة نفس محاولة الحفظ" action={{ visible: true, allowed: !(mutation.pending) }} onClick={()=>void persist(true)} /></div>}{mutation.uncertain&&saved&&<div className="invoice-state"><ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>مراجعة حالة المسودة من النظام</>} onClick={read.reload} /><p className="invoice-note">مفيش حاجة هتتكتب تاني تلقائيًا.</p></div>}
      {editing&&!review?<FormSection variant="plain" disabled={locked}>
        {!saved&&<ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>اختيار أسرة أخرى</>} onClick={()=>{dropLocalDraft(draftKey);back();}} />}
        <FormGrid items={[
          {key:'start',span:6,content:<FormField label="بداية الفترة" htmlFor={fieldId+'-start'} required><DateField bare id={fieldId+'-start'} label="بداية الفترة" required value={period.start} disabled={!!saved} onChange={v=>{setDirty(true);setPeriod(old=>({...old,start:v}));}}/></FormField>},
          {key:'end',span:6,content:<FormField label="نهاية الفترة (مش شاملة)" htmlFor={fieldId+'-end'} required><DateField bare id={fieldId+'-end'} label="نهاية الفترة (مش شاملة)" required value={period.end} disabled={!!saved} onChange={v=>{setDirty(true);setPeriod(old=>({...old,end:v}));}}/></FormField>},
          {key:'due',span:6,content:<FormField label="تاريخ الاستحقاق" htmlFor={fieldId+'-due'} required><DateField bare id={fieldId+'-due'} label="تاريخ الاستحقاق" required {...dueBounds(invoiceDate)} value={due} onChange={v=>{setDirty(true);setDue(v);}}/></FormField>},
          {key:'invoice-date',span:6,content:<FormField label="تاريخ الفاتورة" htmlFor={fieldId+'-invoice-date'} required><DateField bare id={fieldId+'-invoice-date'} label="تاريخ الفاتورة" required max={todayDate()} value={invoiceDate} onChange={v=>{setDirty(true);setInvoiceDate(v);}}/></FormField>}
        ]}/>
        <div className="invoice-terms">
          <h4>الشروط والأحكام</h4>
          {terms===null?<p className="invoice-note">الشروط مش متاحة للقراءة دلوقتي. اللي هيتطبع هو نص إعدادات الأكاديمية.</p>
            :terms?<p className="invoice-terms-text">{terms}</p>
            :<p className="invoice-note">مفيش شروط مكتوبة في إعدادات الأكاديمية، فمفيش سطر شروط هيطبع أسفل الفاتورة.</p>}
          <p className="invoice-note">النص ده بيتطبع أسفل الفاتورة، وبيتعدّل من إعدادات الأكاديمية.</p>
        </div>
        {data.limitReached&&<p className="invoice-warn">وصلنا لحد 200 اشتراك في القراءة. القائمة ممكن تكون ناقصة.</p>}
        {!data.subscriptions.some(eligible)&&<EmptyState message="مفيش اشتراكات داخلة في الفترة المحددة ضمن النتائج."/>}
        <div className="invoice-cards">{data.subscriptions.filter(s=>eligible(s)||Object.hasOwn(edits,s.id)).map(s=>{const line=edits[s.id];return <article className="invoice-line" key={s.id}><CheckField layout="inline" ariaLabel={'اختيار اشتراك '+(s.childName??'طفل بدون اسم')+'، '+(s.packageName??'مش متاح')} label={s.childName??'طفل بدون اسم'} checked={!!line} disabled={!s.currency||(!line&&!eligible(s))} reason={!s.currency?'الاشتراك مش محدد عملة، فمينفعش يتحسب.':(!line&&!eligible(s))?'البند برا الفترة.':null} onChange={()=>toggle(s)}/><span className="invoice-note">{s.packageName??'مش متاح'} · العملة: {s.currency??'مش متاح'}</span>{!eligible(s)&&<p className="invoice-warn">البند برا الفترة. شيل اختياره.</p>}{line?<><TextField label={'قيمة البند ('+s.currency+')'} ariaLabel={'قيمة البند ('+s.currency+')، '+(s.childName??'طفل بدون اسم')+'، '+(s.packageName??'مش متاح')} required dir="ltr" inputMode="decimal" value={line.amount} placeholder="مش متاح" onChange={(v)=>change(s.id,{amount:v,source:'manual'})}/><span className="invoice-note">{line.amount?line.source==='subscription'?'من الاشتراك':'مُدخل يدويًا':'مش متاح'}</span><DiscountFields label="خصم البند" context={(s.childName??'طفل بدون اسم')+'، '+(s.packageName??'مش متاح')} mode={line.discountMode} value={line.discountValue} onMode={v=>change(s.id,{discountMode:v,discountValue:'0'})} onValue={v=>change(s.id,{discountValue:v})}/></>:<span className="invoice-note">قيمة البند: {s.agreedAmount===null?'مش متاح':decimalText(s.agreedAmount)+' '+(s.currency??'مش متاح')}</span>}<details><summary>معرّف الاشتراك</summary><bdi className="named-id invoice-id" dir="ltr" title={s.id}>{s.id}</bdi></details></article>;})}</div>
        {siblingOn&&<p className="invoice-note" data-sibling-note>خصم الأخوات من الإعدادات بيتحط تلقائي على البنود ({p.sibling!.mode==='percent'?percent(p.sibling!.bps):'مبلغ ثابت'}، {p.sibling!.scope==='additional'?'كل طفل بعد البند الأعلى سعرًا':'كل البنود'})، لما يكون للأسرة اشتراكين نشطين أو أكتر في الفترة. تقدر تعدّل خصم أي بند بإيدك.</p>}
        <DiscountFields label="الخصم الإضافي" mode={mode} value={discount} onMode={v=>{setDirty(true);setMode(v);setDiscount('0');}} onValue={v=>{setDirty(true);setDiscount(v);}}/>
        {saved&&<ReasonSelect value={reason} onChange={setReason}/>}<ActionButton shape="legacy" reasonVisible={false} className="primary-action" label={<>معاينة الفاتورة</>} onClick={prepare} />
      </FormSection>:editing&&review?<><h4 ref={heading} tabIndex={-1}>معاينة قبل حفظ المسودة</h4><InvoicePreview facts={review.facts} data={data} edits={edits}/><p className="invoice-warn">حفظ المسودة عملية كتابة، وليست إصدارًا للفاتورة. {saved?'هتتعمل نسخة بديلة من غير تعديل السجل القديم.':''}</p><div className="invoice-actions"><ActionButton shape="legacy" reasonVisible={false} className="primary-action" label={saved?'حفظ تعديل المسودة':'حفظ كمسودة'} action={{ visible: true, allowed: !(locked) }} onClick={()=>void persist()} /><ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" action={{ visible: true, allowed: !(locked) }} label={<>رجوع للتعديل</>} onClick={()=>setReview(null)} /></div></>:saved?<><h4 ref={heading} tabIndex={-1}>المسودة المحفوظة، مراجعة قبل الإصدار</h4>{read.resource.status==='error'?<ReadFailure code={read.resource.code} message={read.resource.message} retry={read.reload}/>:read.resource.status!=='ready'?<LoadingState/>:!matched||remote?.status!=='draft'?<div className="invoice-state" role="alert">بيانات المسودة أو حالتها مختلفة عن المعاينة. الإصدار موقوف. راجع دفتر الحسابات.</div>:<><InvoicePreview facts={remote} data={data} edits={edits}/><p className="invoice-warn">بعد تأكيد وإصدار الفاتورة مينفعش تتعدّل. التصحيح بقيد عكسي أو إشعار دائن حسب الحالة.</p>{confirmProblem&&<p className="invoice-warn" role="alert">{confirmProblem}</p>}<ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="تأكيد وإصدار" action={{ visible: true, allowed: !(locked||!!confirmProblem) }} onClick={()=>void issue()} /><div className="invoice-actions"><ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" action={{ visible: true, allowed: !(locked) }} label={<>تعديل المسودة</>} onClick={()=>{setEditing(true);setReason('');setMessage(null);}} /></div></>}{remote?.status==='draft'&&<FormSection variant="plain" disabled={locked}><ReasonSelect value={reason} onChange={setReason}/><ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label="تأكيد إلغاء المسودة" action={{ visible: true, allowed: !(!reason) }} onClick={()=>void cancel()} /></FormSection>}<details><summary>مرجع المسودة</summary><bdi className="named-id invoice-id" dir="ltr" title={saved.id}>{saved.id}</bdi></details></>:null}
    </section></FormSheet></FormViewLayout>;
}
