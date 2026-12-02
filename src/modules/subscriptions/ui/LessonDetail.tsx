import type { Me } from '../../../web/api';
import { labelFor } from '../../../web/labels';
import { NamedId, StatusBadge } from '../../../web/components';
import { useDirectory } from '../../../web/directory';
import { formatDate } from '../../../web/format';
import type { Teacher } from '../../teachers/ui/client';
import { TimeSide } from './TimeSide';
import { LessonActions } from './LessonActions';
import { LessonLinkForm, StartLessonButton } from './LessonLink';
import type { Lesson, LessonAction, LessonLabels } from './types';
export function LessonDetail({me,lesson,own,labels,locked,onSubmit,onUpdated}:{me:Me;lesson:Lesson;own:Teacher|null;labels:LessonLabels;locked:boolean;onSubmit:(a:LessonAction)=>void;onUpdated?:(l:Lesson)=>void}){
  const dir=useDirectory(me,[lesson.family_id]),fam=dir.family(lesson.family_id)?.parent_name??null,when=lesson.cairo.date?formatDate(lesson.cairo.date)+' '+lesson.cairo.start:null;
  return <><section className="card"><h3>تفاصيل الحصة</h3><dl className="sub-details"><dt>الحصة</dt><dd>{when?<>حصة <bdi dir="ltr">{when}</bdi> <small className="cell-id id-label" data-label="" dir="ltr" title={lesson.id}>{lesson.id}</small></>:<NamedId id={lesson.id}/>}</dd>{lesson.child_name&&<><dt>الطالب</dt><dd><bdi>{lesson.child_name}</bdi></dd></>}<dt>الأسرة</dt><dd><NamedId name={fam} id={lesson.family_id}/></dd><dt>الاشتراك</dt><dd><NamedId name={fam?'اشتراك '+fam:null} id={lesson.subscription_id}/></dd><dt>المدرس الفعلي</dt><dd><NamedId name={dir.teacher(lesson.teacher_id)} id={lesson.teacher_id}/></dd><dt>القاهرة</dt><dd><TimeSide side={lesson.cairo}/></dd><dt>العميل</dt><dd><TimeSide side={lesson.client}/></dd><dt>الدقائق</dt><dd>{lesson.duration_min}</dd><dt>الحالة</dt><dd><StatusBadge>{labelFor(labels.lesson_statuses,lesson.status)}</StatusBadge></dd><dt>طرف التغيير</dt><dd>{lesson.changed_by_party?labelFor(labels.changed_by_parties,lesson.changed_by_party):'—'}</dd>{lesson.rescheduled_to_id&&<><dt>الحصة البديلة</dt><dd><NamedId id={lesson.rescheduled_to_id}/></dd></>}{'join_url' in lesson&&<><dt>رابط الحصة</dt><dd>{lesson.join_url?<bdi dir="ltr" className="cell-id">{lesson.join_url}</bdi>:'مفيش رابط لسه'}</dd></>}</dl><StartLessonButton lesson={lesson}/></section>{onUpdated&&<LessonLinkForm key={lesson.id+':'+lesson.updated_at} me={me} lesson={lesson} own={own} locked={locked} onUpdated={onUpdated}/>}<LessonActions key={lesson.id+':'+lesson.updated_at} me={me} lesson={lesson} own={own} labels={labels} locked={locked} onSubmit={onSubmit}/></>;
}
