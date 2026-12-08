import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useEffect, useState, type FormEvent } from 'react';
import { ErrorState, LabelSelect } from '../../../web/ui/components';
import type { Label } from '../../../web/labels';
import { reportBody, type Action, type Trial } from './validation';
import { TextField } from '../../../web/form';
import { TextArea } from '../../../web/form';
import { LinkButton } from '../../../web/ui/actions';
export function TrialReportForm({trial,labels,busy,onSave,onCancel,onDirtyChange}:{trial:Trial;labels:readonly Label[];busy:boolean;onSave:(action:Action)=>void;onCancel:()=>void;onDirtyChange?:(dirty:boolean)=>void}){
  const [level,setLevel]=useState(trial.report?.level_key??''),[plan,setPlan]=useState(trial.report?.plan??''),[lessons,setLessons]=useState(trial.report?.lessons_per_week?String(trial.report.lessons_per_week):''),[invalid,setInvalid]=useState(false);
  // 8 ديسمبر 2026: الفورم بيقول للشاشة لو فيه تعديل مش محفوظ، عشان الرجوع يسأل قبل ما يضيّعه.
  const initialReport=(trial.report?.level_key??'')+'|'+(trial.report?.plan??'')+'|'+(trial.report?.lessons_per_week?String(trial.report.lessons_per_week):'');
  useEffect(()=>{onDirtyChange?.((level+'|'+plan+'|'+lessons)!==initialReport);},[level,plan,lessons,initialReport,onDirtyChange]);
  function submit(e:FormEvent){e.preventDefault();if(busy)return;const body=reportBody(level,plan,Number(lessons));if(!body){setInvalid(true);return;}onSave({kind:'report',...body});}
  return <Panel as="form" noValidate className="trial-form" onSubmit={submit}><h3>تقرير التجربة</h3>{invalid&&<ErrorState message="اختار المستوى واكتب الخطة (لحد 2000 حرف) وعدد الحصص من 1 إلى 7."/>}
    <fieldset disabled={busy}><LabelSelect label="المستوى" required value={level} options={labels} onChange={setLevel}/><TextArea label="الخطة التعليمية" required maxLength={2000} value={plan} onChange={setPlan}/><p className="hint">اكتب الخطة التعليمية فقط، بدون بيانات تعريفية للطفل أو الأسرة.</p><TextField label="الحصص الأسبوعية" type="number" required min={1} max={7} step={1} value={lessons} onChange={setLessons} /></fieldset>
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" label={<>حفظ التقرير</>} /><LinkButton type="button" disabled={busy} onClick={onCancel}>رجوع</LinkButton></div>
  </Panel>;
}
