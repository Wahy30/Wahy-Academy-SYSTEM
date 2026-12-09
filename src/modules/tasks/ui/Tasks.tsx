// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { Panel, ActionButton, LOCAL_ACTION, ResumeAfterReview, EmptyState, ErrorState, FilterBar, LoadingState, PageHeader, StatusBadge, AddButton, RefreshButton, LinkButton } from '../../../web/ui';
import { useRef, useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey, canOpenPage, permissionScope } from '../../../web/access';
import { isUlid } from '../../../shared/ulid';
import { REASON_TEXT } from '../../../shared/reason-text';
import { ListView } from '../../../web/list/ListView';
import { CursorPager } from '../../../web/control-panel/CursorPager';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { FilterSelect, filterFacets, optionLabel, type FilterOption } from '../../../web/control-panel/FilterControls';
import { formatInstant } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { useMutation } from '../../../web/useMutation';
import { usePanelHistory } from '../../../web/use-panel-history';
import { canReadTasks, canWriteTasks, canChangeTask, canCompleteTask, createTask, changeTask, getTask, listTasks, scopeLabels, statusLabels, taskLabel, type TaskChange, type TaskCreate, type TaskFilters, type TaskView } from './client';
import { TaskActionForm, TaskCreateForm } from './TaskForms';
// مقياس 7 ديسمبر: مفتوحة محايد · مكتملة أخضر · ملغاة أحمر.
const TASK_TONES: Record<string, 'neutral' | 'success' | 'danger'> = { open: 'neutral', done: 'success', cancelled: 'danger' };

const unavailable='مش متاح';
// TASKS.md:181 — reference cadence only, not fabricated family-specific dates or history.
const FOLLOWUP_DAYS=['1','3','7','14','30'] as const;
const due=(value:string)=>formatInstant(value);
/** ٨ ديسمبر ٢٠٢٦: مهمة مفتوحة فات موعدها كانت شكلها زي مهمة النهاردة — الحالة والموعد في عمودين ومحدش بيربطهم.
 *  «مفتوحة» مالها حالة «مستنية حد» في الموديل (open/done/cancelled بس)، فالمهمة المفتوحة اللي فات موعدها متأخرة فعلاً. */
const isOverdue=(row:TaskView)=>row.status==='open'&&Date.parse(row.due_at)<Date.now();
const OverdueChip=()=><span className="task-overdue" data-overdue>متأخرة</span>;
const assignee=(row:TaskView,me:Me)=>row.assignee_id===me.user.id?'أنا':row.assignee_id==='role:coordinator'?'طابور التنسيق':row.assignee_id==='role:admin'?'طابور الإدارة':row.assignee_id?(row.assignee_name??'مسؤول محدد'):unavailable;
// Gemini 150: اسم الأسرة ظاهر في القائمة والتفاصيل؛ «أسرة بدون اسم» زي قائمة الأسر، و«غير مرتبطة بأسرة» لمهمة مدرس أو نظام (D2 — المعيار غياب الربط scope مش غياب الاسم، رِلي المنسق 2:41:30 م).
const familyName=(row:TaskView)=>row.family_name??(row.scope==='family'?'أسرة بدون اسم':'مش مرتبطة بأسرة');

function TaskTable({rows,me,onOpen}:{rows:TaskView[];me:Me;onOpen?:(id:string)=>void}){
  if(!rows.length)return <EmptyState/>;
  return <ListView label="قائمة المهام" rows={rows} rowKey={row=>row.id} tableLayout="responsive" columns={[
      // التاريخ أول عمود (طلب أحمد 7 ديسمبر). الترتيب فاضل بالموعد الأقرب/المتأخر الأول زي أنشطة أودو — دي قايمة شغل.
      { key:'due', label:'الموعد (القاهرة)', render:row=><>{due(row.due_at)}{isOverdue(row)&&<OverdueChip/>}</> },
      { key:'task', label:'المهمة', render:row=><>{onOpen?<LinkButton type="button" onClick={()=>onOpen(row.id)}>{taskLabel(row)}</LinkButton>:taskLabel(row)}</> },
      { key:'family', label:'الأسرة', render:row=><>{familyName(row)}</> },
      { key:'scope', label:'النطاق', render:row=><>{scopeLabels[row.scope]??unavailable}</> },
      { key:'assignee', label:'المسؤول', render:row=><>{assignee(row,me)}</> },
      { key:'status', label:'الحالة', render:row=><><StatusBadge tone={TASK_TONES[row.status]}>{statusLabels[row.status]??unavailable}</StatusBadge></> }
    ]}/>;
}
function TaskList({me,onOpen,onCreate}:{me:Me;onOpen:(id:string)=>void;onCreate:()=>void}){
  const [status,setStatus]=useState<TaskFilters['status']>('open'),[scope,setScope]=useState<TaskFilters['scope']>(''),[assigneeFilter,setAssigneeFilter]=useState<TaskFilters['assignee']>(''),[cursors,setCursors]=useState<{id:string;offset:number}[]>([]);
  const cursor=cursors.at(-1)?.id;
  const {resource,reload}=useResource(canReadTasks(me)?JSON.stringify([status,scope,assigneeFilter,cursor??null]):null,s=>listTasks(me,{status,scope,assignee:assigneeFilter,cursor},s));
  const statusOptions:FilterOption[]=[{value:'open',label:'مفتوحة'},{value:'done',label:'مكتملة'},{value:'cancelled',label:'ملغاة'},{value:'all',label:'كل الحالات'}];
  const scopeOptions:FilterOption[]=[{value:'family',label:'أسرة'},...(me.user.role!=='sales'?[{value:'teacher',label:'مدرس'}]:[]),...(['owner','admin'].includes(me.user.role)?[{value:'system',label:'السيستم'}]:[])];
  // ٩ ديسمبر ٢٠٢٦: «مهامي» — الفلتر اللي كان ناقص عشان المسؤول يوصل لمهامه من قايمة فيها مئات الصفوف.
  const assigneeOptions:FilterOption[]=[{value:'me',label:'مهامي'}];
  const changeStatus=(v:string)=>{setStatus(v as TaskFilters['status']);setCursors([]);},changeScope=(v:string)=>{setScope(v as TaskFilters['scope']);setCursors([]);},changeAssignee=(v:string)=>{setAssigneeFilter(v as TaskFilters['assignee']);setCursors([]);};
  const filters=<>
      <FilterSelect label="حالة المهمة" value={status} options={statusOptions} onChange={changeStatus}/>
      <FilterSelect label="نطاق المهمة" value={scope} options={scopeOptions} allLabel="كل المهام المتاحة" onChange={changeScope}/>
      <FilterSelect label="المسؤول" value={assigneeFilter??''} options={assigneeOptions} allLabel="كل المسؤولين" onChange={changeAssignee}/>
    </>;
  const facets=filterFacets([
    {id:'status',label:'حالة المهمة',value:status,defaultValue:'open',display:optionLabel(statusOptions,status),onRemove:()=>changeStatus('open')},
    {id:'scope',label:'نطاق المهمة',value:scope,display:optionLabel(scopeOptions,scope),onRemove:()=>changeScope('')},
    {id:'assignee',label:'المسؤول',value:assigneeFilter??'',display:optionLabel(assigneeOptions,assigneeFilter??''),onRemove:()=>changeAssignee('')},
  ]);
  const actions=<>{canWriteTasks(me)&&<AddButton noun="مهمة" onClick={onCreate}/>}<RefreshButton onClick={reload} target="المهام" /></>;
  // السيرفر بيرجّع الإجمالي مع الصفحة، فالترقيم بيكتب المدى زي الفواتير بدل «صفحة N».
  // ٨ ديسمبر ٢٠٢٦: العدّاد بقى على كل المهام المطابقة للفلتر (`overdue` من السيرفر) بدل صفوف الصفحة —
  // «٣٠ متأخرة» و٣٠ منهم بس على الصفحة كان رقم بيطمّن غلط. مفيش رقم بديل محسوب هنا لو السيرفر مش بيرجّعه.
  const offset=cursors.at(-1)?.offset??0,loaded=resource.status==='ready'?resource.data.rows.length:0,late=resource.status==='ready'?(resource.data.overdue??0):0;
  const cursorPager=resource.status==='ready'?{count:cursors.length,next:resource.data.next_cursor,total:resource.data.total,from:loaded?offset+1:0,to:offset+loaded,onBack:()=>setCursors(c=>c.slice(0,-1)),onNext:(next:string)=>setCursors(c=>[...c,{id:next,offset:offset+loaded}])}:undefined;
  const registered=useToolbar({filters,facets,actions,cursorPager},JSON.stringify([status,scope,assigneeFilter,cursors,resource.status,cursorPager?.next,canWriteTasks(me),me.user.role]));
  return <>{!registered&&<FilterBar>{filters}{actions}</FilterBar>}
    {resource.status==='loading'&&<LoadingState/>}
    {resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>}
    {resource.status==='ready'&&<>
      {/* الإجمالي بقى في ندّافة الشريط («١-٨٠ من ٢٣١») — سطر تاني بنفس الرقم كان بيبقى رقمين لنفس الحاجة. */}
      {late>0&&<p className="task-overdue-note" role="status" data-overdue-count>فيه {late.toLocaleString('ar-EG-u-nu-latn')} مهمة فات موعدها ومحتاجة حد يتحرّك فيها.</p>}
      <TaskTable rows={resource.data.rows} me={me} onOpen={onOpen}/>
      {!registered&&cursorPager&&<CursorPager {...cursorPager} className="screen-actions task-pagination" previousClassName="link" reasonPrefix="tasks"/>}
    </>}
  </>;
}
function TaskDetail({me,id,onBack,onOpenFamily}:{me:Me;id:string;onBack:()=>void;onOpenFamily:(id:string)=>void}){
  const {resource,reload}=useResource(canReadTasks(me)?id:null,s=>getTask(me,id,s));
  const mutation=useMutation(),[action,setAction]=useState<TaskChange['kind']|null>(null),[notice,setNotice]=useState<string|null>(null),[failed,setFailed]=useState(false),[reviewing,setReviewing]=useState(false);
  // 8 ديسمبر 2026: محرر إجراء المهمة بيدخل الهيستوري — الرجوع بيقفله ويفضل على المهمة.
  const actionPanel=usePanelHistory<string>(()=>setAction(null));
  const busy=mutation.pending||mutation.uncertain;
  function refresh(){if(busy)return;actionPanel.closePanel();setAction(null);setNotice(null);reload();}
  async function submit(change:TaskChange){
    if(resource.status!=='ready'||mutation.uncertain||action!==change.kind)return;
    // الإغلاق بيفتح للمسؤول عن المهمة، والباقي (توزيع/إعادة جدولة) للمالك والإدارة — نفس بوابة changeTask.
    if(change.kind==='complete'?!canCompleteTask(me,resource.data):!canChangeTask(me,resource.data))return;
    const row=resource.data;setNotice(null);setFailed(false);
    const result=await mutation.run(signal=>changeTask(me,row,change,crypto.randomUUID(),signal));
    if(result.status==='success'){actionPanel.closePanel();setAction(null);setNotice('اتحفظت المهمة.');reload();}
    if(result.status==='error'){
      setNotice(result.message);setFailed(true);
      if(['conflict','not_found','forbidden'].includes(result.code)){actionPanel.closePanel();setAction(null);reload();}
    }
  }
  return <>
    <div className="screen-actions">
      <LinkButton type="button" disabled={mutation.pending} onClick={onBack}>رجوع للمهام</LinkButton>
      <RefreshButton onClick={refresh} target="التفاصيل" busy={busy} />
    </div>
    {notice&&<p className={failed?'error':'note'} role={failed?'alert':'status'}>{notice}</p>}
    {mutation.uncertain&&<ErrorState code={mutation.code ?? 'result_uncertain'}/>}
    {mutation.uncertain&&!reviewing&&<ActionButton shape="legacy" reasonVisible={false} onClick={()=>{actionPanel.closePanel();setAction(null);setReviewing(true);reload();}} label={<>مراجعة البيانات من السيستم</>} />}
    {mutation.uncertain&&reviewing&&resource.status==='ready'&&<ResumeAfterReview kind="edit" onResume={()=>{mutation.resetAfterReview();setReviewing(false);}}/>}
    {resource.status==='loading'&&<LoadingState/>}
    {resource.status==='error'&&<ErrorState message={resource.message} retry={mutation.pending?undefined:reload}/>}
    {resource.status==='ready'&&(()=>{
      const row=resource.data,writable=canChangeTask(me,row),completable=canCompleteTask(me,row);
      return <>
        <Panel>
          <div className="screen-heading"><h3>{taskLabel(row)}</h3><StatusBadge tone={TASK_TONES[row.status]}>{statusLabels[row.status]}</StatusBadge></div>
          <dl className="sales-details">
            <div><dt>الأسرة</dt><dd>{familyName(row)}</dd></div>
            <div><dt>النطاق</dt><dd>{scopeLabels[row.scope]}</dd></div>
            <div><dt>الموعد (القاهرة)</dt><dd>{due(row.due_at)}{isOverdue(row)&&<OverdueChip/>}</dd></div>
            <div><dt>المسؤول</dt><dd>{assignee(row,me)}</dd></div>
          </dl>
          {isUlid(row.family_id)&&canOpenPage(me,'families')&&<div className="task-family-link">
            <LinkButton type="button" disabled={mutation.pending} onClick={()=>onOpenFamily(row.family_id!)}>فتح ملف الأسرة</LinkButton>
            {!!permissionScope(me,'families.write')&&!!permissionScope(me,'families.phones.read')&&<p className="hint">لتسجيل طلب عدم التواصل، استخدم الإجراء الموجود في ملف الأسرة.</p>}
          </div>}
          {completable||writable?<div className="screen-actions">
            {completable&&<ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy) }} label={<>إتمام المهمة</>} onClick={()=>{setAction('complete');actionPanel.openPanel('complete');}} />}
            {writable&&<ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={()=>{setAction('reschedule');actionPanel.openPanel('reschedule');}} label={<>إعادة الجدولة</>} />}
            {writable&&<ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={()=>{setAction('assign');actionPanel.openPanel('assign');}} label={<>تغيير المسؤول</>} />}
          </div>:<p className="hint">{row.status==='open'?'التعديل مش متاح للمهمة دي أو لحسابك.':'المهمة مقفولة ومينفعش تتعدل.'}</p>}
        </Panel>
        {(action==='complete'?completable:writable)&&actionPanel.open!==null&&action&&<TaskActionForm key={action+':'+row.version} me={me} row={row} action={action} busy={busy} onSubmit={c=>void submit(c)} onCancel={()=>{actionPanel.closePanel();setAction(null);}}/>}
        {row.type_key==='followup'&&row.scope==='family'&&<Panel aria-label="دورة المتابعة المرجعية">
          <h3>دورة المتابعة المرجعية</h3>
          <p className="hint">الأيام المحددة في خطة العمل، مش سجل تنفيذ الأسرة ولا مواعيد محجوزة.</p>
          <div className="task-cadence">{FOLLOWUP_DAYS.map(day=><div key={day}><span>اليوم</span><strong>{day}</strong></div>)}</div>
          <p className="hint">سجل تنفيذ الدورة ومواعيدها الفعلية: {unavailable}</p>
        </Panel>}
      </>;
    })()}
  </>;
}
type CreateCommand={body:TaskCreate;key:string};
function CreateTaskScreen({me,onCreated,onBack}:{me:Me;onCreated:(id:string)=>void;onBack:()=>void}){
  const mutation=useMutation(),command=useRef<CreateCommand|null>(null),lock=useRef(false);
  const [needsReview,setNeedsReview]=useState(false),[reviewing,setReviewing]=useState(false),[message,setMessage]=useState<string|null>(null);
  const {resource,reload}=useResource(reviewing&&command.current?JSON.stringify(['review-task-create',command.current.key]):null,s=>listTasks(me,{status:'all',scope:command.current?.body.scope??''},s));
  const busy=mutation.pending||needsReview||mutation.uncertain;
  async function send(c:CreateCommand,retry=false){
    if(!canWriteTasks(me)||lock.current||(!retry&&busy))return;
    lock.current=true;setMessage(null);
    try{
      if(retry)mutation.resetAfterReview();
      const result=await mutation.run(s=>createTask(me,c.body,c.key,s));
      if(result.status==='success'){command.current=null;onCreated(result.data.task_id);}
      else if(result.status==='uncertain'){
        setNeedsReview(true);setReviewing(false);setMessage(result.message);
      }else if(result.status==='error'){
        setMessage(result.message);
        // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
        // A definitive error means the request did not apply: release the form instead of replaying the same rejected payload.
        command.current=null;
        if(retry){setNeedsReview(false);setReviewing(false);}
      }
    }finally{lock.current=false;}
  }
  function submit(body:TaskCreate){
    if(busy||lock.current||!canWriteTasks(me))return;
    const c={body:{...body},key:crypto.randomUUID()};command.current=c;void send(c);
  }
  function retry(){
    if(!needsReview||!reviewing||resource.status!=='ready'||mutation.pending||!command.current)return;
    void send(command.current,true);
  }
  return <>
    {message&&<ErrorState message={message}/>}
    {needsReview&&<Panel aria-label="مراجعة طلب الإنشاء">
      <h3>مراجعة طلب الإنشاء</h3>
      <p>ممكن تكون المهمة اتعملت فعلاً. بيانات الطلب ومفتاحه محفوظين في الشاشة الحالية لمنع إنشاء مهمة مكررة.</p>
      {!reviewing&&<ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(mutation.pending) }} onClick={()=>setReviewing(true)} label={<>مراجعة قائمة المهام</>} />}
      {reviewing&&resource.status==='loading'&&<LoadingState/>}
      {reviewing&&resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>}
      {reviewing&&resource.status==='ready'&&<>
        <p className="hint">أول صفحة من المهام في نفس النطاق. عدم ظهور المهمة هنا مش دليل إن الطلب فشل.</p>
        <TaskTable rows={resource.data.rows} me={me}/>
        <ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="راجعت القائمة، إعادة نفس الطلب" action={{ visible: true, allowed: !mutation.pending }} onClick={retry} />
      </>}
      <p className="hint">متعملش طلب جديد لنفس المهمة قبل ما تتأكد من نتيجة الطلب الحالي.</p>
    </Panel>}
    <TaskCreateForm me={me} busy={busy} onSubmit={submit} onCancel={onBack}/>
  </>;
}
// م٤: القايمة والإنشاء والتفاصيل مسارات مش state جوه الشاشة — الرابط بيفتح نفس الشاشة بعد الريفرش،
// والشريط بيقول انت فين من الجدول (`#/tasks`، `#/tasks/new`، `#/tasks/<id>`). العنوان مابيتكتبش هنا.
function TaskWorkspace({me,record,onOpen,onCreate,onBack,onOpenFamily}:{me:Me;record?:string;onOpen:(id:string)=>void;onCreate:()=>void;onBack:()=>void;onOpenFamily:(id:string)=>void}){
  const kind=record==='new'?'create':record?'detail':'list';
  return <section className="task-workspace">
    <PageHeader>
      <p className="hint">متابعة المهام ومواعيدها حسب صلاحيات حسابك.</p>
    </PageHeader>
    {kind==='list'&&<TaskList me={me} onOpen={onOpen} onCreate={onCreate}/>}
    {kind==='detail'&&<TaskDetail key={record} me={me} id={record!} onBack={onBack} onOpenFamily={onOpenFamily}/>}
    {kind==='create'&&(canWriteTasks(me)?<CreateTaskScreen me={me} onCreated={onOpen} onBack={onBack}/>:<p role="alert">إنشاء المهام متاح للحسابات اللي عندها صلاحية الكتابة.</p>)}
  </section>;
}
export function Tasks({me,record,onOpen,onCreate,onBack,onOpenFamily}:{me:Me;record?:string;onOpen:(id:string)=>void;onCreate:()=>void;onBack:()=>void;onOpenFamily:(id:string)=>void}){
  return canReadTasks(me)?<TaskWorkspace key={me.user.id+':'+accessKey(me)} me={me} record={record} onOpen={onOpen} onCreate={onCreate} onBack={onBack} onOpenFamily={onOpenFamily}/>:<p role="alert">الصفحة مش متاحة لحسابك.</p>;
}
