import { Panel, ErrorState, LoadingState, SectionTitle, DetailList, DetailItem } from '../../../web/ui';
import { useResource } from '../../../web/useResource';
import { ListView } from '../../../web/list/ListView';
import { formatInstant } from '../../../web/format';
import { labelFor } from '../../../web/labels';
import type { Me } from '../../../web/api';
import { listSuspensions, type Suspension, type TeacherLabels } from './client';

// سجل تعليق الطوارئ: آخر تعليق (السبب والملاحظة ومين وامتى) + التعليقات السابقة. المصدر teacher_suspensions،
// والسجلات القديمة اللي قبل 0170 بتيجي من audit_log — عشان كده فيه سطر «سجل قديم» بدل ما نعرض سبب فاضي.
function ReasonText({s,labels}:{s:Suspension;labels:TeacherLabels}){
  if(s.reason_key)return <>{labelFor(labels.teacher_suspend_reasons,s.reason_key)}</>;
  return <>سبب التعليق مش مسجل{s.legacy?' (سجل قديم)':''}</>;
}
export function SuspensionHistory({me,teacherId,active,labels}:{me:Me;teacherId:string;active:boolean;labels:TeacherLabels}){
  const {resource,reload}=useResource(teacherId+':suspensions',s=>listSuspensions(me,teacherId,s));
  if(resource.status==='error')return <Panel><SectionTitle>سجل تعليق الطوارئ</SectionTitle><ErrorState message={resource.message} retry={reload}/></Panel>;
  if(resource.status!=='ready')return <Panel><SectionTitle>سجل تعليق الطوارئ</SectionTitle><LoadingState/></Panel>;
  const rows=resource.data,last=rows[0];
  if(!last)return active?null:<Panel><SectionTitle>سجل تعليق الطوارئ</SectionTitle><p className="hint">الملف مش نشط، ومفيش تعليق مسجل. كمّل بيانات التعليق من «تعديل الملف» أو راجع الإدارة.</p></Panel>;
  return <Panel><SectionTitle>سجل تعليق الطوارئ</SectionTitle>
    {!active&&<DetailList variant="boxed" baseClassName=""><DetailItem label="سبب التعليق"><ReasonText s={last} labels={labels}/></DetailItem><DetailItem label="الملاحظة">{last.note??'مش متاح'}</DetailItem><DetailItem label="اللي عمله">{last.actor_name??'الإدارة'}</DetailItem><DetailItem label="وقت التعليق">{formatInstant(last.at)}</DetailItem><DetailItem label="حالة التعليق">{last.lifted_at?'اتشال في '+formatInstant(last.lifted_at):'لسه شغال'}</DetailItem></DetailList>}
    {(rows.length>1||active)&&<ListView label="سجل تعليقات الطوارئ" rows={rows} rowKey={row=>row.id} tableLayout="responsive" columns={[
      { key: 'at', label: 'وقت التعليق', render: row => formatInstant(row.at) },
      { key: 'reason', label: 'السبب', render: row => <ReasonText s={row} labels={labels}/> },
      { key: 'note', label: 'الملاحظة', render: row => row.note??'مش متاح' },
      { key: 'actor', label: 'اللي عمله', render: row => row.actor_name??'الإدارة' },
      { key: 'status', label: 'الحالة', render: row => row.lifted_at ? 'اتشال في '+formatInstant(row.lifted_at) : 'لسه شغال' },
    ]}/>}
  </Panel>;
}
