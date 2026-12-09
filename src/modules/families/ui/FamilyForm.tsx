import { ActionRow, Panel, ActionButton, DateField, LabelSelect, SearchSelect, ErrorState, LoadingState, LinkButton, FieldGroup } from '../../../web/ui';
import { normalizedText } from '../../../shared/text';
import { useEffect, useState } from 'react';
import type { Me } from '../../../web/api';
import { TextField, CheckField, RadioField, FormErrorSummary, errorForId, useValidatedForm } from '../../../web/form';
import { familyFields } from './familyFields';
import { cairoDateTimeInput, cairoInputToUtc, zoneText } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { phoneDefaults } from '../../../shared/phone';
import { assignmentAllowed, canLoadStaff, normalizedPhone, PRIORITIES, PRIORITY_LABELS, RELATIONS, RELATION_LABELS, staffList, versioned, type Family, type FamilyLabels, type Staff } from './client';
import { TextArea } from '../../../web/form/TextArea';

export interface PhoneDraft { phone: string; relation: string; has_whatsapp: ''|'yes'|'no' }
export interface FamilyDraft { parent_name: string; email: string; country: string; state_city: string; language: string; notes: string; source_key: string; priority: string; next_step: string; next_step_at: string; assignee_id: string; timezone: string; timezone_mode: 'auto'|'manual'; out_of_market: boolean; contacts: PhoneDraft[]; primary: number }
const blankPhone = (): PhoneDraft => ({ phone:'', relation:'other', has_whatsapp:'' });
export function familyDraft(me: Me,f?: Family): FamilyDraft {
  return { parent_name:f?.parent_name??'',email:f?.email??'',country:f?.country??'',state_city:f?.state_city??'',language:f?.language??'',notes:f?.notes??'',source_key:f?.source_key??'',priority:f?.priority??'',next_step:f?.next_step??'',next_step_at:f?cairoDateTimeInput(f.next_step_at):'',assignee_id:f?.assignee_id??me.user.id,timezone:f?.timezone??'',timezone_mode:f?.timezone_source??'auto',out_of_market:f?.out_of_market??false,contacts:[blankPhone()],primary:0 };
}
const optional = (s: string) => s.trim() || null;
export function buildFamilyBody(me: Me,d: FamilyDraft,labels: FamilyLabels,staff: readonly Staff[],original?: Family,now = Date.now()): Record<string,unknown> | null {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if(!original||d.parent_name!==(original.parent_name??'')){try{normalizedText(d.parent_name,'parent_name',120,true);}catch{return null;}}
  if (!d.next_step.trim() || !labels.sources.some(s=>s.key===d.source_key) || !assignmentAllowed(me,d.assignee_id,staff,original?.assignee_id)) return null;
  if (d.priority && !(PRIORITIES as readonly string[]).includes(d.priority)) return null;
  const dateChanged = !original || d.next_step_at !== cairoDateTimeInput(original.next_step_at);
  const next = dateChanged ? cairoInputToUtc(d.next_step_at) : original?.next_step_at;
  if (!next || (dateChanged && Date.parse(next) < now-3600000)) return null;
  if (d.timezone_mode==='manual') { if (!d.timezone.trim()) return null; try { new Intl.DateTimeFormat('en',{timeZone:d.timezone.trim()}); } catch { return null; } }
  const body: Record<string,unknown> = {};
  const fields = ['parent_name','email','country','state_city','language','notes','priority','next_step','source_key','assignee_id'] as const;
  for (const field of fields) {
    const value = optional(d[field]);
    if (!original || value !== original[field]) body[field]=value;
  }
  if (dateChanged) body.next_step_at=next;
  if (d.timezone_mode==='manual' && (!original || original.timezone_source!=='manual' || original.timezone!==d.timezone.trim())) body.timezone=d.timezone.trim();
  else if (original && d.timezone_mode==='auto' && original.timezone_source!=='auto') body.timezone_source='auto';
  if (original) { if (original.out_of_market!==d.out_of_market) body.out_of_market=d.out_of_market; return versioned(original.updated_at,body); }
  if (!d.contacts.length || d.contacts.length>5 || d.primary<0 || d.primary>=d.contacts.length) return null;
  try {
    const contacts=d.contacts.map((c,i)=>({phone:normalizedPhone(c.phone),relation:c.relation,is_primary:i===d.primary,has_whatsapp:c.has_whatsapp===''?null:c.has_whatsapp==='yes'}));
    if (new Set(contacts.map(c=>c.phone)).size!==contacts.length) return null;
    body.contacts=contacts;
  } catch { return null; }
  return body;
}
export function FamilyForm({ me, labels, original, busy, onSave, onCancel, onDirtyChange }: { me: Me; labels: FamilyLabels; original?: Family; busy: boolean; onSave: (body: Record<string,unknown>) => void; onCancel: () => void; /** بيتنادى لما يبقى فيه فرق بين اللي اتكتب والبيانات الأصلية — الشاشة بتستخدمه عشان الرجوع ما يضيّعش شغل. */ onDirtyChange?: (dirty: boolean) => void }) {
  const [draft,setDraft]=useState(()=>familyDraft(me,original)),[rejected,setRejected]=useState(false);
  useEffect(()=>{onDirtyChange?.(JSON.stringify(draft)!==JSON.stringify(familyDraft(me,original)));},[draft,me,original,onDirtyChange]);
  const staff=useResource(canLoadStaff(me)?'staff':null,s=>staffList(me,s));
  const people=staff.resource.status==='ready'?staff.resource.data:[];
  let autoZone=original?.timezone_source==='auto'?original.timezone:null;
  if(!original){try{autoZone=phoneDefaults(normalizedPhone(draft.contacts[draft.primary]?.phone??'')).timezone;}catch{autoZone=null;}}
  const change=<K extends keyof FamilyDraft,>(key: K,value: FamilyDraft[K])=>{setDraft(d=>({...d,[key]:value}));};
  const updatePhone=(i:number,patch:Partial<PhoneDraft>)=>change('contacts',draft.contacts.map((c,j)=>j===i?{...c,...patch}:c));
  const removePhone=(i:number)=>{setDraft(d=>({...d,contacts:d.contacts.filter((_,j)=>j!==i),primary:d.primary===i?0:d.primary>i?d.primary-1:d.primary}));};
  // الكومبوننت بيعمل تقرير عن مشكلة النطاق، والشاشة بتسيب رسالتها في الحالة دي عشان مايبقاش فيه رسالتين.
  const [boundIssue,setBoundIssue]=useState<string|null>(null);
  // الخانات موصوفة في `familyFields.ts`: الشاشة بتربط بس، والرسالة والترتيب والفوكس من العقد.
  // مشكلة نطاق التاريخ بتيجي من الحقل نفسه: بتمرر للعقد عشان الملخص يقول السبب الحقيقي مش «إجباري».
  const problems=boundIssue?{next_step_at:boundIssue}:undefined;
  const form=useValidatedForm(familyFields(me,draft,labels,people,original),draft,values=>{
    if(busy)return;
    const body=buildFamilyBody(me,values,labels,people,original);
    // العقد قال إن الخانات سليمة والبيانات نفسها مرفوضة من قاعدة العمل: دي الحالة اللي بتاخد الرسالة العامة (قاعدة D9).
    if(!body){setRejected(true);return;}
    setRejected(false);onSave(body);
  });
  // خطأ كل صف على صفه هو — الملخص بيودّي على الرقم الغلط بالذات.
  const rowError=(i:number)=>errorForId(form.result,'family-phone-'+i)?.message;
  // الكومبوننتس اللي بتاخد `message` بدل `error` (قايمة/بحث) مابتعرفش `name`/`error`، فبنفك الربط على قد اللي بتاخده.
  const selectBinding=(name:'source_key'|'priority'|'assignee_id')=>{const b=form.field(name);return {id:b.id,required:b.required,invalid:b.invalid,message:b.error};};
  return <Panel as="form" className="sales-form" onSubmit={form.onSubmit} autoComplete="off" noValidate>
    <h3 className="form-title">{original?'تعديل بيانات الأسرة':'أسرة جديدة'}</h3>
    <FormErrorSummary {...form.summary} />
    {rejected&&form.general&&<ErrorState code="form_invalid"/>}
    <FieldGroup className="form-group" disabled={busy}><div className="sales-fields">
      <TextField label="اسم ولي الأمر" maxLength={120} value={draft.parent_name} onChange={v=>change('parent_name',v)} {...form.field('parent_name')}/>
      <TextField label="البريد الإلكتروني" type="email" dir="ltr" maxLength={200} value={draft.email} onChange={v=>change('email',v)}/>
      <TextField label="كود الدولة" maxLength={2} dir="ltr" value={draft.country} onChange={v=>change('country',v.toUpperCase())}/>
      <TextField label="الولاية / المدينة" maxLength={120} value={draft.state_city} onChange={v=>change('state_city',v)}/>
      <TextField label="اللغة" maxLength={20} value={draft.language} onChange={v=>change('language',v)}/>
      <LabelSelect label="المصدر" options={labels.sources} value={draft.source_key} onChange={v=>change('source_key',v)} {...selectBinding('source_key')}/>
      <LabelSelect label="الأولوية" value={draft.priority} emptyLabel="بدون تحديد" options={PRIORITIES.map(p=>({key:p,label:PRIORITY_LABELS[p]}))} onChange={v=>change('priority',v)} {...selectBinding('priority')}/>
      <TextField label="الخطوة التالية" maxLength={300} value={draft.next_step} onChange={v=>change('next_step',v)} {...form.field('next_step')}/>
      <label>موعد المتابعة (القاهرة)<DateField bare withTime label="موعد المتابعة (القاهرة)" value={draft.next_step_at} onChange={v=>change('next_step_at',v)} onBoundIssue={setBoundIssue} {...form.field('next_step_at')} error={boundIssue?undefined:form.field('next_step_at').error} /></label>
      <SearchSelect label="المسؤول" allowEmpty={false} value={draft.assignee_id} options={[{key:me.user.id,label:'حسابي'},...(original&&original.assignee_id!==me.user.id&&!people.some(u=>u.id===original.assignee_id)?[{key:original.assignee_id,label:'المسؤول الحالي'}]:[]),...people.filter(u=>u.id!==me.user.id).map(u=>({key:u.id,label:u.name}))]} onChange={v=>change('assignee_id',v)} {...selectBinding('assignee_id')}/>
      <LabelSelect label="المنطقة الزمنية" allowEmpty={false} value={draft.timezone_mode} options={[{key:'auto',label:'تلقائي من الرقم الأساسي'},{key:'manual',label:'تحديد يدوي'}]} onChange={v=>change('timezone_mode',v==='manual'?'manual':'auto')}/>
      {draft.timezone_mode==='auto'&&<p className="hint">{autoZone?'التوقيت المتوقع: '+zoneText(autoZone):'لو المنطقة مش معروفة من الرقم، حددها يدويًا أو راجعها في بطاقة الأسرة.'}</p>}
      {draft.timezone_mode==='manual'&&<TextField label="المنطقة الزمنية" dir="ltr" placeholder="America/New_York" value={draft.timezone} onChange={v=>change('timezone',v)} {...form.field('timezone')}/>}
      {original&&<CheckField ariaLabel="خارج السوق" label="خارج السوق" checked={draft.out_of_market} onChange={v=>change('out_of_market',v)}/>}
      <TextArea className="sales-wide" label="ملاحظات" maxLength={2000} value={draft.notes} onChange={v=>change('notes',v)}/>
    </div>
    {staff.resource.status==='loading'&&<LoadingState/>}{staff.resource.status==='error'&&<ErrorState code={staff.resource.code} read network={staff.resource.network} retry={staff.reload}/>}
    {!canLoadStaff(me)&&<p className="hint">تقدر تسند الأسرة لحسابك أو تسيب المسؤول الحالي بس.</p>}
    {!original&&<section><h4>أرقام التواصل</h4>{draft.contacts.map((c,i)=><div className="sales-fields sales-contact" key={i}>
      <TextField label={'رقم التواصل '+(i+1)} type="tel" dir="ltr" value={c.phone} onChange={v=>updatePhone(i,{phone:v})} id={'family-phone-'+i} required={i===draft.primary} invalid={rowError(i)?true:undefined} error={rowError(i)}/>
      <LabelSelect label="العلاقة" allowEmpty={false} value={c.relation} options={RELATIONS.map(r=>({key:r,label:RELATION_LABELS[r]}))} onChange={v=>updatePhone(i,{relation:v})}/>
      <LabelSelect label="واتساب" emptyLabel="مش معروف" value={c.has_whatsapp} options={[{key:'yes',label:'نعم'},{key:'no',label:'لا'}]} onChange={v=>updatePhone(i,{has_whatsapp:v==='yes'?'yes':v==='no'?'no':''})}/>
      {draft.contacts.length>1&&<LinkButton type="button" onClick={()=>removePhone(i)}>حذف الرقم من النموذج</LinkButton>}</div>)}
      <RadioField label="الرقم الأساسي" name="primary-contact" value={String(draft.primary)} options={draft.contacts.map((_,i)=>({value:String(i),label:'رقم التواصل '+(i+1)}))} onChange={v=>change('primary',Number(v))}/>
      {draft.contacts.length<5&&<LinkButton type="button" onClick={()=>change('contacts',[...draft.contacts,blankPhone()])}>إضافة رقم آخر</LinkButton>}</section>}
    </FieldGroup><ActionRow><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="primary-action" type="submit" label={<>حفظ</>} /><LinkButton type="button" disabled={busy} onClick={onCancel}>إلغاء</LinkButton></ActionRow>
  </Panel>;
}
