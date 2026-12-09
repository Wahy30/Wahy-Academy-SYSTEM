import { Panel, ActionButton, EmptyState, LabelSelect, ltrIsolate, FieldGroup } from '../../../web/ui';
import { useState } from 'react';
import { labelFor, type Label } from '../../../web/labels';
import { formatInstant } from '../../../web/format';
import { FormErrorSummary, TextField, useValidatedForm } from '../../../web/form';
import { ANSWER_MAX, NOTE_MAX, answerFields, objectionFields } from './qualification-fields';
import { versioned, type Answer, type Objection, type Change, type FamilyLabels } from './client';
import { TextArea } from '../../../web/form';
export function answerChange(key:string,answer:string,options:readonly Label[],current?:Answer):Change|null {
  if(!options.some(l=>l.key===key)||!answer.trim()||answer.trim().length>500)return null;
  const body={question_key:key,answer:answer.trim()};
  return {method:'POST',suffix:'/qualification',body:current?versioned(current.updated_at,body):body};
}
function Question({label,current,privateFields,writable,busy,onChange}:{label:Label;current?:Answer;privateFields:boolean;writable:boolean;busy:boolean;onChange:(c:Change)=>void}) {
  const [answer,setAnswer]=useState(current?.answer??'');
  // الخانات موصوفة في `qualification-fields.ts`؛ الشاشة بتربط وبتبعت بس.
  const form=useValidatedForm(answerFields(label.label),{answer},(v)=>{const c=answerChange(label.key,v.answer,[label],current);if(writable&&!busy&&c)onChange(c);});
  // السؤال بيتكتب مرة واحدة: في وضع القراءة في العمود الشمال، وفي وضع الكتابة الليبل ملك TextField نفسه.
  return <div className="sales-row">{!writable&&<div><b>{label.label}</b><p>{current?privateFields?current.answer:'اتجاوب عليه':'لسه ما اتجاوبش عليه'}</p></div>}{writable&&<form noValidate className="sales-inline" onSubmit={form.onSubmit} autoComplete="off"><FormErrorSummary {...form.summary} /><TextField label={label.label} value={answer} maxLength={ANSWER_MAX} disabled={busy} reason={busy?'مش متاح أثناء الحفظ — استنى لحد ما يخلص.':null} onChange={setAnswer} {...form.field('answer')}/><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" label={<>حفظ الإجابة</>} /></form>}</div>;
}
export function FamilyQualification({answers,objections,labels,privateFields,writable,busy,onChange}:{answers:Answer[];objections:Objection[];labels:FamilyLabels;privateFields:boolean;writable:boolean;busy:boolean;onChange:(c:Change)=>void}){
  const [key,setKey]=useState(''),[note,setNote]=useState('');
  const objectionForm=useValidatedForm(objectionFields(labels.objections),{objection:key,note},(v)=>{if(!busy)onChange({method:'POST',suffix:'/objections',body:{objection_key:v.objection,note:v.note.trim()||null}});});
  const objectionKey=objectionForm.field('objection');
  return <><Panel><h3>التأهيل</h3><p className="hint">تم تسجيل {ltrIsolate(answers.length)} من {ltrIsolate(labels.qualification_questions.length)} إجابات. تسجيل الإجابة لا ينقل المرحلة تلقائيًا. التأهيل: داخل السوق المستهدف، أجاب على الأسئلة الأساسية ومهتم بخدمة بنقدمها.</p>{labels.qualification_questions.map(l=><Question key={l.key} label={l} current={answers.find(a=>a.question_key===l.key)} privateFields={privateFields} writable={writable} busy={busy} onChange={onChange}/>)}</Panel>
  <Panel><h3>الاعتراضات</h3>{objections.length===0&&<EmptyState message={`مفيش اعتراضات مسجلة.`} />}{objections.map(o=><div className="sales-row" key={o.id}><div><b>{labelFor(labels.objections,o.objection_key)}</b>{privateFields&&o.note&&<p>{o.note}</p>}<p className="hint">{formatInstant(o.at)} — القاهرة</p></div></div>)}
  {writable&&<form noValidate className="sales-form" autoComplete="off" onSubmit={objectionForm.onSubmit}><FormErrorSummary {...objectionForm.summary} /><FieldGroup disabled={busy}><div className="sales-fields"><LabelSelect label="نوع الاعتراض" required options={labels.objections} value={key} onChange={setKey} id={objectionKey.id} message={objectionKey.message} invalid={objectionKey.invalid}/><TextArea label="ملاحظة" maxLength={NOTE_MAX} value={note} onChange={setNote} {...objectionForm.field('note')}/></div></FieldGroup><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="primary-action" type="submit" label={<>تسجيل الاعتراض</>} /></form>}</Panel></>;
}
