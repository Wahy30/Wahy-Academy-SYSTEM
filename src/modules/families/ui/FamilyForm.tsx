import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { normalizedText } from '../../../shared/text';
import { useEffect, useState, type FormEvent } from 'react';
import type { Me } from '../../../web/api';
import { DateField, LabelSelect, ErrorState, LoadingState } from '../../../web/ui/components';
import { TextField, CheckField, RadioField } from '../../../web/form';
import { cairoDateTimeInput, cairoInputToUtc, zoneText } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { phoneDefaults } from '../../../shared/phone';
import { assignmentAllowed, canLoadStaff, normalizedPhone, PRIORITIES, PRIORITY_LABELS, RELATIONS, RELATION_LABELS, staffList, versioned, type Family, type FamilyLabels, type Staff } from './client';
import { TextArea } from '../../../web/form/TextArea';
import { LinkButton } from '../../../web/ui/actions';

export interface PhoneDraft { phone: string; relation: string; has_whatsapp: ''|'yes'|'no' }
export interface FamilyDraft { parent_name: string; email: string; country: string; state_city: string; language: string; notes: string; source_key: string; priority: string; next_step: string; next_step_at: string; assignee_id: string; timezone: string; timezone_mode: 'auto'|'manual'; out_of_market: boolean; contacts: PhoneDraft[]; primary: number }
const blankPhone = (): PhoneDraft => ({ phone:'', relation:'other', has_whatsapp:'' });
export function familyDraft(me: Me,f?: Family): FamilyDraft {
  return { parent_name:f?.parent_name??'',email:f?.email??'',country:f?.country??'',state_city:f?.state_city??'',language:f?.language??'',notes:f?.notes??'',source_key:f?.source_key??'',priority:f?.priority??'',next_step:f?.next_step??'',next_step_at:f?cairoDateTimeInput(f.next_step_at):'',assignee_id:f?.assignee_id??me.user.id,timezone:f?.timezone??'',timezone_mode:f?.timezone_source??'auto',out_of_market:f?.out_of_market??false,contacts:[blankPhone()],primary:0 };
}
const optional = (s: string) => s.trim() || null;
/**
 * رسالة الخطأ لكل رقم تواصل **على حدة** — نفس قواعد `familyIssues`، بس منسوبة للصف الغلط.
 * الرسالة الواحدة على أول رقم كانت بتخلي الموظف يصلّح رقم ويحفظ ويطلع له التاني.
 * التكرار بيتحط على الرقم المكرر (اللي جاي بعد الأول)، مش على الاتنين.
 */
export function contactRowErrors(contacts: readonly PhoneDraft[]): (string | undefined)[] {
  const seen = new Set<string>();
  return contacts.map(c => {
    let normalized: string;
    try { normalized = normalizedPhone(c.phone); } catch { return 'اكتب رقم تواصل صحيح.'; }
    if (seen.has(normalized)) return 'الرقم متكرر. خلي كل رقم مرة واحدة.';
    seen.add(normalized);
    return undefined;
  });
}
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
export interface FamilyIssue { field: string; label: string; message: string }
/** B8-15: كل الناقص فعلًا دلوقتي، بنفس ترتيب buildFamilyBody، عشان الملخص والرسايل تحت الخانات. */
export function familyIssues(me: Me,d: FamilyDraft,labels: FamilyLabels,staff: readonly Staff[],original?: Family,now = Date.now()): FamilyIssue[] {
  const out: FamilyIssue[] = [];
  if(!original||d.parent_name!==(original.parent_name??'')){try{normalizedText(d.parent_name,'parent_name',120,true);}catch{out.push({field:'parent_name',label:'اسم ولي الأمر',message:'اكتب اسم ولي الأمر، 120 حرف كحد أقصى.'});}}
  if (!d.next_step.trim()) out.push({field:'next_step',label:'الخطوة التالية',message:'اكتب الخطوة التالية.'});
  if (!labels.sources.some(s=>s.key===d.source_key)) out.push({field:'source_key',label:'المصدر',message:'اختار المصدر.'});
  if (!assignmentAllowed(me,d.assignee_id,staff,original?.assignee_id)) out.push({field:'assignee_id',label:'المسؤول',message:'اختار المسؤول.'});
  if (d.priority && !(PRIORITIES as readonly string[]).includes(d.priority)) out.push({field:'priority',label:'الأولوية',message:'اختار أولوية من القائمة.'});
  const dateChanged = !original || d.next_step_at !== cairoDateTimeInput(original.next_step_at);
  const next = dateChanged ? cairoInputToUtc(d.next_step_at) : original?.next_step_at;
  if (!next || (dateChanged && Date.parse(next) < now-3600000)) out.push({field:'next_step_at',label:'موعد المتابعة',message:'حدد موعد متابعة بعد دلوقتي.'});
  if (d.timezone_mode==='manual') { let ok=true; if (!d.timezone.trim()) ok=false; else try { new Intl.DateTimeFormat('en',{timeZone:d.timezone.trim()}); } catch { ok=false; } if(!ok) out.push({field:'timezone',label:'المنطقة الزمنية',message:'اكتب المنطقة الزمنية بالشكل ده: Africa/Cairo.'}); }
  if (!original) {
    if (!d.contacts.length || d.contacts.length>5 || d.primary<0 || d.primary>=d.contacts.length) out.push({field:'contacts',label:'أرقام التواصل',message:'خلي رقم تواصل واحد على الأقل، وحدد الرقم الأساسي.'});
    else { try { const ph=d.contacts.map(c=>normalizedPhone(c.phone)); if (new Set(ph).size!==ph.length) out.push({field:'contacts',label:'رقم تواصل متكرر',message:'الرقم متكرر. خلي كل رقم مرة واحدة.'}); } catch { out.push({field:'contacts',label:'رقم الهاتف',message:'اكتب رقم تواصل صحيح.'}); } }
  }
  return out;
}
/** أول حقل غلط بالاسم (للرسالة)؛ نفس شروط buildFamilyBody بالترتيب. */
export function familyProblem(me: Me,d: FamilyDraft,labels: FamilyLabels,staff: readonly Staff[],original?: Family,now = Date.now()): string | null {
  return familyIssues(me,d,labels,staff,original,now)[0]?.label ?? null;
}
export function FamilyForm({ me, labels, original, busy, onSave, onCancel, onDirtyChange }: { me: Me; labels: FamilyLabels; original?: Family; busy: boolean; onSave: (body: Record<string,unknown>) => void; onCancel: () => void; /** بيتنادى لما يبقى فيه فرق بين اللي اتكتب والبيانات الأصلية — الشاشة بتستخدمه عشان الرجوع ما يضيّعش شغل. */ onDirtyChange?: (dirty: boolean) => void }) {
  const [draft,setDraft]=useState(()=>familyDraft(me,original)),[invalid,setInvalid]=useState(false);
  useEffect(()=>{onDirtyChange?.(JSON.stringify(draft)!==JSON.stringify(familyDraft(me,original)));},[draft,me,original,onDirtyChange]);
  const staff=useResource(canLoadStaff(me)?'staff':null,s=>staffList(me,s));
  const people=staff.resource.status==='ready'?staff.resource.data:[];
  let autoZone=original?.timezone_source==='auto'?original.timezone:null;
  if(!original){try{autoZone=phoneDefaults(normalizedPhone(draft.contacts[draft.primary]?.phone??'')).timezone;}catch{autoZone=null;}}
  const change=<K extends keyof FamilyDraft,>(key: K,value: FamilyDraft[K])=>{setDraft(d=>({...d,[key]:value}));};
  const updatePhone=(i:number,patch:Partial<PhoneDraft>)=>change('contacts',draft.contacts.map((c,j)=>j===i?{...c,...patch}:c));
  const removePhone=(i:number)=>{setDraft(d=>({...d,contacts:d.contacts.filter((_,j)=>j!==i),primary:d.primary===i?0:d.primary>i?d.primary-1:d.primary}));};
  // B8-15: الزرار شغال دايمًا؛ بعد الضغط بنطلع الناقص فعلًا، ونروح لأول خانة ناقصة.
  const issues=familyIssues(me,draft,labels,people,original),messageFor=(field:string)=>invalid?issues.find(i=>i.field===field)?.message:undefined;
  // الخطأ على كل رقم فيه مشكلة، مش على أول رقم بس.
  const rowErrors=invalid?contactRowErrors(draft.contacts):[];
  // الكومبوننت بيعمل تقرير عن مشكلة النطاق، والشاشة بتسيب رسالتها في الحالة دي عشان مايبقاش فيه رسالتين.
  const [boundIssue,setBoundIssue]=useState<string|null>(null);
  function submit(e: FormEvent) { e.preventDefault(); if(busy)return; if(issues.length){setInvalid(true);const first=issues[0]!.field;document.getElementById(first==='contacts'?'family-phone-0':'family-'+first)?.focus();return;} const body=buildFamilyBody(me,draft,labels,people,original); if(!body){setInvalid(true);return;} onSave(body); }
  return <Panel as="form" className="sales-form" onSubmit={submit} autoComplete="off" noValidate>
    <h3>{original?'تعديل بيانات الأسرة':'إضافة أسرة'}</h3>
    {invalid&&<ErrorState message={issues.length?'فيه خانات لازم تتملى قبل الحفظ: '+issues.map(i=>i.label).join('، ')+'.':'فيه بيانات مش مقبولة. راجع الخانات وجرّب تاني.'}/>}
    <fieldset disabled={busy}><div className="sales-fields">
      <TextField id="family-parent_name" label="اسم ولي الأمر" required={!original||original.parent_name!==null||draft.parent_name!==''} maxLength={120} invalid={!!messageFor('parent_name')} error={messageFor('parent_name')} value={draft.parent_name} onChange={v=>change('parent_name',v)}/>
      <TextField label="البريد الإلكتروني" type="email" dir="ltr" maxLength={200} value={draft.email} onChange={v=>change('email',v)}/>
      <TextField label="كود الدولة" maxLength={2} dir="ltr" value={draft.country} onChange={v=>change('country',v.toUpperCase())}/>
      <TextField label="الولاية / المدينة" maxLength={120} value={draft.state_city} onChange={v=>change('state_city',v)}/>
      <TextField label="اللغة" maxLength={20} value={draft.language} onChange={v=>change('language',v)}/>
      <LabelSelect id="family-source_key" label="المصدر" required value={draft.source_key} options={labels.sources} message={messageFor('source_key')} onChange={v=>change('source_key',v)}/>
      <LabelSelect id="family-priority" label="الأولوية" value={draft.priority} emptyLabel="بدون تحديد" options={PRIORITIES.map(p=>({key:p,label:PRIORITY_LABELS[p]}))} message={messageFor('priority')} onChange={v=>change('priority',v)}/>
      <TextField id="family-next_step" label="الخطوة التالية" required maxLength={300} invalid={!!messageFor('next_step')} error={messageFor('next_step')} value={draft.next_step} onChange={v=>change('next_step',v)}/>
      <label>موعد المتابعة (القاهرة)<DateField bare withTime id="family-next_step_at" label="موعد المتابعة (القاهرة)" required invalid={!!messageFor('next_step_at')} value={draft.next_step_at} onChange={v=>change('next_step_at',v)} onBoundIssue={setBoundIssue} />{!boundIssue&&messageFor('next_step_at')&&<span className="field-error">{messageFor('next_step_at')}</span>}</label>
      <LabelSelect id="family-assignee_id" label="المسؤول" required allowEmpty={false} value={draft.assignee_id} options={[{key:me.user.id,label:'حسابي'},...(original&&original.assignee_id!==me.user.id&&!people.some(u=>u.id===original.assignee_id)?[{key:original.assignee_id,label:'المسؤول الحالي'}]:[]),...people.filter(u=>u.id!==me.user.id).map(u=>({key:u.id,label:u.name}))]} message={messageFor('assignee_id')} onChange={v=>change('assignee_id',v)}/>
      <LabelSelect label="المنطقة الزمنية" allowEmpty={false} value={draft.timezone_mode} options={[{key:'auto',label:'تلقائي من الرقم الأساسي'},{key:'manual',label:'تحديد يدوي'}]} onChange={v=>change('timezone_mode',v==='manual'?'manual':'auto')}/>
      {draft.timezone_mode==='auto'&&<p className="hint">{autoZone?'التوقيت المتوقع: '+zoneText(autoZone):'لو المنطقة مش معروفة من الرقم، حددها يدويًا أو راجعها في بطاقة الأسرة.'}</p>}
      {draft.timezone_mode==='manual'&&<TextField id="family-timezone" label="المنطقة الزمنية" required dir="ltr" placeholder="America/New_York" invalid={!!messageFor('timezone')} error={messageFor('timezone')} value={draft.timezone} onChange={v=>change('timezone',v)}/>}
      {original&&<CheckField ariaLabel="خارج السوق" label="خارج السوق" checked={draft.out_of_market} onChange={v=>change('out_of_market',v)}/>}
      <TextArea className="sales-wide" label="ملاحظات" maxLength={2000} value={draft.notes} onChange={v=>change('notes',v)}/>
    </div>
    {staff.resource.status==='loading'&&<LoadingState/>}{staff.resource.status==='error'&&<ErrorState code={staff.resource.code} read network={staff.resource.network} retry={staff.reload}/>}
    {!canLoadStaff(me)&&<p className="hint">تقدر تسند الأسرة لحسابك أو تسيب المسؤول الحالي بس.</p>}
    {!original&&<section><h4>أرقام التواصل</h4>{draft.contacts.map((c,i)=><div className="sales-fields sales-contact" key={i}>
      <TextField id={'family-phone-'+i} label={'رقم التواصل '+(i+1)} required type="tel" dir="ltr" invalid={!!rowErrors[i]} error={rowErrors[i]} value={c.phone} onChange={v=>updatePhone(i,{phone:v})}/>
      <LabelSelect label="العلاقة" allowEmpty={false} value={c.relation} options={RELATIONS.map(r=>({key:r,label:RELATION_LABELS[r]}))} onChange={v=>updatePhone(i,{relation:v})}/>
      <LabelSelect label="واتساب" emptyLabel="مش معروف" value={c.has_whatsapp} options={[{key:'yes',label:'نعم'},{key:'no',label:'لا'}]} onChange={v=>updatePhone(i,{has_whatsapp:v==='yes'?'yes':v==='no'?'no':''})}/>
      {draft.contacts.length>1&&<LinkButton type="button" onClick={()=>removePhone(i)}>حذف الرقم من النموذج</LinkButton>}</div>)}
      <RadioField label="الرقم الأساسي" name="primary-contact" value={String(draft.primary)} options={draft.contacts.map((_,i)=>({value:String(i),label:'رقم التواصل '+(i+1)}))} onChange={v=>change('primary',Number(v))}/>
      {draft.contacts.length<5&&<LinkButton type="button" onClick={()=>change('contacts',[...draft.contacts,blankPhone()])}>إضافة رقم آخر</LinkButton>}</section>}
    </fieldset><div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="primary-action" type="submit" label={<>حفظ الأسرة</>} /><LinkButton type="button" disabled={busy} onClick={onCancel}>إلغاء</LinkButton></div><p className="hint">الخانات اللي عليها * لازم تتملى.</p>
  </Panel>;
}
