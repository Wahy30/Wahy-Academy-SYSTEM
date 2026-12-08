import { useState } from 'react';
import { labelFor } from '../../../web/labels';
import { LifecycleNote } from './PauseForm';
import { MANUAL_STOP_REASONS, oneOf, validNote } from './validation';
import type { LifecycleAction, SubscriptionLabels } from './types';
import { LabelSelect } from '../../../web/components';
export function StopForm({labels,locked,busy,onSubmit,onCancel}:{labels:SubscriptionLabels;locked:boolean;busy?:boolean;onSubmit:(a:LifecycleAction)=>void;onCancel:()=>void}){
  const [reason,setReason]=useState(''),[note,setNote]=useState('');
  return <form noValidate className="subscription-lifecycle-form" onSubmit={e=>{e.preventDefault();if(locked||!oneOf(reason,MANUAL_STOP_REASONS)||!validNote(note))return;onSubmit({kind:'stop',stop_reason_key:reason,note});setNote('');}}>
    <p className="hint">الإيقاف النهائي بيقفل الاشتراك ويلغي الحصص المجدولة الجاية. الحصص الماضية مش هتتغير.</p>
    <LabelSelect label="سبب الإيقاف" emptyLabel="اختار السبب" value={reason} required disabled={locked} onChange={setReason} options={MANUAL_STOP_REASONS.map(k=>({key:k,label:labelFor(labels.stop_reasons,k)}))}/>
    <LifecycleNote value={note} disabled={locked} onChange={setNote}/><div className="screen-actions"><button type="submit" className="primary-action" disabled={locked||!oneOf(reason,MANUAL_STOP_REASONS)||!validNote(note)}>تأكيد الإيقاف النهائي</button><button type="button" disabled={busy??locked} onClick={onCancel}>رجوع</button></div></form>;
}
