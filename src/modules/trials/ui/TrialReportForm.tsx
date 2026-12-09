import { Panel, ActionButton, LabelSelect, LinkButton, FieldGroup } from '../../../web/ui';
import { useEffect, useMemo, useState } from 'react';
import type { Label } from '../../../web/labels';
import { reportBody, type Action, type Trial } from './validation';
import { PLAN_MAX, trialReportFields } from './trial-report-fields';
import { FormErrorSummary, TextField, TextArea, useValidatedForm } from '../../../web/form';
export function TrialReportForm({trial,labels,busy,onSave,onCancel,onDirtyChange}:{trial:Trial;labels:readonly Label[];busy:boolean;onSave:(action:Action)=>void;onCancel:()=>void;onDirtyChange?:(dirty:boolean)=>void}){
  const [level,setLevel]=useState(trial.report?.level_key??''),[plan,setPlan]=useState(trial.report?.plan??''),[lessons,setLessons]=useState(trial.report?.lessons_per_week?String(trial.report.lessons_per_week):'');
  // 8 ديسمبر 2026: الفورم بيقول للشاشة لو فيه تعديل مش محفوظ، عشان الرجوع يسأل قبل ما يضيّعه.
  const initialReport=(trial.report?.level_key??'')+'|'+(trial.report?.plan??'')+'|'+(trial.report?.lessons_per_week?String(trial.report.lessons_per_week):'');
  useEffect(()=>{onDirtyChange?.((level+'|'+plan+'|'+lessons)!==initialReport);},[level,plan,lessons,initialReport,onDirtyChange]);
  // الخانات موصوفة في `trial-report-fields.ts`؛ الشاشة بتربط وبتبني الجسم بس.
  const fields=useMemo(()=>trialReportFields(labels),[labels]);
  const values=useMemo(()=>({level,plan,lessons}),[level,plan,lessons]);
  const form=useValidatedForm(fields,values,(v)=>{const body=reportBody(v.level,v.plan,Number(v.lessons));if(body)onSave({kind:'report',...body});});
  const levelField=form.field('level');
  return <Panel as="form" noValidate className="trial-form" onSubmit={form.onSubmit}><h3>تقرير التجربة</h3><FormErrorSummary {...form.summary} />
    <FieldGroup disabled={busy}><LabelSelect label="المستوى" required value={level} options={labels} onChange={setLevel} id={levelField.id} message={levelField.message} invalid={levelField.invalid}/><TextArea label="الخطة التعليمية" maxLength={PLAN_MAX} value={plan} onChange={setPlan} {...form.field('plan')}/><p className="hint">اكتب الخطة التعليمية فقط، بدون بيانات تعريفية للطفل أو الأسرة.</p><TextField label="الحصص الأسبوعية" type="number" min={1} max={7} step={1} value={lessons} onChange={setLessons} {...form.field('lessons')} /></FieldGroup>
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" label={<>حفظ التقرير</>} /><LinkButton type="button" disabled={busy} onClick={onCancel}>رجوع</LinkButton></div>
  </Panel>;
}
