import './billing.css';
import { ViewContainer } from '../../../web/ViewContainer';
import { useEffect, useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { PageHeader, UnavailablePage } from '../../../web/components';
import { parseHash, toHash, type PageArgs } from '../../../web/hash-route';
import { validId, readBilling, canDecide, type Invoice, type Mode, type RequestStatus, type SettlementKey, type DocumentFilter } from './client';
import { RequestsReviewNote, ReturnedVoidNote } from './parts';
import { InvoicePageScreen } from './invoice/InvoicePageScreen';
import { PaymentForm } from './PaymentForm';
import { PaymentRequests } from './PaymentRequests';
import { PaymentsList } from './PaymentsList';
import { InvoiceList,useInvoiceListState } from './InvoiceList';
type Tab='invoices'|'payments'|'requests';
const tabOf=(v?:string):Tab=>v==='payments'?'payments':v==='requests'?'requests':'invoices';
const requestStatusOf=(s?:string):RequestStatus|''=>s===undefined?'pending':(s==='pending'||s==='confirmed'||s==='rejected'?s:'');
export function Billing({me,initialInvoiceId,initialTab,initialStatus,initialSettlement,initialDocument,onOpenDraftEditor,onOpenInvoice,onCloseInvoice,onCreateInvoice}:{me:Me;initialInvoiceId?:string;initialTab?:string;initialStatus?:string;initialSettlement?:string;initialDocument?:string;onOpenDraftEditor?:(familyId:string,draftId?:string)=>void;onOpenInvoice?:(invoiceId:string)=>void;onCloseInvoice?:()=>void;onCreateInvoice?:()=>void}){
  if(!readBilling(me))return <UnavailablePage variant="section" need="محتاجة صلاحية قراءة الفواتير والمدفوعات." />;
  return <Screen key={me.user.id+accessKey(me)} me={me} initialInvoiceId={initialInvoiceId} initialTab={initialTab} initialStatus={initialStatus} initialSettlement={initialSettlement} initialDocument={initialDocument} onOpenDraftEditor={onOpenDraftEditor} onOpenInvoice={onOpenInvoice} onCloseInvoice={onCloseInvoice} onCreateInvoice={onCreateInvoice}/>;
}
function Screen({me,initialInvoiceId,initialTab,initialStatus,initialSettlement,initialDocument,onOpenDraftEditor,onOpenInvoice,onCloseInvoice,onCreateInvoice}:{me:Me;initialInvoiceId?:string;initialTab?:string;initialStatus?:string;initialSettlement?:string;initialDocument?:string;onOpenDraftEditor?:(familyId:string,draftId?:string)=>void;onOpenInvoice?:(invoiceId:string)=>void;onCloseInvoice?:()=>void;onCreateInvoice?:()=>void}){
  const [tab,setTab]=useState<Tab>(tabOf(initialTab)),[form,setForm]=useState<{mode:Mode;invoice?:Invoice}|null>(null),[revision,setRevision]=useState(0),[localOpenId,setOpenIdState]=useState<string|null>(initialInvoiceId&&validId(initialInvoiceId)?initialInvoiceId:null);
  const listState=useInvoiceListState();
  // تاب المنيو («فواتير صادرة غير مسددة» / «الفواتير الصادرة») بيوصل كـargs في المسار، والقايمة بتتفلتر بيه
  // على السيرفر (قرار أحمد 7 ديسمبر 2026). الرجوع لـ«فواتير الأسر» (من غير args) بيرجّع الفلاتر فاضية.
  useEffect(()=>{ listState.setSettlement((initialSettlement ?? null) as SettlementKey | null); listState.setDocumentFilter(initialDocument==='issued'||initialDocument==='void'?initialDocument as DocumentFilter:null); },[initialSettlement,initialDocument]);
  const managed=!!onCloseInvoice,openId=managed?(initialInvoiceId&&validId(initialInvoiceId)?initialInvoiceId:null):localOpenId;
  const setOpenId=(id:string|null)=>{if(managed){if(id)onOpenInvoice?.(id);else onCloseInvoice?.();return;}setOpenIdState(id);const h=id?'#/billing/'+encodeURIComponent(id):'#/billing';if(window.location.hash!==h)window.history.pushState(window.history.state,'',h);};
  useEffect(()=>{setForm(null);},[initialInvoiceId]);
  // تابات القسم في الشريط العلوي هي المصدر الوحيد للتبديل بين الفواتير/المدفوعات/طلبات الدفع
  useEffect(()=>{const t=tabOf(initialTab);setTab(prev=>prev===t?prev:t);},[initialTab]);
  // قرار ٧ ديسمبر ٢٠٢٦: فلتر حالة طلبات الدفع بقى جزء من الـroute — `?tab=requests&status=confirmed` بيفتح على
  // «مؤكد»، والفلتر بيكتب في الرابط، والرجوع من المتصفح بيرجّع نفس الحالة. الافتراضي لما مفيش `status`
  // هو «قيد المراجعة» (قرار أحمد)، و«كل الحالات» بتتكتب `status=all` عشان الرابط يفضل مطابق للشاشة.
  const [requestStatus,setRequestStatus]=useState<RequestStatus|''>(()=>requestStatusOf(initialStatus));
  useEffect(()=>{setRequestStatus(requestStatusOf(initialStatus));},[initialStatus]);
  const changeRequestStatus=(next:RequestStatus|'')=>{ setRequestStatus(next); const current=parseHash(window.location.hash); if(!current)return;
    const args:PageArgs={...current.args,tab:'requests',status:next||'all'}; const h=toHash({...current,args});
    if(window.location.hash!==h) window.history.pushState(window.history.state,'',h); };
  // اسم الأسرة: المخزن في سجل الفاتورة أولًا (الدليل أول صفحة بس)، وبعدين حالة الـ API: مخفي بطلب صاحبه (erased) ≠ أسرة بدون اسم (unnamed) ≠ غير متاح (الدليل لسه ما اتحمّلش أو الأسرة مش فيه).
  // أداء (5 ديسمبر، جرد Gemini §8.1): شيلنا طلب families?limit=25 اللي كان بيتعمل على كل فتح لمجرد حل أسماء.
  // السجل نفسه بيحمل family_name وحالته، والنداء ده كان بيتستخدم في الحالات النادرة اللي الاسم فيها ناقص.
  const name=(_id:string,fromRow?:string|null,state?:string|null)=>{const t=fromRow?.trim();if(t)return t==='[REDACTED]'?'مخفي بطلب صاحبه':t;if(state==='erased')return'مخفي بطلب صاحبه';if(state==='unnamed')return'أسرة بدون اسم';return'مش متاح';};
  // م٢: اسم التاب من جدول المسارات (`billing.payments` / `billing.requests`) — الشاشة مابتمررش اسم تاب.
  // الشريط بيقرا التاب من الـargs بتاعة المسار، فالاسم واحد في المنيو والشريط والعنوان.
  // 7 ديسمبر 2026: الشاشة مابقتش بتسجّل شريط فاضي — كل تاب بيسجّل شريطه هو (InvoiceList / PaymentsList)،
  // والشريط الفاضي كان بيطغى على شريط الليست في أول رندر فيفضل من غير بحث ولا فلتر ولا ترقيم.
  // طلب أحمد 2:20 ص: اسم/رقم الفاتورة نفسه لينك بينفتح — مسودة ← شاشة الإصدار للتعديل، صادرة ← صورة الفاتورة
  const openDraftEditor=(fam:string,draft?:string)=>{if(!managed)setOpenId(null);onOpenDraftEditor?.(fam,draft);};
  function change(){setRevision(v=>v+1);}
  const invoiceView = !form && tab==='invoices' ? openId : null;
  return <ViewContainer view={invoiceView?'form':'list'} className="billing-screen" dir="rtl"><PageHeader><p className="billing-intro">إدارة مستحقات الأسر والدفعات المسجلة ومراجعة الطلبات.</p></PageHeader>
    {form?<PaymentForm me={me} mode={form.mode} initialInvoice={form.invoice} onSaved={change} onClose={()=>{setForm(null);change();}}/>:invoiceView?<InvoicePageScreen key={invoiceView} me={me} id={invoiceView} onClose={()=>setOpenId(null)} onEditDraft={onOpenDraftEditor?openDraftEditor:undefined} onRecordPayment={v=>setForm({mode:'record',invoice:v as unknown as Invoice})} onIssued={onOpenInvoice}/>:<>      <section className="billing-panel">{!openId&&<header className="billing-panel-heading billing-list-heading"><div><h3>{tab==='invoices'?'سجل الفواتير':tab==='payments'?'سجل المدفوعات':'مراجعة طلبات الدفع'}</h3><p className="hint">{tab==='invoices'?'تابع حالة كل فاتورة واستحقاقها.':tab==='payments'?'دفعات مسجلة فعلًا. كل عملة معروضة لوحدها.':'الطلب المعلق مش دفعة مؤكدة ولا إيراد.'}</p></div></header>}
      {tab==='invoices'&&<InvoiceList state={listState} me={me} revision={revision} name={name} onOpenInvoice={id=>setOpenId(id)} onEditDraft={openDraftEditor} onCreateInvoice={onCreateInvoice}/>}
      {tab==='payments'&&<PaymentsList me={me} revision={revision} name={name} onChanged={change}/>}
      {/* عيب ٧ ديسمبر ٢٠٢٦: المحاسب اللي بيسجل الدفعات كان بياخد سطر وبعده صفحة بيضا. القايمة والعدّادات
          بقت بتترسم لأي حد عنده `billing.read` بنطاق all (`readBilling` = نفس بوابة السيرفر)، والأزرار
          لوحدها هي اللي بتختفي مع `canDecide` — مفيش استثناء لدور هنا. */}
      {tab==='requests'&&!canDecide(me)&&<RequestsReviewNote/>}
      {tab==='requests'&&readBilling(me)&&<PaymentRequests me={me} familyName={name} onChanged={change} status={requestStatus} onStatus={changeRequestStatus}/>}
      </section></>}
  </ViewContainer>;
}

export { ReturnedVoidNote };
