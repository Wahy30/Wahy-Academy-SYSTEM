import { ActionButton, LabelSelect } from '../../../web/ui';
import { FormErrorSummary, useValidatedForm } from '../../../web/form';
import { useState } from 'react';
import { labelFor } from '../../../web/labels';
import { LifecycleNote } from './PauseForm';
import { LOCKED_REASON, blankStop, stopFields, type StopDraft } from './lifecycle-fields';
import { MANUAL_STOP_REASONS } from './validation';
import type { LifecycleAction, SubscriptionLabels } from './types';

export function StopForm({labels,locked,busy,onSubmit,onCancel}:{labels:SubscriptionLabels;locked:boolean;busy?:boolean;onSubmit:(a:LifecycleAction)=>void;onCancel:()=>void}){
  const [draft,setDraft]=useState<StopDraft>(blankStop);
  const update=<K extends keyof StopDraft,>(key:K,value:StopDraft[K])=>setDraft(d=>({...d,[key]:value}));
  // نفس شكل الإيقاف المؤقت: زرار شغّال، وكل الناقص بيظهر عند الضغط.
  const form=useValidatedForm(stopFields(),draft,values=>{
    onSubmit({kind:'stop',stop_reason_key:values.stop_reason_key,note:values.note});
    setDraft(d=>({...d,note:''}));
  });
  return <form noValidate className="subscription-lifecycle-form" onSubmit={form.onSubmit}>
    <FormErrorSummary {...form.summary}/>
    <p className="hint">الإيقاف النهائي بيقفل الاشتراك ويلغي الحصص المجدولة الجاية. الحصص الماضية مش هتتغير.</p>
    <LabelSelect label="سبب الإيقاف" emptyLabel="اختار السبب" {...form.field('stop_reason_key')} value={draft.stop_reason_key} disabled={locked} onChange={v=>update('stop_reason_key',v)} options={MANUAL_STOP_REASONS.map(k=>({key:k,label:labelFor(labels.stop_reasons,k)}))}/>
    <LifecycleNote binding={form.field('note')} value={draft.note} disabled={locked} onChange={v=>update('note',v)}/>
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !locked, reason: LOCKED_REASON }} type="submit" className="primary-action" label={<>تأكيد الإيقاف النهائي</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy??locked) }} onClick={onCancel} label={<>رجوع</>} /></div></form>;
}
