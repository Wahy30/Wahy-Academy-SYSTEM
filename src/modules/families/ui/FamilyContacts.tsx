import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { RELATIONS, RELATION_LABELS, normalizedPhone, versioned, itemPath, type Change, type Contact } from './client';
import { EmptyState, ErrorState, StatusBadge } from '../../../web/ui/components';
import { useConfirm } from '../../../web/ui/dialog';
import { CheckField, TextField } from '../../../web/form';
import { LabelSelect } from '../../../web/ui/components';
import { usePanelHistory } from '../../../web/use-panel-history';
import { LinkButton } from '../../../web/ui/actions';
export type ContactDraft = { phone: string; relation: string; whatsapp: string; primary: boolean };
export const contactDraft = (c?: Contact): ContactDraft => ({phone:c?.phone_e164??'',relation:c?.relation??'other',whatsapp:c?.has_whatsapp===true?'yes':c?.has_whatsapp===false?'no':'',primary:c?.is_primary??false});
export function contactChange(d: ContactDraft,c?: Contact): Change | null {
  if (!(RELATIONS as readonly string[]).includes(d.relation) || (c?.is_primary && !d.primary)) return null;
  const body: Record<string,unknown>={relation:d.relation,has_whatsapp:d.whatsapp===''?null:d.whatsapp==='yes',is_primary:d.primary};
  if(c) return {method:'PATCH',suffix:itemPath('contacts',c.id),body:versioned(c.updated_at,body)};
  try { return {method:'POST',suffix:'/contacts',body:{...body,phone:normalizedPhone(d.phone)}}; } catch {return null;}
}
export const removeContactChange = (c: Contact): Change | null => c.is_primary?null:{method:'DELETE',suffix:itemPath('contacts',c.id),body:versioned(c.updated_at)};
export function FamilyContacts({contacts,phones,writable,busy,onChange}:{contacts:Contact[];phones:boolean;writable:boolean;busy:boolean;onChange:(c:Change)=>void}) {
  const [draft,setDraft]=useState<ContactDraft>(contactDraft),[base,setBase]=useState<ContactDraft>(contactDraft),[invalid,setInvalid]=useState(false);
  const {ask,node:confirmNode}=useConfirm();
  // 8 ديسمبر 2026: محرر الرقم بيدخل الهيستوري؛ والرجوع وفيه تعديل بيسأل قبل ما يضيّع اللي اتكتب.
  const edit=usePanelHistory<string>(undefined,{
    isDirty:()=>JSON.stringify(draft)!==JSON.stringify(base),
    onBlocked:()=>{void askDiscard();},
  });
  const current=contacts.find(c=>c.id===edit.open);
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، اللي كتبته في الرقم هيتلغي.',confirmLabel:'سيب التعديل'}))edit.closePanel();}
  const open=(id:string,c?:Contact)=>{edit.openPanel(id);setDraft(contactDraft(c));setBase(contactDraft(c));setInvalid(false);};
  const submit=(e:FormEvent)=>{e.preventDefault();if(!writable||!phones||busy)return;const change=contactChange(draft,current);if(!change){setInvalid(true);return;}onChange(change);};
  return <Panel ><h3>أرقام التواصل</h3>{confirmNode}
    {!phones?<p className="hint">الأرقام مش متاحة لحسابك.</p>:<>
      {contacts.length===0&&<EmptyState message={`مفيش أرقام.`} />}
      {contacts.map(c=><div className="sales-row" key={c.id}><div><b dir="ltr">{c.phone_e164??'مش محدد'}</b> · {RELATION_LABELS[c.relation]??'مش محدد'} {c.is_primary&&<StatusBadge>أساسي</StatusBadge>}<div className="hint">واتساب: {c.has_whatsapp===null?'مش معروف':c.has_whatsapp?'نعم':'لا'}</div></div>{writable&&<div className="screen-actions"><LinkButton type="button" disabled={busy} onClick={()=>open(c.id,c)}>تعديل الرقم</LinkButton>{!c.is_primary&&<ActionButton shape="legacy" reasonVisible={false} className="link" label="حذف الرقم" action={{ visible: true, allowed: !(busy) }} onClick={async()=>{const change=removeContactChange(c);if(change&&await ask({title:'حذف رقم التواصل؟',body:<bdi dir="ltr">{c.phone_e164??'مش محدد'}</bdi>,confirmLabel:'حذف الرقم'}))onChange(change);}} />}</div>}</div>)}
      {writable&&<ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={()=>open('new')} label={<>إضافة رقم</>} />}
      {writable&&edit.open!==null&&<form noValidate className="sales-form" onSubmit={submit} autoComplete="off"><fieldset disabled={busy}><div className="sales-fields">
        <TextField label="رقم الهاتف" type="tel" dir="ltr" required readOnly={!!current} value={draft.phone} onChange={v=>setDraft(d=>({...d,phone:v}))} />
        <LabelSelect label="العلاقة" allowEmpty={false} value={draft.relation} onChange={v=>setDraft(d=>({...d,relation:v}))} options={RELATIONS.map(r=>({key:r,label:RELATION_LABELS[r]}))}/>
        <LabelSelect label="واتساب" emptyLabel="مش معروف" value={draft.whatsapp} onChange={v=>setDraft(d=>({...d,whatsapp:v}))} options={[{key:'yes',label:'نعم'},{key:'no',label:'لا'}]}/>
        <CheckField ariaLabel="رقم أساسي" label="رقم أساسي" disabled={!!current?.is_primary} reason={current?.is_primary?'ده الرقم الأساسي الحالي، فمينفعش يتشال من هنا.':null} checked={draft.primary} onChange={v=>setDraft(d=>({...d,primary:v}))} />
      </div></fieldset>{invalid&&<ErrorState message="راجع بيانات الرقم. لتغيير الرقم أضف رقمًا جديدًا أولًا."/>}<div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="primary-action" type="submit" label={<>حفظ الرقم</>} /><LinkButton type="button" disabled={busy} onClick={()=>edit.closePanel()}>إلغاء</LinkButton></div></form>}
    </>}
  </Panel>;
}
