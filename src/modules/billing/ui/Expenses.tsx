import { Panel, EmptyState, ErrorState, LabelSelect, LoadingState, PageHeader, SectionTabs, StatusBadge, DateField, ActionButton, FormSection, SearchSelect } from '../../../web/ui';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import './billing.css';
import { REASON_TEXT } from '../../../shared/reason-text';
import './expenses.css';
import { ExpenseList,initialExpenseList } from './ExpenseList';
import { FormErrorSummary, FormNotices, FormViewLayout,FormSheet,FormStatusbar,CheckField,TextField,useValidatedForm } from '../../../web/form';
import { recordPanel,useToolbar } from '../../../web/shell/ControlPanel';
import { routeByKey } from '../../../web/routes';
import { useEffect,useId,useMemo,useRef,useState,type FormEvent,type ReactNode } from 'react';
import { useFinanceHeadingFocus } from './useFinanceHeadingFocus';
import type { Me } from '../../../web/api';
import { accessKey, permissionScope } from '../../../web/access';
import { formatDate,todayInCairo } from '../../../web/format';
import { useResource,type Resource } from '../../../web/useResource';
import { useMutation } from '../../../web/useMutation';
import { CURRENCIES,type Currency } from '../../../contracts/types';
import { AddManualAdAccount, MetaSpend } from './MetaSpend';
import { Field, Unavailable } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { UnsavedPrompt } from '../../../web/unsaved-prompt';
import { parseMinor } from './money';
import { adFormFields, expenseFormFields, type AdFormDraft, type ExpenseFormDraft } from './expense-fields';
import { expenseGrant,expenseManage,expenseReadGrant,adGrant,payees,descriptions,cancelReasons,voidReasons,adReasons,optionLabel,validDay,parseSpendMinor,minorInput,categories,accounts,readExpense,createExpenseWriter,load,validFacts,type Loaded,type Account,type ExpenseFacts,type ExpenseView,type ExpenseAck,type Intent,type ManualSpend,type ExpenseDocumentRow } from './expense-client';
type Tab='expense'|'ad';
type ExpenseInput={category:string;payee:string;description:string;currency:Currency|'';amount:string;date:string;receipt:boolean};
type AdInput={account:string;day:string;amount:string;kind:'base'|'adjustment';reason:string};
const initialExpense=():ExpenseInput=>({category:'',payee:'',description:'',currency:'',amount:'',date:todayInCairo(),receipt:false});
const initialAd=():AdInput=>({account:'',day:todayInCairo(),amount:'',kind:'base',reason:''});
const payments={paid:'مدفوع',partial:'مدفوع جزئيًا',unpaid:'مش مدفوع',not_payable:'مش مستحق للسداد'};
const intentTitle={create:'تأكيد حفظ مسودة المصروف',revise:'تأكيد تعديل المسودة',confirm:'تأكيد ترحيل المصروف',cancel:'تأكيد إلغاء المسودة',void:'تأكيد عكس المصروف',ad:'تأكيد تسجيل الصرف الإعلاني'};
const expenseInput=(r:ExpenseView):ExpenseInput=>({category:r.category_code,payee:r.payee_label,description:r.description,currency:r.currency,amount:minorInput(r.amount),date:r.expense_date,receipt:r.receipt_ref!==null});
function UnavailablePanel({message,retry}:{message:string;retry?:()=>void}){return <div className="expense-state" role="alert"><Unavailable>{message}</Unavailable>{retry&&<ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>إعادة التحقق</>} onClick={retry} />}</div>;}
function ResourceView<T>({resource,reload,children}:{resource:Resource<Loaded<T>>;reload:()=>void;children:(v:T)=>ReactNode}){
 if(resource.status==='error')return <ErrorState message={resource.message} retry={reload}/>;
 if(resource.status!=='ready')return <LoadingState/>;
 const data=resource.data;
 return data.kind==='ready'?<>{children(data.value)}</>:data.kind==='unavailable'?<UnavailablePanel message={data.message} retry={reload}/>:<ErrorState message={data.message} retry={reload}/>;
}
function FieldValues({items}:{items:readonly [string,ReactNode][]}){return <dl className="expense-values">{items.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;}
function Facts({facts,label}:{facts:ExpenseFacts|ExpenseView;label:string}){return <FieldValues items={[[ 'التصنيف',label],['الجهة المستفيدة',optionLabel(payees,facts.payee_label)],['الوصف',optionLabel(descriptions,facts.description)],['تاريخ المصروف (القاهرة)',formatDate(facts.expense_date)],['مرجع إيصال داخلي',facts.receipt_ref?'مطلوب / محفوظ':'مش مضاف']]}/>;}
function ExpenseRecordToolbar({label,onBack,blocked,reasonId}:{label:string|null;onBack:()=>void;blocked:string|null;reasonId:string}){
 const latest=useRef(onBack);latest.current=onBack;const back=()=>latest.current();
 // قرار 7 ديسمبر (مراجعة CSS): لما الرجوع متقفل بنشيل خيار «قائمة» بس، ومبنشيلش علامة النموذج.
 // شيل العلامة كان بيخلي الشل يحسب الصفحة ليست (layout.ts) فتاخد بادينج الليست وقواعد الجداول وهي عليها فورم.
 const panel=recordPanel(label,back),formOnly=blocked&&panel.view?{...panel.view,available:(panel.view.available??[]).filter(m=>m==='form')}:panel.view;
 useToolbar({...panel,view:formOnly,// 7 ديسمبر 2026 (تكرار «اقفل مراجعة العملية…»): سطر السبب بيترسم مرة واحدة عند التابات، والزرار ده بيشاور عليه —
 // قبل كده كان هو والتابات كل واحد بيرسم نسخة، فالجملة كانت بتتكتب مرتين على الشاشة.
 actions:<><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!!blocked) }} className="secondary" {...reasonAttrs(blocked,reasonId)} onClick={back} label={<>رجوع للقائمة</>} /></>},JSON.stringify([label,blocked]));return null;
}
// م٤: السجل المفتوح هوية في المسار (`#/expenses/<id>`) والفورم الجديد مسار (`#/expenses?tab=new`).
// الشاشة مابتقررش هي فين — بتستقبل المكان من الشل، والـstate المحلي بديل لما تتستخدم لوحدها في التست.
export function Expenses({me,initialView='list',record:routeRecord=null,onCreate,onOpen,onBack}:{me:Me;initialView?:'list'|'new';record?:string|null;onCreate?:()=>void;onOpen?:(id:string)=>void;onBack?:()=>void}){
 if(!expenseReadGrant(me)&&!adGrant(me))return <UnavailablePanel message="القسم مش متاح لحسابك. كلّم المالك لو محتاج صلاحية قراءة المصروفات."/>;
 return <Screen key={me.user.id+accessKey(me)+initialView} me={me} initialView={initialView} routeRecord={routeRecord} onCreate={onCreate} onOpen={onOpen} onBack={onBack}/>;
}
function Screen({me,initialView,routeRecord,onCreate,onOpen,onBack}:{me:Me;initialView:'list'|'new';routeRecord:string|null;onCreate?:()=>void;onOpen?:(id:string)=>void;onBack?:()=>void}){
 // المكان من المسار: قايمة / فورم جديد / سجل مفتوح. من غير شل (تست الشاشة لوحدها) بنحتفظ بيه محليًا.
 // دمج 7 ديسمبر 2026: المسار نفسه بقى بيحل مكان `usePanelHistory` — الـURL بيتغيّر مع السجل،
 // فرجوع المتصفح بيرجّع للقايمة من غير ما ندفع مدخلات history زيادة.
 const [localView,setLocalView]=useState<'list'|'new'|string>(initialView==='new'?'new':'list');
 const view:string=onOpen?(routeRecord??(initialView==='new'?'new':'list')):localView;
 const go=(next:'list'|'new'|string)=>{if(!onOpen){setLocalView(next);return;}if(next==='list')onBack?.();else if(next==='new')onCreate?.();else onOpen(next);};
 const listOpen=view==='list',openId=view==='list'||view==='new'?null:view;
 const [tab,setTab]=useState<Tab>(expenseReadGrant(me)?'expense':'ad'),[input,setInput]=useState(initialExpense),[ad,setAd]=useState(initialAd),[editing,setEditing]=useState(initialView==='new'),[cancelReason,setCancelReason]=useState(''),[review,setReview]=useState<Intent|null>(null),[adReceipt,setAdReceipt]=useState<{spend:ManualSpend;entry_id:string;label:string}|null>(null),[feedback,setFeedback]=useState<{unavailable:boolean;message:string}|null>(null),[retryChecked,setRetryChecked]=useState(false),[zeroAck,setZeroAck]=useState(false),[reconcile,setReconcile]=useState(false),[pendingTab,setPendingTab]=useState<Tab|null>(null),[base,setBase]=useState<ExpenseInput>(initialExpense);
 const [listState,setListState]=useState(initialExpenseList),[pendingList,setPendingList]=useState(false),[voidReason,setVoidReason]=useState('');
 // ٨ ديسمبر ٢٠٢٦ — استثناء مقصود عن `8501c1f8`: النسخة الأصلية ما كانتش بتصفّر التأكيد خالص، فالبوابة بتفضل
 // مقفولة بعد أول استخدام (أو بتفضل مفتوحة على هدف تاني). بنصفّره لما **الهدف** يتغيّر — المبلغ، أو اليوم،
 // أو نوع السجل، أو الحساب الإعلاني (الحساب جزء من هوية السجل: تأكيد على حساب مش تأكيد على حساب تاني) —
 // مش عند كل render: التصفير على كل render بيعلّم الموظف يكبس كل مرة، والتصفير على كل حاجة بيكسر التدفق العادي.
 const zeroTarget=review?.kind==='ad'?`${review.spend.account_id}|${review.spend.kind}|${review.spend.amount}|${review.spend.day}`:null;
 const zeroTargetRef=useRef<string|null>(null);
 useEffect(()=>{
  if(zeroTarget===null)return; // مفيش هدف معروض (رجع للفورم) — التأكيد بيفضل، ومش بنصفّره على كل render
  if(zeroTargetRef.current!==null&&zeroTargetRef.current!==zeroTarget)setZeroAck(false);
  zeroTargetRef.current=zeroTarget;
 },[zeroTarget]);
 const [write]=useState(()=>createExpenseWriter(me));
 const mutation=useMutation(),reviewRef=useRef<Intent|null>(null),uncertainRef=useRef(false);
 const catalog=useResource(tab==='expense'&&!listOpen&&(openId?expenseManage(me):expenseGrant(me))?JSON.stringify(['expense-catalog',me.user.id,accessKey(me)]):null,s=>load(()=>categories(me,s)));
 const adCatalog=useResource(tab==='ad'&&adGrant(me)?'ad-catalog':null,s=>load(()=>accounts(me,s)));
 const stored=useResource(tab==='expense'&&openId&&expenseReadGrant(me)?JSON.stringify(['expense-record',me.user.id,accessKey(me),openId]):null,s=>load(async()=>{if(!openId)throw Error('missing record');return readExpense(me,openId,1,s);}));
 const cats=catalog.resource.status==='ready'&&catalog.resource.data.kind==='ready'?catalog.resource.data.value:[],adAccounts=adCatalog.resource.status==='ready'&&adCatalog.resource.data.kind==='ready'?adCatalog.resource.data.value:[];
 const row=stored.resource.status==='ready'&&stored.resource.data.kind==='ready'?stored.resource.data.value:null;
 // السجل المشتغل عليه مشتق من المسار + الصف المقروء (مفيش نسخة تانية في state).
 const record:ExpenseAck&{terminal:boolean}|null=openId?{expense_id:openId,version:row?.version??0,terminal:row?row.status!=='draft':false}:null;
 const chosen=adAccounts.find(a=>a.id===ad.account),busy=mutation.pending||mutation.uncertain||reconcile;
 const stage=review?'review':tab==='ad'?adReceipt?'ad-result':'ad-form':listOpen?'expense-list':record&&!row?'expense-loading':editing&&(!record||row?.status==='draft'&&!record.terminal)?'expense-form':'expense-record';
 const heading=useFinanceHeadingFocus(stage);
 function start(i:Intent){if(reviewRef.current||busy)return;setFeedback(null);setRetryChecked(false);reviewRef.current=i;setReview(i);}
 function clearReview(){if(busy)return;reviewRef.current=null;setReview(null);setFeedback(null);}
 // B8-14: التنقل حر. فورم جديد متغيّر بيسأل قبل ما يسيب، وغير المتغيّر بينتقل علطول. المراجعة المفتوحة لسه بتقفل التابات (زرار «رجوع» بيقفلها).
 const expenseDirty=tab==='expense'&&!listOpen&&editing&&JSON.stringify(input)!==JSON.stringify(base),adDirty=tab==='ad'&&!adReceipt&&JSON.stringify(ad)!==JSON.stringify(initialAd()),dirty=expenseDirty||adDirty;
 function switchTab(next:Tab){if(busy||reviewRef.current||next===tab)return;if(dirty){setPendingTab(next);return;}setTab(next);setFeedback(null);}
 function leaveTo(next:Tab){setPendingTab(null);setBase(initialExpense());setInput(initialExpense());setAd(initialAd());setTab(next);setFeedback(null);}
 function buildExpenseIntent(v:ExpenseFormDraft):Intent|null{setFeedback(null);const n=parseMinor(v.amount);
  // الفحص بقى في العقد (`expense-fields.ts` + `useValidatedForm`): الشاشة بتبني الحقائق بس.
  if(!v.currency||n===null)return null;
  const facts:ExpenseFacts={category_code:v.category,payee_label:v.payee,description:v.description,currency:v.currency as Currency,amount:n,expense_date:v.date,receipt_ref:v.receipt?'internal_receipt':null};
  if(!validFacts(facts)||record&&(!row||row.status!=='draft'||record.terminal)){setFeedback({unavailable:false,message:'راجع بيانات المسودة وحالتها الحالية.'});return null;}
  try{return record&&row?{kind:'revise',facts,id:row.expense_id,version:row.version}:{kind:'create',facts,key:crypto.randomUUID()};}catch{setFeedback({unavailable:false,message:REASON_TEXT.insecure_context});return null;}
 }
 // فورم المصروف: كل الخانات موصوفة في `expense-fields.ts`. الحفظ والانتقال بيعدّوا على نفس التحقق.
 const expenseFields=useMemo(()=>expenseFormFields(cats,todayInCairo()),[cats]);
 const leaveAfter=useRef<(()=>void)|null>(null);
 const expenseForm=useValidatedForm(expenseFields,input as unknown as ExpenseFormDraft,(values)=>{
  const i=buildExpenseIntent(values);
  if(!i){leaveAfter.current=null;return;}
  const leave=leaveAfter.current;leaveAfter.current=null;
  if(!leave){start(i);return;}
  reviewRef.current=i;setReview(i);
  void send().then(ok=>{if(ok)leave();});
 });
 // تحقق فاشل بيلغي أي «انتقال بعد الحفظ» معلّق، وبيقفل سؤال المغادرة عشان الأخطاء تبان في الفورم.
 useEffect(()=>{if(expenseForm.result.valid)return;leaveAfter.current=null;setPendingTab(null);setPendingList(false);},[expenseForm.result]);
 function prepareExpense(e:FormEvent){expenseForm.onSubmit(e);}
 // «حفظ وانتقال» لفورم المصروف: حفظ مسودة فقط (من غير ترحيل)، وبعدها الانتقال.
 function saveAndLeave(next:Tab){if(busy||reviewRef.current)return;leaveAfter.current=()=>leaveTo(next);expenseForm.onSubmit();}
 function prepareAd(e:FormEvent){adForm.onSubmit(e);}
 const adFields=useMemo(()=>adFormFields(adAccounts,todayInCairo()),[adAccounts]);
 const adForm=useValidatedForm(adFields,ad as AdFormDraft,(v)=>{
  setFeedback(null);const account=adAccounts.find(a=>a.id===v.account),n=parseSpendMinor(v.amount,v.kind);
  if(!account||n===null)return;
  try{start({kind:'ad',spend:{account_id:account.id,day:v.day,campaign_key:'account',currency:account.currency,amount:n,kind:v.kind,reason_code:v.kind==='base'?null:v.reason,idempotency_key:crypto.randomUUID()}});}catch{setFeedback({unavailable:false,message:REASON_TEXT.insecure_context});}
 });
 async function send():Promise<boolean>{
  const i=reviewRef.current;if(!i||mutation.pending||reconcile||feedback?.unavailable&&!mutation.uncertain)return false;
  if(i.kind==='ad'?!adGrant(me):i.kind==='create'?!expenseGrant(me):!expenseManage(me)){setFeedback({unavailable:true,message:'حسابك ملوش صلاحية يعمل الإجراء ده. كلّم المالك أو المحاسب المسؤول.'});return false;}
  if(mutation.uncertain){if(!retryChecked)return false;mutation.resetAfterReview();}
  setRetryChecked(false);setFeedback(null);
  const result=await mutation.run(s=>write(me,i,s));
  if(result.status==='success'){
   uncertainRef.current=false;reviewRef.current=null;setReview(null);
   if(result.data.kind==='expense'){const saved=result.data;if(saved.ack.expense_id!==openId)go(saved.ack.expense_id);setBase(input);setEditing(false);setCancelReason('');setVoidReason('');stored.reload();}
   else if(i.kind==='ad'){zeroTargetRef.current=null;setZeroAck(false);setAdReceipt({spend:i.spend,entry_id:result.data.entry_id,label:adAccounts.find(a=>a.id===i.spend.account_id)?.label??'مش متاح'});}
   return true;
  }else if(result.status==='uncertain'){uncertainRef.current=true;setFeedback({unavailable:true,message:'نتيجة العملية مش مؤكدة أو الاتصال مش متاح. راجع السجل قبل ما تعيد نفس الطلب، ومتعملش طلب تاني.'});}
  else if(result.status==='error'){
   if(uncertainRef.current){setReconcile(true);setFeedback({unavailable:true,message:'نتيجة المحاولة السابقة لسه مش مؤكدة. راجع السجل مع الإدارة قبل أي عملية جديدة.'});return false;}
   setFeedback({unavailable:result.code==='forbidden'||result.code==='not_found'||result.code==='csrf',message:result.message});
   if(result.code==='conflict'&&record)stored.reload();
  }
  return false;
 }
 function newExpense(){if(busy||reviewRef.current||!expenseGrant(me))return;go('new');setBase(initialExpense());setInput(initialExpense());setEditing(true);setFeedback(null);setCancelReason('');setVoidReason('');}
 function openExpense(r:ExpenseDocumentRow){if(busy||reviewRef.current||!expenseReadGrant(me))return;go(r.expense_id);setBase(initialExpense());setInput(initialExpense());setEditing(false);setFeedback(null);setCancelReason('');setVoidReason('');}
 function leaveList(){setPendingList(false);go('list');setBase(initialExpense());setInput(initialExpense());setEditing(false);setFeedback(null);setCancelReason('');setVoidReason('');}
 function requestList(){if(busy||reviewRef.current)return;if(expenseDirty)setPendingList(true);else leaveList();}
 function saveAndReturn(){if(busy||reviewRef.current)return;leaveAfter.current=()=>leaveList();expenseForm.onSubmit();}
 const busyReason=busy?'في عملية لسه نتيجتها مش مؤكدة أو جارٍ تنفيذها. راجع نتيجتها الأول.':null;
 const backBlocked=busyReason??(review?'اقفل مراجعة العملية أو أكّدها قبل الرجوع.':null);
 // معرّف واحد لسطر السبب: التابات وزرار الرجوع بيشاوروا عليه، والسطر نفسه بيترسم مرة واحدة.
 const backReasonId=useId();
 const recordCategory=(r:ExpenseView)=>cats.find(c=>c.code===r.category_code)?.label??'غير متاح';
 // قرار أحمد 7 ديسمبر 2026 (8:39 م): **العنوان هوية السجل مش حالته.** رقم المصروف لو موجود، وإلا التصنيف + الجهة
 // (مثال: «اشتراكات برامج وتقنية — مزود برامج»). الحالة في شريط الحالة بس.
 const expenseIdentity=(r:ExpenseView)=>{const cat=recordCategory(r);const payee=payees[r.payee_label as keyof typeof payees];return [cat!=='غير متاح'?cat:null,payee??null].filter(Boolean).join(' — ')||'مصروف';};
 const adEntryReason='إدخال الصرف الإعلاني محتاج صلاحية إدارة الصرف الإعلاني للمالك أو الإدارة.'; // سبب واحد، بيتطبع مرة واحدة في DisabledReason
 const showFeedback=feedback&&(feedback.unavailable?<UnavailablePanel message={feedback.message}/>:<ErrorState message={feedback.message}/>);
 const editable=(record?expenseManage(me):expenseGrant(me))&&(!record||row?.status==='draft'&&!record.terminal);
 const reviewBlocked=mutation.pending?'جارٍ إرسال الطلب.':reconcile?'راجع السجل واتأكد من نتيجة الطلب السابق.':mutation.uncertain&&!retryChecked?'راجع السجل واختار إعادة نفس الطلب.':feedback?.unavailable&&!mutation.uncertain?'الإجراء غير متاح. راجع السبب المكتوب قبل المحاولة.':null;
 function renderReview(i:Intent){
  const isAd=i.kind==='ad',f=i.kind==='create'||i.kind==='revise'?i.facts:i.kind==='ad'?null:i.row,spend=i.kind==='ad'?i.spend:null;
  const amount=spend?.amount??f?.amount,currency=spend?.currency??f?.currency;
  const blockReason=isAd&&!!spend&&spend.kind==='base'&&spend.amount===0&&!zeroAck?'اختار تأكيد إن المنصة صرفت صفر قبل التسجيل.':reviewBlocked;
  return <Panel variant="billing" className="expense-review" aria-label="مراجعة العملية" aria-busy={mutation.pending}><h3 tabIndex={-1} ref={heading}>{intentTitle[i.kind]}</h3><p className="hint">راجع القيمة والعملة والبيانات قبل إرسال الطلب.</p><div className="expense-total"><span>المبلغ بالعملة المختارة</span><Money amount={amount} currency={currency}/></div>
   {f&&<Facts facts={f} label={cats.find(c=>c.code===f.category_code)?.label??'غير متاح'}/>}
   {spend&&<FieldValues items={[[ 'الحساب',adAccounts.find(a=>a.id===spend.account_id)?.label??'مش متاح'],['اليوم (القاهرة)',formatDate(spend.day)],['نوع السجل',spend.kind==='base'?'إجمالي أساسي':'تسوية'],['السبب',spend.reason_code?optionLabel(adReasons,spend.reason_code):'مش مطلوب']]}/>}
   {i.kind==='cancel'&&<p>سبب الإلغاء: {optionLabel(cancelReasons,i.reason)}</p>}{i.kind==='void'&&<p>سبب العكس: {optionLabel(voidReasons,i.reason)}</p>}
   <FormNotices items={[{ key: 'review-note', tone: 'neutral', content: isAd?'تسجيل سجل صرف بس. الترحيل لدفتر الأستاذ مش داخل في العملية دي.':i.kind==='confirm'?'هيتسجل المصروف مقابل التزام مستحق ومش هيتسدد نقدي. بعد التأكيد مينفعش يتعدل.':i.kind==='cancel'?'إلغاء المسودة فقط، دون ترحيل.':i.kind==='void'?'هيتسجل قيد عكسي مستقل للمصروف غير المسدد، والقيد الأصلي هيفضل محفوظ.':'حفظ مسودة فقط، دون ترحيل أو سداد.' }]} />
   {isAd&&!!spend&&spend.kind==='base'&&spend.amount===0&&<><FormNotices items={[{ key: 'zero-spend', tone: 'neutral', data: { 'data-zero-spend': '' }, content: 'هتسجّل صفر للنهاردة. متأكد؟ اليوم اللي فيه صفر متسجل معناه إن المنصة صرفت صفر، واليوم اللي مفيهوش سجل خالص بيظهر «ناقص». الاتنين مش حاجة واحدة.' }]} /><CheckField ariaLabel="متأكد إن المنصة صرفت صفر النهاردة" checked={zeroAck} onChange={setZeroAck} label="متأكد إن المنصة صرفت صفر النهاردة" /></>}
   {showFeedback}{mutation.uncertain&&!reconcile&&<CheckField ariaLabel="راجعت السجل وعايز أعيد نفس الطلب بنفس البيانات والمعرّف" checked={retryChecked} onChange={setRetryChecked} label="راجعت السجل وعايز أعيد نفس الطلب بنفس البيانات والمعرّف" />}
   {reconcile&&record&&<ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>إعادة قراءة السجل</>} onClick={stored.reload} />}
   <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(!!blockReason) }} label={<>{mutation.pending?'جارٍ الإرسال…':mutation.uncertain?'إعادة نفس الطلب':i.kind==='confirm'?'تأكيد الترحيل':i.kind==='cancel'?'تأكيد الإلغاء':i.kind==='void'?'تأكيد العكس':isAd?'تأكيد تسجيل الصرف':'حفظ المسودة'}</>} onClick={()=>void send()} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="billing-secondary" {...reasonAttrs(busyReason,'expense-review-busy')} onClick={clearReview} label={<>رجوع</>} /></div>{blockReason&&<DisabledReason id="expense-review-blocked">{blockReason}</DisabledReason>}{busyReason&&<DisabledReason id="expense-review-busy">{busyReason}</DisabledReason>}
  </Panel>;
 }
 return <section className="billing-screen expense-screen" dir="rtl"><PageHeader><p className="billing-intro">تسجيل المصروفات ومراجعتها، والصرف الإعلاني لكل حساب وعملة. تسجيل السداد مش من الشاشة دي.</p></PageHeader>
 <SectionTabs<'expense'|'ad'> label="أقسام المصروفات" choices={[['expense','المصروفات العامة'],['ad','الصرف الإعلاني']]} active={tab} disabled={busy||!!review} reason={backBlocked} reasonId={backReasonId} onChange={switchTab}/>{backBlocked&&<DisabledReason id={backReasonId}>{backBlocked}</DisabledReason>}
 {pendingTab&&!review&&<UnsavedPrompt busy={busy} canSave={expenseDirty&&expenseGrant(me)} saveNote="تسجيل الصرف الإعلاني محتاج مراجعة قبل الحفظ، فمفيش حفظ مباشر من هنا." onSave={()=>void saveAndLeave(pendingTab)} onDiscard={()=>leaveTo(pendingTab)} onStay={()=>setPendingTab(null)}/>}
 {pendingList&&!review&&<UnsavedPrompt busy={busy} canSave={editable} onSave={()=>void saveAndReturn()} onDiscard={leaveList} onStay={()=>setPendingList(false)}/>}
 {tab==='ad'&&!review&&adGrant(me)&&permissionScope(me,'settings.manage')==='all'&&<MetaSpend/>}
 {tab==='expense'?(!expenseReadGrant(me)?<UnavailablePanel message="قراءة المصروفات مش متاحة لحسابك. كلّم المالك لو محتاج الصلاحية."/>:listOpen?<ExpenseList me={me} state={listState} onState={setListState} onNew={newExpense} onOpen={openExpense}/>:<>
  {/* قرار أحمد 7 ديسمبر 2026: آخر جزء في المسار هوية السجل مش حالته — «مسودة محفوظة» كانت بتخلي مسودتين
      مختلفتين بنفس المسار بالظبط. اسم السجل من جدول المسارات («مصروف»)، والحالة مكانها شريط الحالة. */}
  <ExpenseRecordToolbar label={row?(routeByKey('expenses.record')?.label??'مصروف'):record?null:'مصروف جديد'} onBack={requestList} blocked={backBlocked} reasonId={backReasonId}/>
  <FormViewLayout record statusbar={(!record||row)&&<FormStatusbar states={[{key:'draft',label:'مسودة'},{key:'confirmed',label:'مؤكد'},{key:'cancelled',label:'ملغى'},{key:'voided',label:'معكوس'}]} activeKey={row?.status??'draft'} statusLabel="حالة المصروف" actionsLabel="إجراءات المصروف"/>}><FormSheet>
  {review?renderReview(review):<>
  {record&&<ResourceView resource={stored.resource} reload={stored.reload}>{r=><Panel as="article" variant="billing" className="expense-record"><header className="billing-panel-heading"><h3 ref={stage==='expense-record'?heading:undefined} tabIndex={-1}>{expenseIdentity(r)}</h3><p>التصنيف والمبالغ من السجل.</p></header><div className="expense-total"><span>قيمة المصروف</span><Money amount={r.amount} currency={r.currency}/></div><Facts facts={r} label={recordCategory(r)}/><FieldValues items={[[ 'حالة السداد',r.payment_status?payments[r.payment_status]:'مش متاح'],['المبلغ المسدد',<Money amount={r.paid_amount} currency={r.currency}/>],['المتبقي',<Money amount={r.outstanding} currency={r.currency}/>],['تاريخ الترحيل',r.posting_date?formatDate(r.posting_date):'مش متاح']]}/>
   {!expenseManage(me)&&!editing?<p className="hint" role="status">تقدر تسجّل مصروفات جديدة. التعديل والاعتماد والعكس للمالك أو الإدارة.</p>:r.status==='draft'&&!record.terminal&&!editing?<ResourceView resource={catalog.resource} reload={catalog.reload}>{list=><div className="expense-draft-actions"><div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(!!busyReason||!list.some(c=>c.code===r.category_code)||!validDay(r.expense_date)) }} label={<>مراجعة ترحيل المصروف</>} onClick={()=>start({kind:'confirm',row:r})} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="billing-secondary" {...reasonAttrs(busyReason,'expense-edit-reason')} onClick={()=>{const next=expenseInput(r);setBase(next);setInput(next);setEditing(true);setFeedback(null);}} label={<>تعديل المسودة</>} /></div>{busyReason&&<DisabledReason id="expense-edit-reason">{busyReason}</DisabledReason>}{(busyReason||!list.some(c=>c.code===r.category_code)||!validDay(r.expense_date))&&<DisabledReason id="expense-confirm-reason">{busyReason??(!list.some(c=>c.code===r.category_code)?'تصنيف المصروف غير نشط. عدّل المسودة واختار تصنيف نشط.':'تاريخ المصروف غير صالح. صحّح التاريخ في المسودة.')}</DisabledReason>}<div className="expense-cancel"><LabelSelect label="سبب إلغاء المسودة" required value={cancelReason} options={Object.entries(cancelReasons).map(([k,v])=>({key:k,label:v}))} onChange={setCancelReason} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy||!Object.hasOwn(cancelReasons,cancelReason)) }} className="billing-secondary" onClick={()=>start({kind:'cancel',row:r,reason:cancelReason})} {...reasonAttrs(busyReason??(Object.hasOwn(cancelReasons,cancelReason)?null:'اختار سبب الإلغاء.'),'cancel-reason')} label={<>مراجعة الإلغاء</>} />{(busyReason||!Object.hasOwn(cancelReasons,cancelReason))&&<DisabledReason id="cancel-reason">{busyReason??'اختار سبب الإلغاء.'}</DisabledReason>}</div></div>}</ResourceView>:r.status!=='draft'?<><p className="hint">السجل مينفعش يتعدل. التصحيح بيتم بعكس مستقل لو مسموح.</p>{r.status==='confirmed'&&(()=>{const why=busyReason??(r.paid_amount===null?'حالة السداد مش مؤكدة. أعد تحميل السجل قبل العكس.':r.paid_amount!==0?'المصروف عليه سداد. راجع المحاسب المسؤول قبل التصحيح.':!Object.hasOwn(voidReasons,voidReason)?'اختار سبب العكس.':null);return <div className="expense-cancel"><LabelSelect label="سبب عكس المصروف" value={voidReason} options={Object.entries(voidReasons).map(([k,v])=>({key:k,label:v}))} onChange={setVoidReason} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!!why) }} className="billing-secondary" {...reasonAttrs(why,'expense-void-reason')} onClick={()=>start({kind:'void',row:r,reason:voidReason})} label={<>مراجعة العكس</>} />{why&&<DisabledReason id="expense-void-reason">{why}</DisabledReason>}</div>;})()}</>:null}{!editing&&<><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="billing-secondary" {...reasonAttrs(busyReason,'expense-new-reason')} onClick={newExpense} label={<>مصروف جديد</>} />{busyReason&&<DisabledReason id="expense-new-reason">{busyReason}</DisabledReason>}</>}
   </Panel>}</ResourceView>}
  {editing&&editable&&<Panel variant="billing" className="billing-form"><header className="billing-panel-heading"><h3 ref={stage==='expense-form'?heading:undefined} tabIndex={-1}>{record?'تعديل بيانات المسودة':'مصروف جديد'}</h3><p>البيانات تبقى محلية لحد تأكيد حفظ المسودة. متكتبش بيانات شخصية.</p></header><ResourceView resource={catalog.resource} reload={catalog.reload}>{list=>list.length?<form noValidate onSubmit={prepareExpense} autoComplete="off"><FormErrorSummary {...expenseForm.summary}/><FormSection disabled={busy} legend="بيانات المصروف"><div className="billing-fields">
   <SearchSelect label="تصنيف المصروف" required value={input.category} noResultsLabel="مفيش تصنيف قريب من الاسم ده." options={list.map(c=>({key:c.code,label:c.number?c.number+' '+c.label:c.label}))} onChange={v=>setInput(x=>({...x,category:v}))} id={expenseForm.field('category').id} message={expenseForm.field('category').error} invalid={expenseForm.field('category').invalid} />
   <LabelSelect label="الجهة المستفيدة" required value={input.payee} options={Object.entries(payees).map(([k,v])=>({key:k,label:v}))} onChange={v=>setInput(x=>({...x,payee:v}))} id={expenseForm.field('payee').id} message={expenseForm.field('payee').error} invalid={expenseForm.field('payee').invalid} />
   <LabelSelect label="العملة" required emptyLabel="اختار العملة" value={input.currency} options={CURRENCIES.map(c=>({key:c,label:c}))} onChange={v=>setInput(x=>({...x,currency:v as Currency|''}))} id={expenseForm.field('currency').id} message={expenseForm.field('currency').error} invalid={expenseForm.field('currency').invalid} />
   <TextField label="المبلغ" inputMode="decimal" dir="ltr" value={input.amount} onChange={v=>setInput(x=>({...x,amount:v}))} {...expenseForm.field('amount')}/>
   <Field label="تاريخ المصروف (القاهرة)" invalid={expenseForm.field('date').invalid}><DateField bare label="تاريخ المصروف (القاهرة)" max={todayInCairo()} value={input.date} onChange={v=>setInput(x=>({...x,date:v}))} {...expenseForm.field('date')}/></Field>
   <LabelSelect label="وصف المصروف" required value={input.description} options={Object.entries(descriptions).map(([k,v])=>({key:k,label:v}))} onChange={v=>setInput(x=>({...x,description:v}))} id={expenseForm.field('description').id} message={expenseForm.field('description').error} invalid={expenseForm.field('description').invalid} />
   <div className="billing-full"><CheckField ariaLabel="مرجع إيصال داخلي (اختياري)" checked={input.receipt} onChange={v=>setInput(old=>({...old,receipt:v}))} label="مرجع إيصال داخلي (اختياري)" /></div>
   </div></FormSection>{showFeedback}<div className="billing-form-footer"><Money amount={parseMinor(input.amount)} currency={input.currency}/><div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" {...reasonAttrs(busyReason,'expense-form-busy')} label={<>مراجعة المصروف</>} />{record&&<ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="billing-secondary" {...reasonAttrs(busyReason,'expense-form-busy')} onClick={()=>{setEditing(false);setFeedback(null);}} label={<>إلغاء التعديل المحلي</>} />}</div></div>{busyReason&&<DisabledReason id="expense-form-busy">{busyReason}</DisabledReason>}</form>:<EmptyState message="مفيش تصنيفات مصروفات نشطة متاحة من النظام."/>}</ResourceView></Panel>}
 </>}</FormSheet></FormViewLayout></>):review?renderReview(review):(!adGrant(me)?<Panel variant="billing" className="expense-ad-readonly" aria-label="إدخال الصرف الإعلاني"><h3 tabIndex={-1}>إدخال الصرف الإعلاني — مش متاح حاليًا</h3><p className="hint">الشاشة للقراءة بس لحسابك.</p><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(true) }} className="primary-action" {...reasonAttrs(adEntryReason,'ad-entry-reason')} label={<>مراجعة الصرف</>} /><DisabledReason id="ad-entry-reason">{adEntryReason}</DisabledReason></Panel>:adReceipt?<Panel as="article" variant="billing" className="expense-record"><h3 ref={heading} tabIndex={-1} role="status">اتسجل سجل الصرف الإعلاني</h3><div className="expense-total"><Money amount={adReceipt.spend.amount} currency={adReceipt.spend.currency}/></div><FieldValues items={[[ 'الحساب',adReceipt.label],['اليوم',formatDate(adReceipt.spend.day)],['الترحيل للدفتر','مش متاح']]}/><p>ده إقرار بتسجيل السجل بس، مش تأكيد للترحيل أو السداد.</p><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>سجل صرف جديد</>} onClick={()=>{setAdReceipt(null);setAd(initialAd());}} /></Panel>:<Panel variant="billing" className="billing-form"><header className="billing-panel-heading"><h3 ref={heading} tabIndex={-1}>إدخال الصرف الإعلاني اليدوي</h3><p>سجّل إجمالي الصرف اليومي بالجنيه المصري.</p></header><AddManualAdAccount reload={adCatalog.reload} onAdded={id=>{setAd(value=>({...value,account:id}));adCatalog.reload();}}/><ResourceView resource={adCatalog.resource} reload={adCatalog.reload}>{list=>list.length?<form noValidate onSubmit={prepareAd}><FormErrorSummary {...adForm.summary}/><FormSection disabled={busy} legend="بيانات الصرف"><div className="billing-fields">
  <SearchSelect label="الحساب الإعلاني" required emptyLabel="اختار الحساب" value={ad.account} options={list.map(a=>({key:a.id,label:a.label+' · '+a.currency}))} onChange={v=>setAd(x=>({...x,account:v}))} id={adForm.field('account').id} message={adForm.field('account').error} /><TextField label="العملة" readOnly dir="auto" value={chosen?.currency??'مش متاح'}/>
  <DateField label="اليوم (القاهرة)" max={todayInCairo()} value={ad.day} onChange={v=>setAd(x=>({...x,day:v}))} {...adForm.field('day')}/><LabelSelect label="نوع السجل" required allowEmpty={false} value={ad.kind} options={[{key:'base',label:'إجمالي أساسي'},{key:'adjustment',label:'تسوية'}]} onChange={v=>setAd(x=>({...x,kind:v as AdInput['kind'],reason:''}))} id={adForm.field('kind').id} message={adForm.field('kind').error} invalid={adForm.field('kind').invalid} />
  <TextField label="المبلغ" dir="ltr" inputMode="decimal" value={ad.amount} onChange={v=>setAd(x=>({...x,amount:v}))} {...adForm.field('amount')}/>{ad.kind==='adjustment'&&<LabelSelect label="سبب التسوية" required value={ad.reason} options={Object.entries(adReasons).map(([k,v])=>({key:k,label:v}))} onChange={v=>setAd(x=>({...x,reason:v}))} id={adForm.field('reason').id} message={adForm.field('reason').error} invalid={adForm.field('reason').invalid} />}
  </div><p className="hint">التسوية تعديل موجب أو سالب مش صفري لسجل أساسي موجود. المبلغ الأساسي ممكن يكون صفر فعلًا.</p></FormSection>{showFeedback}<div className="billing-form-footer"><Money amount={parseSpendMinor(ad.amount,ad.kind)} currency={chosen?.currency}/><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" label={<>مراجعة الصرف</>} /></div></form>:<EmptyState message="أضف الحساب المصري عشان تبدأ تسجيل الصرف."/>}</ResourceView></Panel>)}
 </section>;
}
