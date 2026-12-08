import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { EmptyState, NameText, ErrorState, LabelSelect } from '../../../web/ui/components';
import { formatInstant } from '../../../web/format';
import { GENDER_LABELS, TEACHER_GENDER_PREFS, itemPath, versioned, type Child, type Change, type FamilyLabels } from './client';
import { labelFor } from '../../../web/labels';
import { useConfirm } from '../../../web/ui/dialog';
import { TextArea, TextField } from '../../../web/form';
import { usePanelHistory } from '../../../web/use-panel-history';
import { LinkButton } from '../../../web/ui/actions';
/** عيب QA 5 ديسمبر: طفل عنده سنة ميلاد كان بيتعرض «السن مش محدد». الجدول فيه سنة الميلاد بس (مفيش تاريخ ميلاد كامل)،
 *  فالسن بيتحسب من سنة الميلاد كل مرة من غير ما يتخزن — يعني بيتحدث لوحده مع الوقت، ومكتوب إنه تقريبي (± سنة). */
export function childAgeText(c: { birth_year: number | null; age_at: number | null; age_recorded_at: string | null }, year = new Date().getFullYear()): string {
  const parts: string[] = [];
  if (c.birth_year !== null) {
    const n = year - c.birth_year;
    if (n >= 0 && n <= 120) parts.push('السن حوالي ' + n + ' سنة (سنة الميلاد ' + c.birth_year + ')');
  }
  if (c.age_at !== null) parts.push('السن عند التسجيل: ' + c.age_at + (c.age_recorded_at ? ' (' + formatInstant(c.age_recorded_at, undefined, 'مش محدد') + ')' : ''));
  return parts.length === 0 ? 'السن مش محدد' : parts.join(' · ');
}
export type ChildDraft = {name:string;birth_year:string;age:string;level_key:string;goal_key:string;teacher_gender_pref:string;notes:string};
export const childDraft=(c?:Child):ChildDraft=>({name:c?.name??'',birth_year:c?.birth_year?.toString()??'',age:c?.age_at?.toString()??'',level_key:c?.level_key??'',goal_key:c?.goal_key??'',teacher_gender_pref:c?.teacher_gender_pref??'',notes:c?.notes??''});
export function childChange(d:ChildDraft,labels:FamilyLabels,c?:Child):Change|null {
  if(!d.name.trim())return null;
  const age=d.age===''?null:Number(d.age),year=d.birth_year===''?null:Number(d.birth_year);
  if(age!==null&&(!Number.isInteger(age)||age<0||age>30))return null;
  if(year!==null&&(!Number.isInteger(year)||year<1990||year>new Date().getUTCFullYear()))return null;
  if(d.level_key&&!labels.child_levels.some(l=>l.key===d.level_key)||d.goal_key&&!labels.child_goals.some(l=>l.key===d.goal_key)||d.teacher_gender_pref&&!(TEACHER_GENDER_PREFS as readonly string[]).includes(d.teacher_gender_pref))return null;
  const body:Record<string,unknown>={name:d.name.trim(),birth_year:year,level_key:d.level_key||null,goal_key:d.goal_key||null,teacher_gender_pref:d.teacher_gender_pref||null,notes:d.notes.trim()||null};
  // An unchanged recorded age must not reset its observation date.
  if(!c||age!==c.age_at)body.age=age;
  return c?{method:'PATCH',suffix:itemPath('children',c.id),body:versioned(c.updated_at,body)}:{method:'POST',suffix:'/children',body};
}
export function FamilyChildren({children,labels,privateFields,writable,busy,onChange}:{children:Child[];labels:FamilyLabels;privateFields:boolean;writable:boolean;busy:boolean;onChange:(c:Change)=>void}) {
  const [draft,setDraft]=useState<ChildDraft>(childDraft),[base,setBase]=useState<ChildDraft>(childDraft),[invalid,setInvalid]=useState(false);
  // 8 ديسمبر 2026: محرر الطفل بيدخل الهيستوري؛ والرجوع وفيه تعديل بيسأل قبل ما يضيّع اللي اتكتب.
  const edit=usePanelHistory<string>(undefined,{
    isDirty:()=>JSON.stringify(draft)!==JSON.stringify(base),
    onBlocked:()=>{void askDiscard();},
  });
  const {ask,node:dialogNode}=useConfirm();
  const current=children.find(c=>c.id===edit.open);
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، اللي كتبته في بيانات الطفل هيتلغي.',confirmLabel:'سيب التعديل'}))edit.closePanel();}
  const open=(id:string,c?:Child)=>{edit.openPanel(id);setDraft(childDraft(c));setBase(childDraft(c));setInvalid(false);};
  const change=(k:keyof ChildDraft,v:string)=>setDraft(d=>({...d,[k]:v}));
  function submit(e:FormEvent){e.preventDefault();if(!writable||busy)return;const body=childChange(draft,labels,current);if(!body){setInvalid(true);return;}onChange(body);}
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  return <Panel ><h3>الأطفال ({children.length})</h3>{children.length===0&&<EmptyState message={`مفيش أطفال متسجلين.`} />}
    {children.map(c=><div className="sales-row" key={c.id}><div><b><NameText>{c.name??'مش متاح'}</NameText></b><p className="hint">{childAgeText(c)}</p><p>{c.level_key?labelFor(labels.child_levels,c.level_key):'مستوى مش محدد'} · {c.goal_key?labelFor(labels.child_goals,c.goal_key):'هدف مش محدد'} · {c.teacher_gender_pref?GENDER_LABELS[c.teacher_gender_pref]??'مش محدد':'بدون تفضيل'}</p>{privateFields&&c.notes&&<p>{c.notes}</p>}</div>{writable&&<div className="screen-actions"><LinkButton type="button" disabled={busy} onClick={()=>open(c.id,c)}>تعديل الطفل</LinkButton><ActionButton shape="legacy" reasonVisible={false} className="link" label="حذف الطفل" action={{ visible: true, allowed: !(busy) }} onClick={()=>{void (async()=>{if(await ask({title:'حذف بيانات الطفل',body:`بيانات ${c.name??'الطفل'} هتتشال من البطاقة. الخطوة دي بتتسجل في سجل التغييرات.`,confirmLabel:'حذف الطفل'}))onChange({method:'DELETE',suffix:itemPath('children',c.id),body:versioned(c.updated_at)});})();}} /></div>}</div>)}
    {writable&&<ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={()=>open('new')} label={<>إضافة طفل</>} />}
    {writable&&edit.open!==null&&<form noValidate className="sales-form" onSubmit={submit} autoComplete="off"><fieldset disabled={busy}><div className="sales-fields">
      <TextField label="اسم الطفل" required maxLength={120} value={draft.name} onChange={v=>change('name',v)} />
      <TextField label="سنة الميلاد" type="number" min={1990} max={new Date().getUTCFullYear()} value={draft.birth_year} onChange={v=>change('birth_year',v)} />
      <TextField label="السن وقت التسجيل" type="number" min={0} max={30} value={draft.age} onChange={v=>change('age',v)} />
      <LabelSelect label="المستوى" value={draft.level_key} options={labels.child_levels} onChange={v=>change('level_key',v)}/>
      <LabelSelect label="الهدف" value={draft.goal_key} options={labels.child_goals} onChange={v=>change('goal_key',v)}/>
      <LabelSelect label="تفضيل المدرس" emptyLabel="بدون تحديد" value={draft.teacher_gender_pref} onChange={v=>change('teacher_gender_pref',v)} options={TEACHER_GENDER_PREFS.map(g=>({key:g,label:GENDER_LABELS[g]}))}/>
      <TextArea className="sales-wide" label="ملاحظات الطفل" maxLength={1000} value={draft.notes} onChange={v=>change('notes',v)}/>
    </div></fieldset>{invalid&&<ErrorState message="راجع اسم الطفل والسن وسنة الميلاد."/>}<div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="primary-action" type="submit" label={<>حفظ الطفل</>} /><LinkButton type="button" disabled={busy} onClick={()=>edit.closePanel()}>إلغاء</LinkButton></div></form>}
    {dialogNode}
  </Panel>;
}
