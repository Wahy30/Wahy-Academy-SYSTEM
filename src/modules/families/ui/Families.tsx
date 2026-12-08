import { useEffect, useRef, useState } from 'react';
import { SearchInput, useDebouncedValue } from '../../../web/search';
import type { Me } from '../../../web/api';
import { useMutation } from '../../../web/useMutation';
import { useConfirm } from '../../../web/ui/dialog';
import { LABELS_STALE_MS, FINANCE_STALE_MS, useResource } from '../../../web/useResource';
import { NameText, EmptyState, ErrorState, FilterBar, LabelSelect, LoadingState, PageHeader, StatusBadge } from '../../../web/ui/components';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { useToolbar, type ViewMode } from '../../../web/shell/ControlPanel';
import { cairoDay, formatDate, formatInstant, formatInstantShort } from '../../../web/format';
import { labelFor, nextStepLabel } from '../../../web/labels';
import { FamilyForm } from './FamilyForm';
import { FamilyDetail } from './FamilyDetail';
import { autoOpenMatch, createFamily, FAMILY_PAGE_SIZE, familyLabels, inFamilyScope, listFamilies, lostFamilies, lookupPhone, readFamilies, seePhones, writeFamilies, PRIORITY_LABELS, type FamilyLabels } from './client';
import { ActionButton, LinkButton, AddButton, RefreshButton } from '../../../web/ui/actions';

function FamilyList({me,labels,onOpen,onCreate,onImport}:{me:Me;labels:FamilyLabels|null;onOpen:(id:string)=>void;onCreate:()=>void;onImport:()=>void}){
  const phones=seePhones(me),canImport=me.permissions.includes('imports.manage'),[stage,setStage]=useState(''),[nameInput,setNameInput]=useState(''),[phoneInput,setPhoneInput]=useState(''),[cursors,setCursors]=useState<string[]>([]),[mode,setMode]=useState<ViewMode>('list');
  const cursor=cursors.at(-1);
  // بحث الاسم والرقم بالكومبوننت المشترك: debounce واحد، والفلترة على السيرفر على كل الأسر.
  const nameSearch=useDebouncedValue(nameInput.trim()),phoneSearch=useDebouncedValue(phones?phoneInput:'');
  useEffect(()=>{setCursors([]);},[stage,nameSearch,phoneSearch]);
  const {resource,reload}=useResource(readFamilies(me)?JSON.stringify([stage,nameSearch,phoneSearch,cursor??null]):null,s=>listFamilies(me,{stage,name:nameSearch,phone:phoneSearch,cursor},s),FINANCE_STALE_MS);
  const filtering=!!(stage||nameSearch||phoneSearch);
  // نتيجة واحدة بس هي اللي تفتح لوحدها (قرار ٤/٤) — ممنوع فتح أول نتيجة من قايمة.
  const autoOpened=useRef('');
  useEffect(()=>{
    if(resource.status!=='ready'||!(nameSearch||phoneSearch))return;
    const rows=resource.data.families.filter(f=>inFamilyScope(me,f));
    if(rows.length!==1)return;
    // بحث جزئي بيسيب القايمة المفلترة زي ما هي؛ الفتح لوحده للاسم الكامل أو الرقم الكامل (QA 5 ديسمبر).
    if(!autoOpenMatch(rows[0]!,nameSearch,phoneSearch))return;
    const key=JSON.stringify([stage,nameSearch,phoneSearch,cursor??null]);
    if(autoOpened.current===key)return;
    autoOpened.current=key;onOpen(rows[0]!.id);
  },[resource,me,onOpen,stage,nameSearch,phoneSearch,cursor]);
  const pageData = resource.status==='ready' ? resource.data : null;
  const rowsReady = (pageData?.families ?? []).filter(f=>inFamilyScope(me,f)); // استجابة ناقصة من الـAPI ما تكسرش الصفحة
  const pageNo = cursors.length, pageSize = rowsReady.length || FAMILY_PAGE_SIZE;
  useToolbar({
    // قرار المنسق 5 ديسمبر: الاستيراد الجماعي مالك/أدمن بس — الزرار بيختفي عن المبيعات (بإذن imports.manage) مش بيتعطّل.
    actions: <><AddButton noun="أسرة" onClick={onCreate}/>{canImport&&<ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>استيراد</>} onClick={onImport} />}</>,
    search: { label: 'بحث باسم الأسرة أو الطفل', value: nameInput, onChange: setNameInput, placeholder: 'اكتب اسم الأسرة أو الطفل' },
    filters: <>{labels&&<LabelSelect label="المرحلة" value={stage} options={labels.stages} onChange={v=>setStage(v)}/>}{phones&&<SearchInput label="بحث برقم التواصل" value={phoneInput} onChange={setPhoneInput} numeric placeholder="اكتب جزء من الرقم"/>}<RefreshButton onClick={reload} /></>,
    view: { mode, available: ['list', 'kanban'], onChange: setMode },
    pager: { from: pageNo*FAMILY_PAGE_SIZE + 1, to: pageNo*FAMILY_PAGE_SIZE + rowsReady.length, total: pageData?.total, canPrev: cursors.length>0, canNext: !!pageData?.next_cursor, onPrev: () => setCursors(c=>c.slice(0,-1)), onNext: () => { const n=pageData?.next_cursor; if(n) setCursors(c=>[...c,n]); } },
  }, JSON.stringify([stage, nameInput, phoneInput, cursors.length, resource.status, rowsReady.length, pageData?.total ?? null, pageData?.next_cursor ?? null, mode, !!labels]));
  return <>
    {resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>}
    {resource.status==='ready'&&(()=>{const rows=(resource.data.families ?? []).filter(f=>inFamilyScope(me,f));
      // زي أودو (طلب أحمد 7 ديسمبر): تاريخ الإضافة أول عمود، والسيرفر بيرتب الأحدث الأول (f.id DESC = ترتيب الإنشاء).
      const columns: ListColumn<(typeof rows)[number]>[] = [{key:'created',label:'تاريخ الإضافة',headerClassName:'families-created',cellClassName:'families-created',render:f=>formatDate(cairoDay(f.created_at)||null,'مش متاح')},{key:'family',label:'الأسرة',headerClassName:'families-name',cellClassName:'families-name',render:f=><><LinkButton type="button" onClick={()=>onOpen(f.id)}><NameText>{f.parent_name??'أسرة بدون اسم'}</NameText></LinkButton>{f.matched_child&&<p className="hint">الطفل: <NameText>{f.matched_child}</NameText>{phones&&f.primary_phone?' · آخر 4 أرقام: '+f.primary_phone.replace(/[^0-9]/g,'').slice(-4):''}</p>}</>}];
      if(phones) columns.push({key:'phone',label:'رقم التواصل',dir:'ltr',render:f=>f.primary_phone??'مش محدد'});
      columns.push({key:'stage',label:'المرحلة',render:f=>labels?labelFor(labels.stages,f.stage_key):'…'},{key:'priority',label:'الأولوية',render:f=>(f.priority&&PRIORITY_LABELS[f.priority])||'مش محددة'});
      if(phones) columns.push({key:'next',label:'الخطوة التالية',render:f=>nextStepLabel(f.next_step)||'مش محدد'});
      columns.push({key:'followup',label:'المتابعة (القاهرة)',render:f=>formatInstantShort(f.next_step_at,undefined,'مفيش متابعة')},{key:'flags',label:'الحالة',render:f=>!f.contact_opt_out&&!f.out_of_market?'بدون علامات':<>{f.contact_opt_out&&<StatusBadge tone="warning">عدم التواصل</StatusBadge>} {f.out_of_market&&<StatusBadge tone="neutral">خارج السوق</StatusBadge>}</>});
      return <>{rows.length===0?<EmptyState message={filtering?'مفيش أسر مطابقة للبحث.':undefined}/>:<div className={mode==='kanban'?'families-table force-cards':'families-table'}><ListView label="الأسر" rows={rows} rowKey={f=>f.id} columns={columns} tableLayout="responsive"/></div>}{resource.data.total!==undefined&&<p className="hint" role="status">الإجمالي بالفلتر الحالي: {new Intl.NumberFormat('ar-EG-u-nu-latn').format(resource.data.total)} أسرة.</p>}</>;
    })()}</>;
}
function LostFamilies({me,labels,onOpen}:{me:Me;labels:FamilyLabels|null;onOpen:(id:string)=>void}){
  const {resource,reload}=useResource(readFamilies(me)?'lost-families':null,s=>lostFamilies(me,s)),phones=seePhones(me);
  type LostRow = Awaited<ReturnType<typeof lostFamilies>>[number];
  const columns: ListColumn<LostRow>[] = [{key:'family',label:'الأسرة',render:f=><LinkButton type="button" onClick={()=>onOpen(f.id)}><NameText>{f.parent_name??'أسرة بدون اسم'}</NameText></LinkButton>},{key:'stage',label:'المرحلة',render:f=>labels?labelFor(labels.stages,f.stage_key):'…'},{key:'source',label:'المصدر',render:f=>labels?labelFor(labels.sources,f.source_key):'…'},{key:'reason',label:'السبب',render:f=>f.lost_reason==='assignee_inactive'?'المسؤول مش نشط':f.lost_reason==='next_step_overdue'?'موعد متابعة فات':'سبب مش متاح'}];
  if(phones) columns.push({key:'next',label:'الخطوة التالية',render:f=>nextStepLabel(f.next_step)||'مش محدد'});
  columns.push({key:'due',label:'الموعد (القاهرة)',render:f=>formatInstant(f.next_step_at,undefined,'مفيش متابعة')});
  return <><p className="hint">القائمة من النظام: موعد متابعة فات أو مسؤول مش نشط. بتظهر لحد 200 أسرة، ومش بتعني مرحلة الخسارة.</p><RefreshButton onClick={reload} target="المتابعات" />{resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>} {resource.status==='ready'&&(resource.data.length===0?<EmptyState message="مفيش متابعات متأخرة."/>:<ListView label="عملاء يحتاجون متابعة" rows={resource.data} rowKey={f=>f.id} columns={columns} tableLayout="plain"/>)}</>;
}
function CreateFamily({me,labels,onOpen,onBack}:{me:Me;labels:FamilyLabels;onOpen:(id:string)=>void;onBack:()=>void}){
  const mutation=useMutation(),[duplicate,setDuplicate]=useState<{id:string|null}|null>(null);
  // 8 ديسمبر 2026: السيرفر بيرفض الاسم المكرر بكود possible_duplicate، والواجهة كانت بتعرض نص خام من غير مخرج.
  // الإشارة بقت في حقل مستقل (duplicateName)، والموظف بيسأل بنفس كومبوننت التأكيد وبيعيد الإرسال بعلم confirm_duplicate.
  const {ask,node:confirmNode}=useConfirm();
  const [duplicateName,setDuplicateName]=useState(false);
  async function save(body:Record<string,unknown>,confirmed=false){
    if(!writeFamilies(me)||!seePhones(me)||mutation.uncertain)return;
    setDuplicate(null);
    const result=await mutation.run(async signal=>{
      const contacts=body.contacts as {phone:string}[];
      for(const contact of contacts){const found=await lookupPhone(me,contact.phone,signal);if(found.exists)return {kind:'duplicate' as const,id:found.family_id};}
      const card=await createFamily(me,confirmed?{...body,confirm_duplicate:true}:body,signal);return {kind:'created' as const,id:card.family.id};
    });
    if(result.status==='error'&&result.reason==='possible_duplicate'&&!confirmed){
      setDuplicateName(true);
      if(await ask({title:'فيه سجل بنفس الاسم',body:'فيه أسرة مسجّلة بنفس الاسم. لو دي أسرة تانية فعلًا، أكّد الإضافة.',confirmLabel:'أضفها'}))await save(body,true);
      return;
    }
    if(result.status==='success')setDuplicateName(false);
    if(result.status==='success'){if(result.data.kind==='created')onOpen(result.data.id);else setDuplicate({id:result.data.id});}
  }
  return <>{confirmNode}{mutation.message&&!duplicateName&&<ErrorState code={mutation.code}/>}
    {duplicateName&&!mutation.pending&&<p className="hint" role="status">الاسم متكرر — الإضافة محتاجة تأكيدك.</p>}
    {duplicate&&<div className="screen-error" role="alert">الرقم مرتبط بأسرة بالفعل. {duplicate.id&&<LinkButton type="button" onClick={()=>onOpen(duplicate.id!)}>فتح الأسرة الموجودة</LinkButton>}</div>}
    {mutation.uncertain&&<p className="hint">ارجع لقائمة الأسر وراجع إذا كان بطاقة الأسرة اتعمل قبل أي محاولة جديدة.</p>}
    <FamilyForm me={me} labels={labels} busy={mutation.pending||mutation.uncertain} onSave={body=>void save(body)} onCancel={onBack}/>
    {mutation.uncertain&&<ActionButton shape="legacy" reasonVisible={false} onClick={onBack} label={<>رجوع للمراجعة</>} />}
  </>;
}
// م٤: الأسر بأربع مسارات (`#/families`, `#/families?tab=lost`, `#/families/new`, `#/families/<id>`).
export function Families({me,record,lost,onOpen,onCreate,onLost,onBack,onOpenInvoice,onOpenStatement}:{me:Me;record?:string;lost?:boolean;onOpen:(id:string)=>void;onCreate:()=>void;onLost:()=>void;onBack:()=>void;onOpenInvoice?:(invoiceId:string)=>void;onOpenStatement?:(familyId:string)=>void}){
  const view:{kind:'list'|'create'|'lost'}|{kind:'detail';id:string}=record==='new'?{kind:'create'}:record?{kind:'detail',id:record}:lost?{kind:'lost'}:{kind:'list'};
  const labels=useResource(readFamilies(me)?'families-labels':null,familyLabels,LABELS_STALE_MS);
  const allowed=writeFamilies(me)&&seePhones(me), labelData=labels.resource.status==='ready'?labels.resource.data:null;
  const open=onOpen,back=onBack;
  return <section><PageHeader><p className="hint">إدارة بيانات الأسر والمتابعة. المرحلة هنا محفوظة مؤقتًا وقد تتأخر دقايق؛ المرحلة الفعلية في لوحة المبيعات.</p></PageHeader>
    {(view.kind==='list'||view.kind==='lost')&&readFamilies(me)&&<div className="screen-actions"><LinkButton type="button" aria-pressed={view.kind==='list'} onClick={back}>كل الأسر</LinkButton><LinkButton type="button" aria-pressed={view.kind==='lost'} onClick={onLost}>عملاء يحتاجون متابعة</LinkButton></div>}
    {labels.resource.status==='idle'&&<EmptyState message="الصفحة مش متاحة لحسابك."/>}{labels.resource.status==='error'&&<ErrorState code={labels.resource.code} read network={labels.resource.network} retry={labels.reload}/>}
    {/* أداء (5 ديسمبر): القايمة بتبدأ طلبها بالتوازي مع اللابلز بدل ما تستناها — كانت waterfall بطلبين ورا بعض.
        العمود اللي محتاج تسمية بيعرض «…» لحد ما اللابلز توصل، وأي مفتاح خام عمره ما بيظهر. */}
    {readFamilies(me)&&view.kind==='list'&&labels.resource.status!=='error'&&<FamilyList me={me} labels={labelData} onOpen={open} onCreate={onCreate} onImport={()=>window.location.assign('#/imports')}/>}
    {readFamilies(me)&&view.kind==='lost'&&labels.resource.status!=='error'&&<LostFamilies me={me} labels={labelData} onOpen={open}/>}
    {!labelData&&labels.resource.status==='loading'&&view.kind!=='list'&&view.kind!=='lost'&&<LoadingState/>}
    {labelData&&(view.kind==='detail'?<FamilyDetail key={view.id} me={me} id={view.id} labels={labelData} onBack={back} onOpenInvoice={onOpenInvoice} onOpenStatement={onOpenStatement}/>:view.kind==='create'&&allowed?<CreateFamily me={me} labels={labelData} onOpen={open} onBack={back}/>:null)}
  </section>;
}
