import './billing.css';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { EmptyState, PageHeader } from '../../../web/components';
import { formatDate, formatInstant } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { listFamilies, readFamilies, inFamilyScope } from '../../families/ui/client';
import { validId, billingGaps, canRecord, canRequest, canReturn, payments, readBilling, admin, type Invoice, type Mode } from './client';
import { AllocationList, Badge, Money, Pager, Result, ResponsiveRows, ReturnedVoidNote, SettlementBadge, Unavailable, UnavailableInline, noInvoiceReference, statusLabels } from './parts';
import { InvoicePageScreen } from './invoice/InvoicePageScreen';
import { InvoiceLifecycle } from './invoice/InvoiceLifecycle';
import { PaymentForm } from './PaymentForm';
import { PaymentRequests } from './PaymentRequests';
import { InvoiceList } from './InvoiceList';
type Tab='invoices'|'payments'|'requests';
export function Billing({me,initialInvoiceId,onOpenDraftEditor}:{me:Me;initialInvoiceId?:string;onOpenDraftEditor?:(familyId:string,draftId?:string)=>void}){
  if(!readBilling(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <Screen key={me.user.id+accessKey(me)} me={me} initialInvoiceId={initialInvoiceId} onOpenDraftEditor={onOpenDraftEditor}/>;
}
function Screen({me,initialInvoiceId,onOpenDraftEditor}:{me:Me;initialInvoiceId?:string;onOpenDraftEditor?:(familyId:string,draftId?:string)=>void}){
  const [tab,setTab]=useState<Tab>('invoices'),[cursors,setCursors]=useState<string[]>([]),[detail,setDetail]=useState<string|null>(null),[form,setForm]=useState<{mode:Mode;invoice?:Invoice}|null>(null),[revision,setRevision]=useState(0),[lifecycleId,setLifecycleId]=useState<string|null>(null),[openId,setOpenIdState]=useState<string|null>(initialInvoiceId&&validId(initialInvoiceId)?initialInvoiceId:null);
  // الرابط #/billing/<id> بيفتح صورة الفاتورة مباشرة (الريفرش والرجوع بيشتغلوا)
  const setOpenId=(id:string|null)=>{setOpenIdState(id);const h=id?'#/billing/'+encodeURIComponent(id):'#/billing';if(window.location.hash!==h)window.history.replaceState(window.history.state,'',h);};
  const familyPage=useResource(readFamilies(me)?'billing-families':null,s=>listFamilies(me,{stage:'',phone:''},s));
  // اسم الأسرة: المخزن في سجل الفاتورة أولًا (الدليل أول صفحة بس)، وبعدين حالة الـ API: مخفي بطلب صاحبه (erased) ≠ أسرة بدون اسم (unnamed) ≠ غير متاح (الدليل لسه ما اتحمّلش أو الأسرة مش فيه).
  const name=(id:string,fromRow?:string|null,state?:string|null)=>{const t=fromRow?.trim();if(t)return t==='[REDACTED]'?'مخفي بطلب صاحبه':t;if(state==='erased')return'مخفي بطلب صاحبه';if(state==='unnamed')return'أسرة بدون اسم';if(familyPage.resource.status!=='ready')return'غير متاح';const f=familyPage.resource.data.families.find(f=>f.id===id&&inFamilyScope(me,f));return f?f.parent_name?.trim()||'أسرة بدون اسم':'غير متاح';};
  const paymentPage=useResource(tab==='payments'&&!form?JSON.stringify([cursors,revision]):null,s=>payments(me,s,cursors.at(-1)));
  function navigate(next:Tab){setTab(next);setCursors([]);setDetail(null);}
  // طلب أحمد 2:20 ص: اسم/رقم الفاتورة نفسه لينك بينفتح — مسودة ← شاشة الإصدار للتعديل، صادرة ← صورة الفاتورة
  const openDraftEditor=(fam:string,draft?:string)=>{setOpenId(null);onOpenDraftEditor?.(fam,draft);};
  function change(){setRevision(v=>v+1);}
  return <section className="billing-screen" dir="rtl"><PageHeader title="الفواتير والمدفوعات" action={!form&&canRecord(me)?<div className="screen-actions"><button type="button" className="primary-action" onClick={()=>setForm({mode:'record'})}>+ تسجيل دفعة</button>{canRequest(me)&&<button type="button" className="billing-secondary" onClick={()=>setForm({mode:'request'})}>طلب تسجيل</button>}</div>:undefined}><p className="billing-intro">إدارة مستحقات الأسر والدفعات المسجلة ومراجعة الطلبات.</p></PageHeader>
    {form?<PaymentForm me={me} mode={form.mode} initialInvoice={form.invoice} onSaved={change} onClose={()=>{setForm(null);change();}}/>:<><nav className="billing-tabs" aria-label="أقسام الفواتير والمدفوعات">{([['invoices','الفواتير'],['payments','المدفوعات'],...(admin(me)?[['requests','طلبات الدفع']]:[])] as [Tab,string][]).map(([key,label])=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>navigate(key)}>{label}</button>)}</nav>
      <section className="billing-panel"><header className="billing-panel-heading billing-list-heading"><div><h3>{tab==='invoices'?'سجل الفواتير':tab==='payments'?'سجل المدفوعات':'مراجعة طلبات الدفع'}</h3><p className="hint">{tab==='invoices'?'تابع حالة كل فاتورة واستحقاقها.':tab==='payments'?'دفعات مسجلة بالفعل؛ كل عملة معروضة بشكل مستقل.':'الطلب المعلق لا يعتبر إيرادًا أو دفعة مؤكدة.'}</p></div>{tab==='payments'&&<button type="button" className="billing-secondary" onClick={paymentPage.reload}>تحديث</button>}</header>
      {tab==='invoices'&&<><InvoiceList me={me} revision={revision} name={name} onOpenInvoice={id=>setOpenId(id)} onEditDraft={openDraftEditor} onRecordPayment={i=>setForm({mode:'record',invoice:i})} onNewPayment={()=>setForm({mode:'record'})} onReturnToDraft={id=>setLifecycleId(id)}/>{openId&&<InvoicePageScreen me={me} id={openId} onClose={()=>setOpenId(null)} onEditDraft={onOpenDraftEditor?openDraftEditor:undefined} onRecordPayment={v=>setForm({mode:'record',invoice:v as unknown as Invoice})}/>}{lifecycleId&&<InvoiceLifecycle me={me} id={lifecycleId} onClose={()=>setLifecycleId(null)} onChanged={()=>{setLifecycleId(null);change();}} onEditDraft={onOpenDraftEditor?openDraftEditor:undefined}/>}</>}
      {tab==='payments'&&<><Result resource={paymentPage.resource} reload={paymentPage.reload}>{p=><>{!p.rows.length?<EmptyState message="لا توجد دفعات مسجلة."/>:<><ResponsiveRows label="المدفوعات" headingLabel="الأسرة" columns={['رقم الدفعة','المبلغ','تاريخ الدفع (القاهرة)','النوع']} actionLabel="التخصيص" rows={p.rows.map(r=>({id:r.id,familyId:r.family_id,heading:<span className="billing-family">{name(r.family_id,r.family_name,r.family_name_state)}</span>,values:[r.reference?<bdi className="billing-id" dir="ltr">{r.reference}</bdi>:<UnavailableInline/>,<Money amount={r.amount} currency={r.currency}/>,formatInstant(r.paid_at,undefined,'لسه ما اتدفعتش'),r.kind==='refund'?'مرتجع':'دفعة'],action:<button type="button" className="billing-secondary" aria-expanded={detail===r.id} onClick={()=>setDetail(detail===r.id?null:r.id)}>عرض التخصيص</button>}))}/><p className="billing-table-note">وسيلة الدفع مش مسجلة في النظام؛ الدفعة بتتسجل في الدفاتر من حساب القبض.</p></>}{p.rows.filter(r=>r.id===detail).map(r=>{const a=billingGaps.historicalAllocations(r);return <section className="billing-detail" key={r.id}><h3>تخصيص الدفعة {r.reference?<bdi className="billing-id" dir="ltr">{r.reference}</bdi>:null}</h3><Money amount={r.amount} currency={r.currency}/>{a===null?<Unavailable>تفاصيل تخصيص الدفعات السابقة لم تُضف للـ API بعد.</Unavailable>:<AllocationList items={a} currency={r.currency}/>}</section>;})}<Pager count={cursors.length} next={p.next_cursor} onBack={()=>{setDetail(null);setCursors(c=>c.slice(0,-1));}} onNext={c=>{setDetail(null);setCursors(old=>[...old,c]);}}/></>}</Result></>}
      {tab==='requests'&&admin(me)&&<PaymentRequests me={me} familyName={name} onChanged={change}/>}
      </section></>}
  </section>;
}

export { ReturnedVoidNote };
