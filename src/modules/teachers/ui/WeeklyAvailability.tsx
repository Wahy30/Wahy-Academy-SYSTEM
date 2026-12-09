import { Panel, ConfirmDialog, EmptyState, ErrorState, WeekdaySelect, LocalStartTimeField, useConfirm, ActionButton, LinkButton, FieldGroup } from '../../../web/ui';
import { useState, type FormEvent } from 'react';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { clock12Text } from '../../../web/format';
import { isBroken, isOvernight, orderedSlots, periodKey, slotChange, slotDraft, WEEKDAYS, type Profile, type Slot, type SlotDraft } from './validation';
import { TextField } from '../../../web/form';
import { usePanelHistory } from '../../../web/use-panel-history';
export function WeeklyAvailability({profile,writable,busy,onSave,onDelete}:{profile:Profile;writable:boolean;busy:boolean;onSave:(draft:SlotDraft,slot?:Slot)=>void;onDelete:(slot:Slot)=>void}){
  const [editor,setEditor]=useState<{slot?:Slot;draft:SlotDraft}|null>(null),[remove,setRemove]=useState<Slot|null>(null),[invalid,setInvalid]=useState(false);
  const slots=orderedSlots(profile.availability);
  // 8 ديسمبر 2026: محرر الفترة بيدخل الهيستوري؛ والرجوع وفيه تعديل بيسأل قبل ما يضيّع اللي اتكتب.
  const {ask,node:confirmNode}=useConfirm();
  const [baseDraft,setBaseDraft]=useState<SlotDraft|null>(null);
  const edit=usePanelHistory<string>(()=>setEditor(null),{
    isDirty:()=>!!editor&&!!baseDraft&&JSON.stringify(editor.draft)!==JSON.stringify(baseDraft),
    onBlocked:()=>{void askDiscard();},
  });
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، التعديل على الفترة هيتلغي.',confirmLabel:'سيب التعديل'})){setEditor(null);edit.closePanel();}}
  const open=(slot?:Slot)=>{setInvalid(false);const d=slotDraft(slots,slot);setEditor({slot,draft:d});setBaseDraft(d);edit.openPanel(slot?.id??'new');};
  const update=(key:keyof SlotDraft,value:string)=>setEditor(e=>e?{...e,draft:{...e.draft,[key]:value}}:null);
  function submit(e:FormEvent){e.preventDefault();if(!editor||!writable||busy)return;if(!slotChange(editor.draft,slots,editor.slot)){setInvalid(true);return;}onSave(editor.draft,editor.slot);}
  const columns: ListColumn<Slot>[] = [
    { key: 'day', label: 'اليوم', render: slot => <>{WEEKDAYS[slot.weekday]}{isBroken(slot) && <span className="hint"> نص فترة — النص التاني مش موجود</span>}</> },
    { key: 'from', label: 'من', render: slot => clock12Text(slot.start_local) },
    { key: 'to', label: 'إلى', render: slot => slot.end_local === '24:00' ? 'آخر اليوم' : <>{clock12Text(slot.end_local)}{isOvernight(slot) && <span className="hint"> (اليوم اللي بعده)</span>}</> },
    { key: 'timezone', label: 'المنطقة الزمنية', dir: 'ltr', render: slot => slot.tz },
  ];
  if (writable) columns.push({ key: 'actions', label: 'الإجراءات', render: slot => <>
    <LinkButton type="button" disabled={busy||!!editor||!!remove} onClick={()=>open(slot)}>تعديل الفترة</LinkButton>
    <LinkButton type="button" disabled={busy||!!editor||!!remove} onClick={()=>setRemove(slot)}>حذف الفترة</LinkButton>
  </> });
  return <Panel>{confirmNode}<div className="screen-heading"><div><h3>أوقات التدريس الأسبوعية</h3><p className="hint">بداية العرض بالأحد. التوقيت: {slots[0]?.tz??'غير محدد'}</p></div>{writable&&<ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy||!!editor||!!remove) }} label={<>إضافة فترة</>} onClick={()=>open()} />}</div>
    <ListView label="فترات أوقات التدريس الأسبوعية" rows={slots} rowKey={periodKey} tableLayout="responsive" empty={<EmptyState message="مفيش فترات إتاحة مسجلة."/>} columns={columns}/>
    {writable&&editor&&edit.open&&<form noValidate className="coordination-form" onSubmit={submit}><h4>{editor.slot?'تعديل فترة':'فترة جديدة'}</h4>{invalid&&<ErrorState message="راجع اليوم والأوقات والمنطقة الزمنية. مينفعش تتداخل الفترات أو تتجاوز الحد المسموح."/>}<FieldGroup disabled={busy}>
      <WeekdaySelect label="اليوم" required value={editor.draft.weekday} onChange={v=>update('weekday',v)}/>
      <LocalStartTimeField label="بداية الفترة" required dir="ltr" value={editor.draft.start_local} onChange={v=>update('start_local',v)}/>
      <TextField label="نهاية الفترة" required dir="ltr" placeholder="HH:MM" maxLength={5} value={editor.draft.end_local} onChange={v=>update('end_local',v)} />
      <TextField label="المنطقة الزمنية" required dir="ltr" maxLength={64} value={editor.draft.tz} readOnly={slots.some(s=>s.id!==editor.slot?.id)} onChange={v=>update('tz',v)} />
      <p className="hint">الفترة اللي بتعدي نص الليل بتتسجل على يومين وتتعرض فترة واحدة، وبتتعدل وبتتحذف كلها مع بعض. اكتب 12:00 ص في «إلى» للإشارة لنهاية اليوم.</p>
    </FieldGroup><div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" label={<>حفظ</>} /><LinkButton type="button" disabled={busy} onClick={()=>{setEditor(null);edit.closePanel();}}>رجوع</LinkButton></div></form>}
    {writable&&remove&&<ConfirmDialog title="حذف فترة أوقات التدريس المتاحة" busy={busy} onCancel={()=>setRemove(null)} onConfirm={()=>onDelete(remove)} confirmLabel="تأكيد الحذف"><p>الحذف ممكن يترفض لو الفترة مرتبطة بتجارب أو حصص أو جداول محجوزة.</p></ConfirmDialog>}
  </Panel>;
}
