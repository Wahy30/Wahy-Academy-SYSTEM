// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useRef, useState, type FormEvent } from 'react';
import type { Me } from '../../../web/api';
import type { TaskScope } from '../../../contracts/types';
import { CairoDateTimeField, LabelSelect } from '../../../web/ui/components';
import { cairoDateTimeInput, cairoInputToUtc } from '../../../web/format';
import { AssigneeField, FamilyField, TeacherField } from './TaskFields';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { scopeLabels, validAssignee, validInstant, validCreate, type TaskChange, type TaskCreate, type TaskView } from './client';
import { LinkButton } from '../../../web/ui/actions';

// رسالة واحدة لموعد مش صالح (كانت متكررة حرفيًا في الإنشاء وإعادة الجدولة) + خطوة التصحيح.
const DUE_INVALID = 'الموعد مش صالح بتوقيت القاهرة. اختار تاريخ ووقت صح.';

export function TaskCreateForm({me,busy,onSubmit,onCancel}:{me:Me;busy:boolean;onSubmit:(input:TaskCreate)=>void;onCancel:()=>void}){
  const [scope,setScope]=useState<TaskScope>('family'),[type,setType]=useState<TaskCreate['type_key']>('next_step');
  const [family,setFamily]=useState(''),[teacher,setTeacher]=useState(''),[assignee,setAssignee]=useState(me.user.id),[when,setWhen]=useState('');
  const due=cairoInputToUtc(when);
  const body:TaskCreate={scope,type_key:type,family_id:scope==='family'?family:null,teacher_id:scope==='teacher'?teacher:null,assignee_id:assignee,due_at:due??''};
  const valid=validCreate(body);
  // B8-13: أول شرط ناقص بس، بسبب واحد وخطوة واحدة.
  const reason = scope==='family'&&!family ? 'اختار الأسرة المتعلقة بالمهمة.'
    : scope==='teacher'&&!teacher ? 'اختار المدرس المتعلق بالمهمة.'
    : !validAssignee(assignee) ? 'اختار المسؤول عن المهمة.'
    : !when ? 'حدد موعد التنفيذ.'
    : !validInstant(body.due_at) ? 'الموعد مش صالح بتوقيت القاهرة. اكتب موعد حقيقي.'
    : !valid ? (type==='followup'&&scope!=='family'?'نوع «متابعة» للأسرة بس، غيّر النوع أو النطاق.':'اختار الأسرة أو المدرس من القائمة تاني.')
    : null;
  function changeScope(next:TaskScope){
    setScope(next);setType('next_step');setFamily('');setTeacher('');setAssignee(me.user.id);
  }
  function submit(e:FormEvent){
    e.preventDefault();if(!busy&&valid)onSubmit(body);
  }
  // B8-13 (قاعدة 5 ديسمبر): خانة ناقصة = مانع يقدر المستخدم يصلحه، فالزرار شغال والضغط بيودّي على أول خانة ناقصة.
  const formRef=useRef<HTMLFormElement|null>(null);
  const focusMissing=()=>{const root=formRef.current;if(!root)return;
    const fields=[...root.querySelectorAll<HTMLInputElement|HTMLSelectElement>('select, input:not([type="checkbox"]):not([type="hidden"])')].filter(el=>!el.disabled&&!el.value);
    (fields[0]??root.querySelector<HTMLElement>('select, input'))?.focus();};
  return <Panel as="form" noValidate className="sales-form" aria-label="إنشاء مهمة" onSubmit={submit} autoComplete="off" ref={formRef}>
    <h3>بيانات المهمة</h3>
    <fieldset disabled={busy}>
      <div className="sales-fields">
        <LabelSelect label="نطاق المهمة" value={scope} allowEmpty={false} options={[{key:'family',label:scopeLabels.family},{key:'teacher',label:scopeLabels.teacher},{key:'system',label:scopeLabels.system}]} onChange={v=>changeScope(v as TaskScope)} />
        <LabelSelect label="نوع المهمة" value={type} allowEmpty={false} options={[{key:'next_step',label:'الخطوة الجاية'},...(scope==='family'?[{key:'followup',label:'متابعة'}]:[])]} onChange={v=>{setType(v as TaskCreate['type_key']);setFamily('');}} />
        {scope==='family'&&<FamilyField key={type} me={me} value={family} onChange={setFamily} busy={busy} contact={type==='followup'}/>}
        {scope==='teacher'&&<TeacherField me={me} value={teacher} onChange={setTeacher} busy={busy}/>}
        <CairoDateTimeField label="موعد المهمة بتوقيت القاهرة" value={when} onChange={setWhen} required/>
        <AssigneeField me={me} scope={scope} value={assignee} onChange={setAssignee} busy={busy}/>
      </div>
    </fieldset>
    {when&&!due&&<p role="alert">{DUE_INVALID}</p>}
    <p className="hint">المهام المرتبطة بالفواتير والتجارب والإنذارات بتتولد من السيستم، مش من شاشة الإنشاء اليدوي.</p>
    {reason && <DisabledReason id="task-create-reason">{reason}</DisabledReason>}
    <div className="screen-actions">
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="primary-action" type="submit" onClick={(e)=>{if(!valid){e.preventDefault();focusMissing();}}} {...reasonAttrs(reason, 'task-create-reason')} label={<>{busy?'جارٍ الحفظ…':'إنشاء المهمة'}</>} />
      <LinkButton type="button" disabled={busy} onClick={onCancel}>إلغاء الإنشاء</LinkButton>
    </div>
  </Panel>;
}
interface ActionProps {
  me:Me;row:TaskView;action:TaskChange['kind'];busy:boolean;onSubmit:(change:TaskChange)=>void;onCancel:()=>void;
}
export function TaskActionForm({me,row,action,busy,onSubmit,onCancel}:ActionProps){
  const originalWhen=cairoDateTimeInput(row.due_at);
  const [assignee,setAssignee]=useState(''),[when,setWhen]=useState(originalWhen);
  const due=cairoInputToUtc(when),validAssigneeChange=validAssignee(assignee)&&assignee!==row.assignee_id;
  const valid=action==='complete'||(action==='assign'?validAssigneeChange:validInstant(due)&&due!==row.due_at&&when!==originalWhen);
  const titles={complete:'تأكيد إتمام المهمة',assign:'تغيير المسؤول',reschedule:'إعادة جدولة المهمة'};
  function submit(e:FormEvent){
    e.preventDefault();if(busy||!valid)return;
    if(action==='complete')onSubmit({kind:'complete'});
    else if(action==='assign')onSubmit({kind:'assign',assignee_id:assignee});
    else if(due)onSubmit({kind:'reschedule',due_at:due});
  }
  return <Panel as="form" noValidate className="sales-form" aria-label={titles[action]} onSubmit={submit}>
    <h3>{titles[action]}</h3>
    {action==='complete'&&<p>تأكيد إن المهمة اتنفذت. الإجراء بيغير حالة المهمة فقط، ومبيغيرش حالة الأسرة أو الاشتراك.</p>}
    {action==='assign'&&<AssigneeField me={me} scope={row.scope} value={assignee} onChange={setAssignee} busy={busy}/>}
    {action==='reschedule'&&<div className="sales-fields">
      <CairoDateTimeField label="الموعد الجديد بتوقيت القاهرة" value={when} onChange={setWhen} disabled={busy} required/>
      {when&&!due&&<p role="alert">{DUE_INVALID}</p>}
    </div>}
    <div className="screen-actions">
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy||!valid) }} className="primary-action" type="submit" label={<>{busy?'جارٍ الحفظ…':action==='complete'?'تأكيد الإتمام':'حفظ التعديل'}</>} />
      <LinkButton type="button" disabled={busy} onClick={onCancel}>إلغاء التعديل</LinkButton>
    </div>
  </Panel>;
}
