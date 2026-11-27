import { useEffect,useState } from 'react';
import { STAGE_KEYS,type StageKey } from '../../../contracts/types';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { EmptyState,ErrorState,LoadingState,PageHeader,StatusBadge } from '../../../web/components';
import { useResource } from '../../../web/useResource';
import { canReadFunnel,canReadStep,funnelGaps,loadFunnelBoard,mergeFunnelPage,type FunnelBoard,type FunnelPage } from './funnel-client';
import { FunnelRows,Unavailable,priorityLabel } from './FunnelRows';
// Mirrored from core/labels.ts, without importing worker code into the SPA.
const STAGE_DEFAULT_LABELS:Record<StageKey,string>={new_conversation:'محادثة جديدة',qualified:'عميل مؤهل',trial_booked:'تجربة محجوزة',trial_attended:'تجربة حضرت',offer_sent:'عرض اتقدم',subscribed_unpaid:'مشترك (مستني الدفع)',paid:'مدفوع',active:'مستمر',lost:'خسارة',disqualified:'غير مؤهل'};
const num=(n:number)=>n.toLocaleString('ar-EG');
function Skeleton(){return <div className="funnel-state"><LoadingState/><div className="funnel-skeleton" aria-hidden="true"><span/><span/><span/></div></div>;}
function Gaps(){const gaps=[{label:'نسب التحويل',value:funnelGaps.conversionRate,why:'أعداد المراحل الحالية لا تمثل فوج تحويل واحدًا.'},{label:'متوسط مدة البقاء في المرحلة',value:funnelGaps.averageStageDuration,why:'متوسط المدة غير متوفر في البيانات الحالية.'},{label:'التحويل لأول دفعة فعلية',value:funnelGaps.firstPayment,why:'التوزيع الحالي لا يحدد أول دفعة خلال فترة.'}];return <details className="funnel-gaps"><summary>مؤشرات غير متاحة (٣)</summary><div className="funnel-gap-grid">{gaps.map(g=><div key={g.label}><strong>{g.label}</strong>{g.value===null&&<Unavailable/>}<p>{g.why}</p></div>)}</div></details>;}
export function SalesFunnel({me}:{me:Me}){
  if(!canReadFunnel(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <Screen key={JSON.stringify([me.user.id,accessKey(me)])} me={me}/>;
}
function Screen({me}:{me:Me}){
  const {resource,reload}=useResource('sales-funnel',s=>loadFunnelBoard(me,s));
  return <section className="funnel-screen" dir="rtl"><PageHeader title="توزيع العملاء حسب المرحلة" action={<span className="funnel-preview"><StatusBadge>قراءة فقط</StatusBadge></span>}><p className="funnel-intro">التوزيع الحالي للأسر على مراحل المبيعات، حسب نطاق حسابك.</p></PageHeader>
    <section className="funnel-panel"><header className="funnel-panel-head"><div><h3>أعداد المراحل الحالية <small>حسب الكاش</small></h3><p className="funnel-intro">توزيع حالي، وليس نسب تحويل تاريخية.</p></div><button type="button" className="funnel-secondary" onClick={reload}>تحديث البيانات</button></header>
      {resource.status==='error'?<div className="funnel-state funnel-error"><h3>تعذر تحميل المراحل</h3><ErrorState message={resource.message} retry={reload}/></div>:resource.status==='ready'?<BoardView me={me} board={resource.data}/>:<Skeleton/>}
    </section><Gaps/>
  </section>;
}
function BoardView({me,board}:{me:Me;board:FunnelBoard}){
  const [state,setState]=useState(()=>mergeFunnelPage({columns:[],cards:[]},board)),[filter,setFilter]=useState<StageKey|''>(''),[page,setPage]=useState<FunnelPage|null>(null);
  const more=useResource(page?JSON.stringify(page):null,s=>page?loadFunnelBoard(me,s,page):Promise.reject(new Error('no page')));
  const loaded=more.resource;
  useEffect(()=>{if(page&&loaded.status==='ready'){setState(old=>mergeFunnelPage(old,loaded.data));setPage(null);}},[page,loaded]);
  const column=(key:StageKey)=>state.columns.find(c=>c.stage_key===key),stageName=(key:StageKey)=>column(key)?.label??STAGE_DEFAULT_LABELS[key];
  const visible=state.cards.filter(c=>!filter||c.stage_key===filter);
  const available=state.columns.filter(c=>c.next_cursor!==null),allKnown=STAGE_KEYS.every(k=>column(k)?.cursorKnown===true),allCountsZero=STAGE_KEYS.every(k=>column(k)?.count===0);
  const stageCard=(k:StageKey)=>{const c=column(k);return <button type="button" key={k} data-stage={k} className="funnel-stage" aria-pressed={filter===k} onClick={()=>setFilter(old=>old===k?'':k)}><span>{stageName(k)}</span><strong>{c?.count==null?<Unavailable/>:num(c.count)}</strong></button>;};
  return <><div className="funnel-stage-grid">{STAGE_KEYS.filter(k=>k!=='lost'&&k!=='disqualified').map(stageCard)}</div>
    <section className="funnel-exits"><h3>المراحل غير النشطة</h3><div>{STAGE_KEYS.filter(k=>k==='lost'||k==='disqualified').map(stageCard)}</div></section>
    <div className="funnel-cache-note"><p className="funnel-note">قد تختلف أعداد الكاش عن مراحل الأسر المحملة أثناء تحديث البيانات.</p><details><summary>طريقة عرض الأعداد</summary><p className="funnel-note">الأعداد من السيرفر، والمرحلة الحالية من سجل الانتقالات. لا يتم حساب إجمالي المراحل من الصفحات الجزئية.</p></details></div>
    {state.columns.some(c=>c.scopeMismatch)&&<p className="funnel-note" role="status">بعض نتائج السيرفر خارج نطاق الحساب؛ تم استبعادها وأعداد صفحاتها غير متاحة.</p>}
    <section className="funnel-list"><header className="funnel-panel-head"><div><h3>قائمة الأسر</h3><p className="funnel-note">المرحلة الحالية حسب سجل الانتقالات، والمعروض من الصفحات المحملة فقط.</p></div><label>المرحلة الحالية<select value={filter} onChange={e=>setFilter(e.target.value as StageKey|'')}><option value="">كل المراحل</option>{STAGE_KEYS.map(k=><option key={k} value={k}>{stageName(k)}</option>)}</select></label></header>
      {visible.length?<><p className="funnel-note">الأسر المعروضة: {num(visible.length)}</p><FunnelRows cards={visible} showPriority={state.cards.some(c=>priorityLabel(c.priority)!==null)} stageName={stageName} showStep={canReadStep(me)}/></>:<div className="funnel-state"><strong>{!filter&&allCountsZero&&allKnown?'لا توجد أسر في المراحل':'لا توجد كروت محملة مطابقة'}</strong><EmptyState message="قد توجد نتائج في صفحات أخرى أو في انتظار تحديث الكاش."/></div>}
    </section>
    <section className="funnel-pagination"><h3>عرض المزيد من الأسر</h3><p className="funnel-note">التحميل حسب مرحلة الكاش في السيرفر، وليس الفلتر الحالي. الكروت تظهر حسب مرحلتها الفعلية.</p>
      {available.length>0&&<div className="funnel-page-buttons">{available.map(c=><button type="button" key={c.stage_key} className="funnel-secondary" disabled={page!==null} onClick={()=>{if(c.next_cursor)setPage({stage:c.stage_key,cursor:c.next_cursor});}}>عرض المزيد — {stageName(c.stage_key)}</button>)}</div>}
      {!allKnown&&<p className="funnel-note">حالة الصفحات الإضافية لبعض المراحل: <Unavailable/></p>}{!available.length&&allKnown&&<p className="funnel-note">لا توجد صفحات إضافية في الرد الحالي.</p>}
      {page&&loaded.status==='error'?<ErrorState message={loaded.message} retry={more.reload}/>:page&&<LoadingState/>}{page&&loaded.status==='error'&&<button type="button" className="funnel-secondary" onClick={()=>setPage(null)}>إلغاء تحميل الصفحة</button>}
    </section>
  </>;
}
