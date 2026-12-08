// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { Panel } from '../../../web/ui/Panel';
import { useState } from 'react';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { ResumeAfterReview } from '../../../web/ui/actions/ResumeAfterReview';
import type { Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { LABELS_STALE_MS, RECORD_STALE_MS, useResource } from '../../../web/useResource';
import { useMutation } from '../../../web/useMutation';
import { NameText, EmptyState, ErrorState, FilterBar, LoadingState, PageHeader, StatusBadge, UpdatingNotice, UnavailablePage } from '../../../web/ui/components';
import { ListView } from '../../../web/list/ListView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { FilterSelect, filterFacets, optionLabel, type FilterOption } from '../../../web/control-panel/FilterControls';
import { CheckField } from '../../../web/form';
import { labelFor } from '../../../web/labels';
import { useDirectory } from '../../../web/directory';
import { addDays, CAIRO_TZ, localDate } from '../../../shared/time';
import { getMyTeacher, listTeachers, readTeachers, type Teacher } from '../../teachers/ui/client';
import { bookingFamilies, bookingFamily, bookTrial, canAct, canBook, canReadTrialFamily, canRebook, changeTrial, getTrial, listTrials, readTrials, rebookTrial, trialLabels } from './client';
import { defaultList, isMinute, validList, type Action, type BookingFamily, type ListQuery, type Selection, type Trial } from './validation';
import { BookingForm } from './BookingForm';
import { GroupStatus, TrialDetail } from './TrialDetail';
import { TimeSide } from './TrialSlots';
import { DateField } from '../../../web/ui/components';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
import { LinkButton, AddButton } from '../../../web/ui/actions';
// مقياس 7 ديسمبر: محجوزة/اتأجلت تيل · حضرت أخضر · محضرتش أصفر · اتلغت أحمر.
const TRIAL_TONES: Record<string, 'info' | 'success' | 'warning' | 'danger'> = { booked: 'info', attended: 'success', no_show: 'warning', rescheduled: 'info', cancelled: 'danger' };
type View={kind:'list'|'create'}|{kind:'detail'|'rebook';id:string};
// م٤: القايمة/الحجز/التجربة/إعادة الحجز مسارات (`#/trials`, `#/trials/new`, `#/trials/<id>`, `#/trials/<id>?tab=rebook`).
export function Trials({me,record,rebook,onOpen,onCreate,onRebook,onBack}:{me:Me;record?:string;rebook?:boolean;onOpen:(id:string)=>void;onCreate:()=>void;onRebook:(id:string)=>void;onBack:()=>void}){
  const allowed=readTrials(me),ownScope=permissionScope(me,'trials.read')==='own',bookable=canBook(me);
  const view:View=record==='new'?{kind:'create'}:record?(rebook?{kind:'rebook',id:record}:{kind:'detail',id:record}):{kind:'list'};
  const [query,setQuery]=useState(()=>defaultList()),[ack,setAck]=useState<Trial|null>(null),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0),[refreshToken,setRefreshToken]=useState(0),[reviewing,setReviewing]=useState(false),[reviewQuery,setReviewQuery]=useState<ListQuery|null>(null);
  const mutation=useMutation(),busy=mutation.pending||mutation.uncertain;
  const ownRead=useResource(allowed&&ownScope?'trial-own-teacher':null,s=>getMyTeacher(me,s));
  const own=ownRead.resource.status==='ready'?ownRead.resource.data.teacher:null,scopeReady=allowed&&(!ownScope||!!own);
  const labels=useResource(allowed?'trial-labels':null,trialLabels,LABELS_STALE_MS),catalogs=labels.resource.status==='ready'?labels.resource.data:null;
  const teacherRead=useResource(scopeReady&&!ownScope&&readTeachers(me)?'trial-teachers':null,s=>listTeachers(me,'',s)),teachers=teacherRead.resource.status==='ready'?teacherRead.resource.data:own?[own]:[];
  const familyChoices=useResource(scopeReady&&bookable&&view.kind==='list'?'trial-family-filter':null,s=>bookingFamilies(me,undefined,s));
  const list=useResource(scopeReady&&validList(query)?'trial-list:'+JSON.stringify(query):null,s=>listTrials(me,query,own,s,true)),rows=list.resource.status==='ready'?list.resource.data:[];
  const names=useDirectory(me,rows.map(t=>t.family_id),false);
  const detailId=view.kind==='detail'||view.kind==='rebook'?view.id:null;
  // م٤: سجل التجربة — نسخة أقل من ٥ دقايق بتترسم من الكاش، والأقدم بتترسم مع مؤشر تحديث في الخلفية.
  const detail=useResource(scopeReady&&detailId?'trial:'+detailId:null,s=>getTrial(me,detailId!,own,s),RECORD_STALE_MS,true);
  const fetched=detail.resource.status==='ready'?detail.resource.data:null;
  const current=fetched&&ack&&ack.id===fetched.id&&ack.updated_at>=fetched.updated_at?ack:fetched;
  const familyRead=useResource(current&&canReadTrialFamily(me)?'trial-detail-family:'+current.family_id:null,s=>bookingFamily(me,current!.family_id,s)),family=familyRead.resource.status==='ready'?familyRead.resource.data:null;
  const reviewRead=useResource(scopeReady&&reviewing&&reviewQuery?'trial-review:'+JSON.stringify(reviewQuery):null,s=>listTrials(me,reviewQuery!,own,s));
  const reviewed=reviewing&&(reviewQuery?reviewRead.resource.status==='ready'&&(view.kind!=='rebook'||detail.resource.status==='ready'):detail.resource.status==='ready');
  function leave(go:()=>void){if(busy)return;setAck(null);setNotice('');setRevision(r=>r+1);setRefreshToken(0);go();}
  function changeFilter<K extends keyof ListQuery>(key:K,value:ListQuery[K]){if(busy)return;setQuery(q=>({...q,[key]:value}));}
  async function submit(operation:(signal:AbortSignal)=>Promise<Trial>,target:ListQuery|null){
    if(mutation.uncertain||mutation.pending)return;
    setReviewQuery(target);setReviewing(false);setNotice('');
    const result=await mutation.run(operation);
    if(result.status==='success'){
      setAck(result.data);setNotice('اتسجل الإجراء.');setRevision(r=>r+1);list.reload();familyRead.reload();onOpen(result.data.id);
    }else if(result.status==='uncertain'){setRevision(r=>r+1);}
    else if(result.status==='error'){
      if(result.code==='conflict'){setRefreshToken(r=>r+1);list.reload();if(detailId){setAck(null);if(view.kind==='rebook')leave(()=>onOpen(detailId));detail.reload();familyRead.reload();}}
      if(view.kind==='detail')setRevision(r=>r+1);
    }
  }
  function saveBooking(f:BookingFamily|null,childId:string,selection:Selection,teacher:Teacher){
    if(!isMinute(selection.starts_at))return;
    const day=localDate(new Date(selection.starts_at),CAIRO_TZ),target:ListQuery={...defaultList(),from:day,to:addDays(day,1),teacher_id:teacher.id,limit:200};
    if(view.kind==='create'&&bookable&&f)void submit(s=>bookTrial(me,f,childId,selection,teacher,s),target);
    else if(view.kind==='rebook'&&current&&canRebook(me,current,own,rows,family))void submit(s=>rebookTrial(me,current,own,rows,family,selection,teacher,s),target);
  }
  function action(a:Action){if(!current||!canAct(me,current,own,a.kind))return;void submit(s=>changeTrial(me,current,own,a,s),null);}
  function review(){if(!mutation.uncertain||mutation.pending)return;setReviewing(true);setAck(null);if(reviewQuery)reviewRead.reload();if(detailId)detail.reload();}
  function finishReview(){if(!reviewed||mutation.pending)return;mutation.resetAfterReview();setReviewing(false);setRevision(r=>r+1);/* المراجعة بتخرج من الشاشة حتى لو العملية لسه غير مؤكدة */ if(reviewQuery){setQuery(reviewQuery);list.reload();onBack();}setReviewQuery(null);}
  const familyOptions = familyChoices.resource.status === 'ready' ? familyChoices.resource.data.families : undefined;
  const statusOptions:FilterOption[]=catalogs?catalogs.trial_statuses.map(l=>({value:l.key,label:l.label})):[];
  const teacherOptions:FilterOption[]=teachers.map(t=>({value:t.id,label:t.name,dir:'auto'}));
  const familyFilterOptions:FilterOption[]=(familyOptions??[]).map(f=>({value:f.id,label:f.parent_name??'بدون اسم',dir:'auto'}));
  const showTeacher=!ownScope&&readTeachers(me);
  const facets=scopeReady&&view.kind==='list'&&catalogs?filterFacets([
    {id:'status',label:'الحالة',value:query.status,display:optionLabel(statusOptions,query.status),onRemove:()=>changeFilter('status','')},
    ...(showTeacher?[{id:'teacher_id',label:'المدرس',value:query.teacher_id,display:optionLabel(teacherOptions,query.teacher_id),onRemove:()=>changeFilter('teacher_id','')}]:[]),
    ...(familyOptions?[{id:'family_id',label:'الأسرة',value:query.family_id,display:optionLabel(familyFilterOptions,query.family_id),onRemove:()=>changeFilter('family_id','')}]:[]),
    {id:'waiting_group_link',label:'مستني جروب واتساب التجربة',value:query.waiting_group_link,display:'نعم',onRemove:()=>changeFilter('waiting_group_link','')},
  ]):undefined;
  const filters = scopeReady && view.kind === 'list' && catalogs ? <FilterBar><DateField label="من (القاهرة)" value={query.from} disabled={busy} onChange={v=>changeFilter('from',v)}/><DateField label="إلى قبل (القاهرة)" value={query.to} disabled={busy} onChange={v=>changeFilter('to',v)}/>
      <FilterSelect label="الحالة" value={query.status} disabled={busy} options={statusOptions} allLabel="كل الحالات" onChange={v=>changeFilter('status',v)}/>
      {showTeacher&&<FilterSelect label="المدرس" value={query.teacher_id} disabled={busy} options={teacherOptions} allLabel="كل المدرسين" onChange={v=>changeFilter('teacher_id',v)}/>}
      {familyOptions&&<FilterSelect label="الأسرة (الأسر المتاحة في الصفحة الأولى)" value={query.family_id} disabled={busy} options={familyFilterOptions} allLabel="كل الأسر" onChange={v=>changeFilter('family_id',v)}/>}
      <CheckField ariaLabel="مستني جروب واتساب التجربة" label="مستني جروب واتساب التجربة" disabled={busy} checked={query.waiting_group_link==='true'} onChange={v=>changeFilter('waiting_group_link',v?'true':'')}/><RefreshButton onClick={list.reload} target="التجارب" busy={busy} /></FilterBar> : undefined;
  // زرار الإضافة في التولبار (قرار ٨ ديسمبر ٢٠٢٦)؛ من غير شِل بيترسم جنب الفلاتر زي ما هي.
  const addAction = view.kind==='list'&&bookable?<AddButton noun="تجربة" busy={busy} onClick={()=>leave(onCreate)}/>:undefined;
  const registered = useToolbar({ filters, facets, actions: addAction }, JSON.stringify([bookable, allowed, scopeReady, view.kind, query, busy, catalogs, teachers, familyOptions, ownScope, readTeachers(me)]));
  if(!allowed)return <UnavailablePage variant="section" need="محتاجة صلاحية قراءة التجارب." />;
  return <section className="coordination-trials"><PageHeader/>
    {me.user.role==='sales'&&<p className="hint">التجارب الحالية بتظهر لكل الأسر. الحجز الجديد وتفاصيل الأسرة في نطاق الأسر المسندة لحسابك فقط. إعادة الحجز والإجراءات على التجارب الموجودة تفضل حسب صلاحياتك.</p>}
    {notice&&<p role="status">{notice}</p>}{mutation.message&&<ErrorState code={mutation.code}/>}
    {mutation.uncertain&&<Panel ><h3>مراجعة نتيجة العملية</h3><p>راجع البيانات الحالية قبل أي محاولة تانية. متكررش إجراء ممكن يكون اتنفذ.</p><ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="مراجعة البيانات من السيستم" action={{ visible: true, allowed: !mutation.pending }} onClick={review} />
      {reviewing&&reviewQuery&&reviewRead.resource.status==='loading'&&<LoadingState/>}{reviewing&&reviewQuery&&reviewRead.resource.status==='error'&&<ErrorState code={reviewRead.resource.code} read network={reviewRead.resource.network} retry={review}/>}
      {reviewing&&reviewQuery&&reviewRead.resource.status==='ready'&&<><p className="hint">نتائج يوم الحجز والمدرس المطلوبين. الحد 200. عدم ظهور تجربة مش دليل إن الحجز فشل.</p><ListView label="مراجعة الحجوزات" rows={reviewRead.resource.data} rowKey={trial=>trial.id} tableLayout="responsive" empty={<EmptyState message="مفيش تجارب مطابقة للاختيار ده."/>} columns={[
        { key: 'cairo', label: 'التجربة (القاهرة)', render: trial => <TimeSide side={trial.cairo}/> },
        { key: 'child', label: 'الطفل', render: trial => <NameText>{trial.child_name??'مش متاح'}</NameText> },
        { key: 'status', label: 'الحالة', render: trial => catalogs ? labelFor(catalogs.trial_statuses,trial.status) : 'مش متاح' },
      ]}/></>}
      {reviewed&&<ResumeAfterReview kind="edit" onResume={finishReview}/>}</Panel>}
    {view.kind!=='list'&&<LinkButton type="button" disabled={busy} onClick={()=>leave(onBack)}>رجوع للتجارب</LinkButton>}
    {ownRead.resource.status==='loading'&&<LoadingState/>}{ownRead.resource.status==='error'&&<ErrorState code={ownRead.resource.code} read network={ownRead.resource.network} retry={ownRead.reload}/>}
    {labels.resource.status==='loading'&&<LoadingState/>}{labels.resource.status==='error'&&<ErrorState code={labels.resource.code} read network={labels.resource.network} retry={labels.reload}/>}
    {teacherRead.resource.status==='error'&&<ErrorState code={teacherRead.resource.code} read network={teacherRead.resource.network} retry={teacherRead.reload}/>}
    {scopeReady&&view.kind==='list'&&catalogs&&<><p className="hint">الفترة الافتراضية اليوم إلى +7 أيام بتوقيت القاهرة. تاريخ النهاية مش شامل. حد القائمة {query.limit} تجربة.</p>
      {!registered && addAction}{!registered && filters}
      {!validList(query)&&<ErrorState message="راجع فلاتر البحث والتواريخ."/>}{list.resource.status==='loading'&&<LoadingState/>}{list.resource.status==='error'&&<ErrorState code={list.resource.code} read network={list.resource.network} retry={list.reload}/>}
      {list.resource.status==='ready'&&<>{rows.length>=query.limit&&<p className="hint">النتائج محدودة. ضيّق فترة البحث أو الفلاتر لعرض باقي التجارب.</p>}{!rows.length?<EmptyState/>:<ListView label="قائمة التجارب" rows={rows} rowKey={t=>t.id} tableLayout="responsive" columns={[
      { key:'cairo', label:'القاهرة', render:t=><><TimeSide side={t.cairo}/></> },
      { key:'client', label:'توقيت الأسرة', render:t=><><TimeSide side={t.client}/></> },
      { key:'child_family', label:'الطفل / الأسرة', render:t=><>{names.child(t.family_id,t.child_id)?<><span className="cell-main"><bdi>{names.child(t.family_id,t.child_id)}</bdi></span>{names.family(t.family_id)?.parent_name&&<span className="cell-sub">أسرة <bdi>{names.family(t.family_id)!.parent_name}</bdi></span>}</>:<span data-id={t.family_id+' / '+t.child_id}>مش متاح</span>}</> },
      { key:'teacher', label:'المدرس', render:t=><><NameText>{teachers.find(x=>x.id===t.teacher_id)?.name??('…'+t.teacher_id.slice(-6))}</NameText></> },
      { key:'status', label:'الحالة وجروب الواتساب', render:t=><><StatusBadge tone={TRIAL_TONES[t.status]}>{labelFor(catalogs.trial_statuses,t.status)}</StatusBadge><GroupStatus trial={t}/></> },
      { key:'report', label:'التقرير', render:t=><>{t.report?'مسجل':'لسه مفيش تقرير'}</> },
      { key:'trial', label:'التجربة', render:t=><><LinkButton type="button" data-id={t.id} aria-label={"فتح التجربة: "+(names.child(t.family_id,t.child_id)??"طفل بدون اسم")} disabled={busy} onClick={()=>leave(()=>onOpen(t.id))}>فتح التجربة</LinkButton></> }
    ]}/>}</>}
    </>}
    {scopeReady&&view.kind==='create'&&bookable&&<BookingForm key={'create:'+revision} me={me} teachers={teachers} knownFamily={null} busy={busy} refreshToken={refreshToken} onSave={saveBooking} onCancel={()=>leave(onBack)}/>}
    {scopeReady&&detailId&&<>{detail.resource.status==='loading'&&<LoadingState/>}{detail.resource.status==='error'&&<ErrorState code={detail.resource.code} read network={detail.resource.network} retry={mutation.uncertain?review:detail.reload}/>}
      {current&&catalogs&&view.kind==='detail'&&<><UpdatingNotice show={detail.refreshing}/><RefreshButton target="التجربة" busy={busy} onClick={()=>{setAck(null);detail.reload();familyRead.reload();}} /><TrialDetail key={current.id+':'+revision} me={me} trial={current} own={own} known={rows} family={family} teachers={teachers} labels={catalogs} busy={busy} onAction={action} onRebook={()=>{if(canRebook(me,current,own,rows,family))leave(()=>onRebook(current.id));}}/></>}
      {current&&view.kind==='rebook'&&canRebook(me,current,own,rows,family)&&<BookingForm key={current.id+':'+revision} me={me} teachers={teachers} old={current} knownFamily={family} busy={busy} refreshToken={refreshToken} onSave={saveBooking} onCancel={()=>leave(()=>onOpen(current.id))}/>}
      {current&&view.kind==='rebook'&&!canRebook(me,current,own,rows,family)&&<ErrorState message="مينفعش تعيد الحجز والتجربة في حالتها دي. راجع حالة التجربة."/>}
    </>}
  </section>;
}
