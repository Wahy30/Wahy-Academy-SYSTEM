import type { ReactNode } from 'react';
import { DataTable,StatusBadge } from '../../../../web/components';
import { formatDate } from '../../../../web/format';
import { PACKAGE_LABELS,SUBSCRIPTION_STATUS_LABELS } from '../../keys';
import { CHILD_LEVEL_LABELS,CHILD_GOAL_LABELS } from '../../../families/keys';
import type { Student,StudentNames,StudentLabels,StudentPlan } from './client';
export function Unavailable(){return <span className="students-unavailable">غير متاح</span>;}
const show=(v:string|null|undefined):ReactNode=>v??<Unavailable/>;
const identity=(v:string|null)=>(v?<bdi dir="ltr" className="students-id">{v}</bdi>:<Unavailable/>);
const number=(v:number|null|undefined)=>v==null?<Unavailable/>:v.toLocaleString('ar-EG');
function label(labels:StudentLabels,catalog:keyof StudentLabels,key:string|null|undefined,defaults:Record<string,string>):ReactNode{return show(key?(labels[catalog]?.find(l=>l.key===key)?.label??(Object.hasOwn(defaults,key)?defaults[key]:null)):null);}
function Field({label,children}:{label:string;children:ReactNode}){return <div><dt>{label}</dt><dd>{children}</dd></div>;}
const date=(v:string|null)=>{const d=formatDate(v);return show(d==='—'?null:d);};
function Plans({student,labels}:{student:Student;labels:StudentLabels}){
  return <div className="students-plans">{student.plans.map(p=><section key={p.id} className="students-plan"><strong>{label(labels,'packages',p.package?.key,PACKAGE_LABELS)}</strong><dl><Field label="معرّف الاشتراك">{identity(p.id)}</Field><Field label="معرّف الأسرة">{identity(p.family_id)}</Field><Field label="معرّف المدرس">{identity(p.teacher_id)}</Field><Field label="مدة الحصة (دقيقة)">{number(p.package?.lesson_minutes)}</Field><Field label="الحصص أسبوعيًا">{number(p.package?.lessons_per_week)}</Field><Field label="بداية الاشتراك">{date(p.start_date)}</Field></dl></section>)}</div>;
}
export function StudentRows({students,names,labels}:{students:readonly Student[];names:Record<string,StudentNames>;labels:StudentLabels}){
  const status=<span className="students-status"><StatusBadge>{label(labels,'subscription_statuses','active',SUBSCRIPTION_STATUS_LABELS)}</StatusBadge></span>;
  const packages=(s:Student)=>s.plans.map(p=><div key={p.id}>{label(labels,'packages',p.package?.key,PACKAGE_LABELS)}</div>);
  const teachers=(s:Student)=>[...new Set(s.plans.map(p=>p.teacher_id))].map(t=><div key={t}>{identity(t)}</div>);
  const summary=(s:Student)=>s.plans.map((p:StudentPlan)=><div key={p.id}>{number(p.package?.lesson_minutes)} دقيقة · {number(p.package?.lessons_per_week)} حصة</div>);
  const profile=(s:Student)=><dl><Field label="معرّف الطالب">{identity(s.id)}</Field><Field label="معرّف الأسرة">{identity(s.familyId)}</Field><Field label="المستوى">{label(labels,'child_levels',names[s.id]?.level,CHILD_LEVEL_LABELS)}</Field><Field label="الهدف">{label(labels,'child_goals',names[s.id]?.goal,CHILD_GOAL_LABELS)}</Field></dl>;
  return <><div className="students-desktop"><DataTable label="قائمة الطلاب"><thead><tr>{['الطالب','الأسرة','المستوى','الهدف','معرّف المدرس','الباقة','المدة والحصص أسبوعيًا','بداية الاشتراك','الحالة'].map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead><tbody>{students.map(s=><tr key={s.id}><td><strong>{show(names[s.id]?.name)}</strong><small>{identity(s.id)}</small><details><summary>تفاصيل الاشتراكات</summary><Plans student={s} labels={labels}/></details></td><td>{show(names[s.id]?.familyName)}</td><td>{label(labels,'child_levels',names[s.id]?.level,CHILD_LEVEL_LABELS)}</td><td>{label(labels,'child_goals',names[s.id]?.goal,CHILD_GOAL_LABELS)}</td><td>{teachers(s)}</td><td>{packages(s)}</td><td>{summary(s)}</td><td>{s.plans.map(p=><div key={p.id}>{date(p.start_date)}</div>)}</td><td>{status}</td></tr>)}</tbody></DataTable></div>
    <div className="students-mobile" role="list" aria-label="قائمة الطلاب">{students.map(s=><article key={s.id} role="listitem" className="students-card"><header><strong>{show(names[s.id]?.name)}</strong>{status}</header><dl><Field label="الأسرة">{show(names[s.id]?.familyName)}</Field><Field label="الباقة">{packages(s)}</Field><Field label="معرّف المدرس">{teachers(s)}</Field></dl><details><summary>تفاصيل</summary>{profile(s)}<Plans student={s} labels={labels}/></details></article>)}</div></>;
}
