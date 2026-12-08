import { Panel } from '../../../web/ui/Panel';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { EmptyState, ConfirmDialog } from '../../../web/ui/components';
import type { Teacher } from '../../teachers/ui/client';
import { canAct, canRebook, type TrialLabels } from './client';
import type { Action, BookingFamily, Trial } from './validation';
import { TrialReportForm } from './TrialReportForm';
import { usePanelHistory } from '../../../web/use-panel-history';
import { useConfirm } from '../../../web/ui/dialog';
import { ActionButton, LinkButton } from '../../../web/ui/actions';
const options:readonly {label:string;action:Action}[]=[{label:'حضرت',action:{kind:'attendance',status:'attended'}},{label:'محضرتش',action:{kind:'attendance',status:'no_show'}},{label:'الرابط اتبعت',action:{kind:'group',group_link_sent:true}},{label:'الأسرة دخلت جروب واتساب التجربة',action:{kind:'group',group_joined:true}},{label:'إلغاء التجربة',action:{kind:'cancel'}},{label:'تسجيل إرسال العرض',action:{kind:'offer'}}];
export function TrialActions({me,trial,own,known,family,labels,busy,onAction,onRebook}:{me:Me;trial:Trial;own:Teacher|null;known:readonly Trial[];family:BookingFamily|null;labels:TrialLabels;busy:boolean;onAction:(a:Action)=>void;onRebook:()=>void}){
  // 8 ديسمبر 2026: تأكيد الإجراء وتقرير التجربة بيدخلوا الهيستوري — الرجوع بيقفلهم ويفضل على التجربة،
  // ولو فيه تعديل مش محفوظ في التقرير بيسأل قبل ما يضيّعه.
  const [formDirty,setFormDirty]=useState(false);
  const {ask,node:dialogNode}=useConfirm();
  const panel=usePanelHistory<string>(()=>{setConfirm(null);setReport(false);setFormDirty(false);},{isDirty:()=>formDirty,onBlocked:()=>{void askDiscard();}});
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، اللي كتبته في تقرير التجربة هيتلغي.',confirmLabel:'سيب التعديل'}))panel.closePanel();}
  const [confirm,setConfirm]=useState<{label:string;action:Action}|null>(null),[report,setReport]=useState(false);
  const canReport=canAct(me,trial,own,'report');
  const choices=options.filter(({action:a})=>canAct(me,trial,own,a.kind)&&!(a.kind==='group'&&(a.group_link_sent&&trial.group_link_sent_at||a.group_joined&&trial.group_joined_at)));
  return <Panel >{dialogNode}<h3>إجراءات التجربة</h3><div className="screen-actions">{choices.map(o=><LinkButton type="button" key={o.label} disabled={busy||report||!!confirm} onClick={()=>{setConfirm(o);panel.openPanel('confirm');}}>{o.label}</LinkButton>)}
    {canRebook(me,trial,own,known,family)&&<LinkButton type="button" disabled={busy||report||!!confirm} onClick={onRebook}>إعادة الحجز</LinkButton>}
    {canReport&&<ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy||report||!!confirm) }} label={<>{trial.report?'تعديل التقرير':'كتابة التقرير'}</>} onClick={()=>{setReport(true);panel.openPanel('report');}} />}</div>
    {!choices.length&&!canRebook(me,trial,own,known,family)&&!canReport&&<EmptyState message={`مفيش إجراءات متاحة لحالة التجربة وصلاحيات حسابك.`} />}
    {panel.open!==null&&confirm&&<ConfirmDialog title={confirm.label} busy={busy} confirmLabel="تأكيد الإجراء" onCancel={()=>{panel.closePanel();setConfirm(null);}} onConfirm={()=>{if(!busy&&canAct(me,trial,own,confirm.action.kind))onAction(confirm.action);}}><p>{confirm.action.kind==='offer'?'ده تسجيل إن العرض اتبعت بالفعل، مش إرسال رسالة أو تغيير مرحلة بطاقة الأسرة.':confirm.action.kind==='group'?'ده تسجيل حالة جروب واتساب التجربة فقط، مش إنشاء جروب أو إرسال رابط.':'تأكيد تسجيل الإجراء على التجربة الحالية؟'}</p></ConfirmDialog>}
    {panel.open!==null&&report&&canReport&&<TrialReportForm trial={trial} labels={labels.child_levels} busy={busy} onSave={onAction} onCancel={()=>{panel.closePanel();setReport(false);}} onDirtyChange={setFormDirty}/>}
  </Panel>;
}
