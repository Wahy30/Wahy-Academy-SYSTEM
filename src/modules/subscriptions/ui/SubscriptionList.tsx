import { ActionButton, EmptyState, ErrorState, FilterBar, LabelSelect, LoadingState, SearchSelect, StatusBadge, StatusPill, LinkButton, AddButton, type SearchSelectOption } from '../../../web/ui';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Me } from '../../../web/api';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { FilterInput, FilterSelect, filterFacets, optionLabel, type FilterOption } from '../../../web/control-panel/FilterControls';
import { Pager, rangeText } from '../../../web/control-panel/Pager';
import { formatDate } from '../../../web/format';
import { useDirectory } from '../../../web/directory';
import { labelFor } from '../../../web/labels';
import { LIST_LIMIT_MAX, SUBSCRIPTION_STATUS_KEYS, SUBSCRIPTION_TONES } from '../keys';
import { MoneyDisplay } from './MoneyDisplay';
import { getFamily, listFamilies, listSubscriptions, readFamilyNames, seeMoney } from './client';
import { validLimit, validSubscriptionQuery } from './validation';
import type { Limited, Subscription, SubscriptionCursor, SubscriptionLabels, SubscriptionQuery } from './types';
const RESERVATION_OPTIONS:FilterOption[]=[{value:'held',label:'محجوز'},{value:'released',label:'اتحرر'}];
export function SubscriptionFilters({me,query,labels,onApply,onCreate}:{me?:Me;query:SubscriptionQuery;labels:SubscriptionLabels;onApply:(q:SubscriptionQuery)=>void;onCreate?:()=>void}){
  const teachers=useDirectory(me,[]).teacherList();
  const [draft,setDraft]=useState(query),[invalid,setInvalid]=useState<string|null>(null);
  function update<K extends keyof SubscriptionQuery>(k:K,v:SubscriptionQuery[K]){setDraft(d=>({...d,[k]:v}));}
  // ٩ ديسمبر ٢٠٢٦ (QA): «حد النتائج» الغلط (0 · -5 · فاضي · 1.5 · 201) كان بيطلع «راجع الفلاتر وحد النتائج»
  // بعيد عن الحقل، فالموظف كان بيقراها كإن الصفحة رجّعت الصفوف القديمة بصمت. الرسالة بقت بتسمّي الحقل والمدى.
  function submit(e:FormEvent){e.preventDefault();
    if(!validLimit(draft.limit)){setInvalid(`حد النتائج لازم يكون رقم صحيح من 1 لـ${LIST_LIMIT_MAX}.`);return;}
    if(!validSubscriptionQuery(draft)){setInvalid('راجع الفلاتر: رقم الاشتراك لازم يكون بالشكل SUB/2026/00001.');return;}
    setInvalid(null);onApply(draft);}
  const limitInvalid=!!invalid&&!validLimit(draft.limit);
  const statusOptions:FilterOption[]=SUBSCRIPTION_STATUS_KEYS.map(k=>({value:k,label:labelFor(labels.subscription_statuses,k)}));
  // The selected teacher stays selectable even when it is not in the directory page (same as before).
  const teacherOptions=(selected:string):FilterOption[]=>[...teachers.map(t=>({value:t.id,label:t.name})),...(selected&&!teachers.some(t=>t.id===selected)?[{value:selected,label:'المدرس المختار مش في القايمة'}]:[])];
  const clear=(k:'status'|'pause_reservation_state'|'teacher_id'|'child_id'|'family_id'|'reference')=>()=>{const q={...query,[k]:''};setDraft(q);onApply(q);};
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك): فلتر الأسرة والطفل بقى بحث بالاسم على الكومبوننت الموحّد — الموظف كان
  // لازم يعرف معرّف داخلي عشان يستخدمه، وده مستحيل في الشغل اليومي. الأسرة بالاسم (وبتطابق اسم الطفل كمان)،
  // والطفل بيتختار من أطفال الأسرة المختارة. الحساب اللي مالهوش `families.read` بيفضل على خانة المعرّف.
  const canSearchFamilies=!!me&&readFamilyNames(me);
  const [familyName,setFamilyName]=useState<string|null>(null),[childName,setChildName]=useState<string|null>(null);
  const [kids,setKids]=useState<{id:string;name:string|null}[]>([]);
  const loadFamilies=useCallback(async(query:string,signal:AbortSignal,cursor?:string)=>{
    const page=await listFamilies(me!,{stage:'',phone:'',name:query||undefined,cursor},signal);
    const options:SearchSelectOption[]=page.families.map(f=>({key:f.id,label:(f.parent_name??'أسرة بدون اسم')+(f.matched_child?' · طفل: '+f.matched_child:''),dir:'auto' as const}));
    return {options,nextCursor:page.next_cursor};
  },[me]);
  useEffect(()=>{
    const id=draft.family_id;
    if(!canSearchFamilies||!id){setKids([]);return;}
    const ctrl=new AbortController();
    getFamily(me!,id,ctrl.signal).then(f=>setKids(f.children.map(c=>({id:c.id,name:c.name}))),()=>setKids([]));
    return ()=>ctrl.abort();
  },[draft.family_id,me,canSearchFamilies]);
  const facets=filterFacets([
    {id:'status',label:'الحالة',value:query.status,display:optionLabel(statusOptions,query.status),onRemove:clear('status')},
    {id:'pause_reservation_state',label:'حجز المكان',value:query.pause_reservation_state,display:optionLabel(RESERVATION_OPTIONS,query.pause_reservation_state),onRemove:clear('pause_reservation_state')},
    {id:'teacher_id',label:'المدرس',value:query.teacher_id,display:optionLabel(teacherOptions(query.teacher_id),query.teacher_id),onRemove:clear('teacher_id')},
    {id:'child_id',label:'الطفل',value:query.child_id,display:childName??undefined,onRemove:clear('child_id')},
    {id:'family_id',label:'الأسرة',value:query.family_id,display:familyName??undefined,onRemove:clear('family_id')},
    // ٠٢٠٧ (قرار المالك): الموظف بيدوّر بالرقم اللي الأسرة بتقوله في التليفون — بحث من السيرفر مش فلتر محلي.
    {id:'reference',label:'رقم الاشتراك',value:query.reference,display:query.reference,onRemove:clear('reference')},
  ]);
  const filters = <form noValidate onSubmit={submit}><FilterBar><FilterSelect label="الحالة" value={draft.status} options={statusOptions} allLabel="كل الحالات" onChange={v=>update('status',v)}/>
    <FilterSelect label="حجز المكان" value={draft.pause_reservation_state} options={RESERVATION_OPTIONS} allLabel="الكل" onChange={v=>update('pause_reservation_state',v as SubscriptionQuery['pause_reservation_state'])}/>
    {teachers.length>0?<FilterSelect label="المدرس" value={draft.teacher_id} options={teacherOptions(draft.teacher_id)} allLabel="كل المدرسين" onChange={v=>update('teacher_id',v)}/>:<FilterInput label="معرف المدرس" dir="ltr" value={draft.teacher_id} onChange={v=>update('teacher_id',v)}/>}{canSearchFamilies?<><SearchSelect label="الأسرة" emptyLabel="كل الأسر" placeholder="اكتب اسم الأسرة أو الطفل" value={draft.family_id} selectedLabel={familyName} onChange={v=>{const label=v?(kids.length?'':null):null;update('family_id',v);update('child_id','');setFamilyName(label);setChildName(null);}} load={loadFamilies}/>
      <LabelSelect label="الطفل" emptyLabel="كل الأطفال" value={draft.child_id} disabled={!draft.family_id} onChange={v=>{update('child_id',v);setChildName(kids.find(k=>k.id===v)?.name??null);}} options={kids.map(k=>({key:k.id,label:k.name??'طفل بدون اسم',dir:'auto' as const}))}/></>:<>{(['child_id','family_id'] as const).map((k,i)=><FilterInput key={k} label={['معرف الطفل','معرف الأسرة'][i]} dir="ltr" value={draft[k]} onChange={v=>update(k,v)}/>)}</>}
    <FilterInput label="رقم الاشتراك" dir="ltr" placeholder="SUB/2026/00001" value={draft.reference} onChange={v=>update('reference',v.trim().toUpperCase())}/>
    <FilterInput label="حد النتائج" type="number" inputMode="numeric" min={1} max={LIST_LIMIT_MAX} value={draft.limit} invalid={limitInvalid} onChange={v=>update('limit',Number(v))}/><ActionButton shape="legacy" reasonVisible={false} type="submit" className="primary-action" label={<>عرض النتائج</>} /></FilterBar>{invalid&&<ErrorState message={invalid}/>}</form>;
  const registered = useToolbar({ filters, facets, actions: onCreate ? <AddButton noun="اشتراك" onClick={onCreate} /> : undefined }, JSON.stringify([draft, query, invalid, labels.subscription_statuses, teachers, !!onCreate]));
  return registered ? null : filters;
}
export function SubscriptionList({me,data,labels,onOpen}:{me:Me;data:Limited<Subscription,SubscriptionCursor>;labels:SubscriptionLabels;onOpen:(id:string)=>void}){
  const names=useDirectory(me,data.rows.map(s=>s.family_id));
  const columns: ListColumn<Subscription>[] = [
    // زي أودو (طلب أحمد 7 ديسمبر): تاريخ البداية أول، والسيرفر بيرتب الأحدث بداية الأول (start_date DESC, id DESC).
    {key:'start',label:'البداية',render:s=>formatDate(s.start_date)}, {key:'end',label:'النهاية',render:s=>s.end_date?formatDate(s.end_date):'مفتوح'},
    // ٩ ديسمبر ٢٠٢٦: العمود كان بيقول «مش متاح» وهو لسه بيحمّل — النص ده بيكذب على الموظف لحظة كاملة.
    {key:'child',label:'الطالب',render:s=>{const child=names.child(s.family_id,s.child_id),family=names.family(s.family_id);return child?<><span className="cell-main"><bdi>{child}</bdi></span>{family?.parent_name&&<span className="cell-sub">أسرة <bdi>{family.parent_name}</bdi></span>}</>:names.familiesReady?<span className="muted" data-label="طفل" data-id={s.child_id}>مش متاح</span>:<LoadingState variant="text" as="span" className="muted"/>;}},
    {key:'teacher',label:'المدرس',render:s=>{const teacher=names.teacher(s.teacher_id);return teacher?<bdi>{teacher}</bdi>:names.teachersReady?<span className="muted" data-label="مدرس" data-id={s.teacher_id}>مش متاح</span>:<LoadingState variant="text" as="span" className="muted"/>;}},
    {key:'package',label:'الباقة',render:s=>s.package?labelFor(labels.packages,s.package.key):'مش متاح'}, {key:'status',label:'الحالة',render:s=><StatusPill tone={SUBSCRIPTION_TONES[s.status]}>{labelFor(labels.subscription_statuses,s.status)}</StatusPill>},
  ];
  if(seeMoney(me)) columns.push({key:'amount',label:'المبلغ المتفق عليه',render:s=><MoneyDisplay me={me} amount={s.agreed_amount} currency={s.currency}/>});
  columns.push({key:'open',label:'رقم الاشتراك',render:s=>{const child=names.child(s.family_id,s.child_id),openLabel='فتح اشتراك '+(child??'مش متاح')+(s.package?' — '+labelFor(labels.packages,s.package.key):'');return <LinkButton type="button" className="ref-link" data-id={s.id} title={openLabel} aria-label={openLabel} onClick={()=>onOpen(s.id)}>{s.reference?<bdi dir="ltr">{s.reference}</bdi>:'فتح الاشتراك'}</LinkButton>;},renderText:s=>{const child=names.child(s.family_id,s.child_id);return (s.reference??'')+(s.reference?' · ':'')+(child??'مش متاح')+(s.package?' — '+labelFor(labels.packages,s.package.key):'');}});
  return <>{!data.rows.length?<EmptyState/>:<ListView label="قائمة الاشتراكات" rows={data.rows} rowKey={s=>s.id} columns={columns} tableLayout="responsive"/>}</>;
}

/** ترقيم قائمة الاشتراكات: صفحة واحدة في المرة بمؤشر السيرفر (start_date,id) — «1-100 من 153» وأسهم،
 *  مفيش «ضيّق الفلاتر» ولا «عرض المزيد» (قرار المالك ٨ ديسمبر ٢٠٢٦: السيستم مبيطلبش من الموظف يعمل شغل السيستم).
 *  الإجمالي جاي من السيرفر ومحسوب قبل شرط المؤشر، فبيفضل ثابت على كل الصفحات. */
export function PagedSubscriptions({me,base,query,labels,onOpen}:{me:Me;base:Limited<Subscription,SubscriptionCursor>;query:SubscriptionQuery;labels:SubscriptionLabels;onOpen:(id:string)=>void}){
  type Pg={after:SubscriptionCursor|undefined;offset:number};
  const [st,setSt]=useState<{base:Limited<Subscription,SubscriptionCursor>;rows:Subscription[];next:SubscriptionCursor|undefined;pages:Pg[];busy:boolean;error:boolean}|null>(null);
  const run=useRef(0);
  const cur=st&&st.base===base?st:{base,rows:base.rows??[],next:base.next,pages:[{after:undefined,offset:0}],busy:false,error:false};
  const go=async(pages:Pg[])=>{
    if(cur.busy)return;const mine=++run.current,ctrl=new AbortController();
    setSt({...cur,busy:true,error:false});
    try{
      const page=await listSubscriptions(me,query,ctrl.signal,pages[pages.length-1]!.after);
      if(mine!==run.current)return;
      setSt({base,rows:page.rows,next:page.next,pages,busy:false,error:false});
    }catch{if(mine===run.current)setSt({...cur,busy:false,error:true});}
  };
  const rows=cur.rows??[],last=cur.pages[cur.pages.length-1]!;
  // ٩ ديسمبر ٢٠٢٦ (QA): آخر صفحة بتبقى مليانة بالظبط (ليميت ١ على «متوقف»، أو إجمالي من مضاعفات الليميت)،
  // فالسيرفر بيرجّع مؤشر لصفحة تالية فاضية — «التالي» بيفضل شغال وبعدها جدول فاضي. الإجمالي هو اللي
  // بيقول الحقيقة: مفيش صف بعد آخر صف، مهما كان المؤشر شايل.
  const more=!!cur.next&&(cur.base.total===undefined||last.offset+rows.length<cur.base.total);
  // آخر القايمة بيتقال بالكلام مش بس بتعطيل السهم (قاعدة ٤، ٨ ديسمبر ٢٠٢٦).
  const note=!more?(cur.pages.length>1||cur.base.total===undefined?'دي آخر صفحة':undefined):undefined;
  return <><SubscriptionList me={me} data={{...cur.base,rows}} labels={labels} onOpen={onOpen}/>
    <Pager label={rangeText(rows.length?last.offset+1:0,last.offset+rows.length,cur.base.total)} canPrev={cur.pages.length>1} canNext={more} prevReason={cur.busy?'بيتم تحميل الصفحة':null} nextReason={cur.busy?'بيتم تحميل الصفحة':null} note={note} onPrev={()=>{if(cur.pages.length>1)void go(cur.pages.slice(0,-1));}} onNext={()=>{if(cur.next)void go([...cur.pages,{after:cur.next,offset:last.offset+rows.length}]);}}/>
    {cur.error&&<p role="alert" className="hint">تعذر تحميل الصفحة. اضغط نفس السهم تاني — الصفحة اللي انت عليها ما اتغيرتش.</p>}</>;
}
