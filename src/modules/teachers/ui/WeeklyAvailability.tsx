import { useState, type FormEvent } from 'react';
import { ConfirmDialog, EmptyState, ErrorState, WeekdaySelect, LocalStartTimeField } from '../../../web/components';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { clock12Text } from '../../../web/format';
import { orderedSlots, slotChange, slotDraft, WEEKDAYS, type Profile, type Slot, type SlotDraft } from './validation';
import { TextField } from '../../../web/form';
export function WeeklyAvailability({profile,writable,busy,onSave,onDelete}:{profile:Profile;writable:boolean;busy:boolean;onSave:(draft:SlotDraft,slot?:Slot)=>void;onDelete:(slot:Slot)=>void}){
  const [editor,setEditor]=useState<{slot?:Slot;draft:SlotDraft}|null>(null),[remove,setRemove]=useState<Slot|null>(null),[invalid,setInvalid]=useState(false);
  const slots=orderedSlots(profile.availability);
  const open=(slot?:Slot)=>{setInvalid(false);setEditor({slot,draft:slotDraft(slots,slot)});};
  const update=(key:keyof SlotDraft,value:string)=>setEditor(e=>e?{...e,draft:{...e.draft,[key]:value}}:null);
  function submit(e:FormEvent){e.preventDefault();if(!editor||!writable||busy)return;if(!slotChange(editor.draft,slots,editor.slot)){setInvalid(true);return;}onSave(editor.draft,editor.slot);}
  const columns: ListColumn<Slot>[] = [
    { key: 'day', label: 'اليوم', render: slot => WEEKDAYS[slot.weekday] },
    { key: 'from', label: 'من', render: slot => clock12Text(slot.start_local) },
    { key: 'to', label: 'إلى', render: slot => slot.end_local === '24:00' ? 'آخر اليوم' : clock12Text(slot.end_local) },
    { key: 'timezone', label: 'المنطقة الزمنية', dir: 'ltr', render: slot => slot.tz },
  ];
  if (writable) columns.push({ key: 'actions', label: 'الإجراءات', render: slot => <>
    <button type="button" className="link" disabled={busy||!!editor||!!remove} onClick={()=>open(slot)}>تعديل الفترة</button>
    <button type="button" className="link" disabled={busy||!!editor||!!remove} onClick={()=>setRemove(slot)}>حذف الفترة</button>
  </> });
  return <section className="card"><div className="screen-heading"><div><h3>أوقات التدريس الأسبوعية</h3><p className="hint">بداية العرض بالأحد. التوقيت: {slots[0]?.tz??'غير محدد'}</p></div>{writable&&<button className="primary-action" type="button" disabled={busy||!!editor||!!remove} onClick={()=>open()}>إضافة فترة</button>}</div>
    <ListView label="فترات أوقات التدريس الأسبوعية" rows={slots} rowKey={slot=>slot.id} tableLayout="responsive" empty={<EmptyState message="مفيش فترات إتاحة مسجلة."/>} columns={columns}/>
    {writable&&editor&&<form noValidate className="coordination-form" onSubmit={submit}><h4>{editor.slot?'تعديل فترة':'إضافة فترة'}</h4>{invalid&&<ErrorState message="راجع اليوم والأوقات والمنطقة الزمنية. مينفعش تتداخل الفترات أو تتجاوز الحد المسموح."/>}<fieldset disabled={busy}>
      <WeekdaySelect label="اليوم" required value={editor.draft.weekday} onChange={v=>update('weekday',v)}/>
      <LocalStartTimeField label="بداية الفترة" required dir="ltr" value={editor.draft.start_local} onChange={v=>update('start_local',v)}/>
      <TextField label="نهاية الفترة" required dir="ltr" placeholder="HH:MM" maxLength={5} value={editor.draft.end_local} onChange={v=>update('end_local',v)} />
      <TextField label="المنطقة الزمنية" required dir="ltr" maxLength={64} value={editor.draft.tz} readOnly={slots.some(s=>s.id!==editor.slot?.id)} onChange={v=>update('tz',v)} />
      <p className="hint">{editor.slot?'التعديل لفترة واحدة بس. تغيير الفترة لتعدّي نص الليل مش مدعوم.':'الفترة اللي بتعدي نص الليل بتتقسم تلقائيًا على يومين. اكتب 12:00 ص للإشارة لنهاية اليوم. في خانة «إلى» معناها بداية اليوم نفسه.'}</p>
    </fieldset><div className="screen-actions"><button type="submit" className="primary-action" disabled={busy}>حفظ الفترة</button><button type="button" className="link" disabled={busy} onClick={()=>setEditor(null)}>رجوع</button></div></form>}
    {writable&&remove&&<ConfirmDialog title="حذف فترة أوقات التدريس المتاحة" busy={busy} onCancel={()=>setRemove(null)} onConfirm={()=>onDelete(remove)} confirmLabel="تأكيد الحذف"><p>الحذف ممكن يترفض لو الفترة مرتبطة بتجارب أو حصص أو جداول محجوزة.</p></ConfirmDialog>}
  </section>;
}
