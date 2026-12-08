import type { Me } from '../../../web/api';
import { FormViewLayout, FormSheet, RecordStatusBar } from '../../../web/form';
import { headerTone } from '../../../web/status/tones';
import { labelFor } from '../../../web/labels';
import { StatusBadge } from '../../../web/components';
import { useDirectory } from '../../../web/directory';
import { clock12Text, formatDate } from '../../../web/format';
import type { Teacher } from '../../teachers/ui/client';
import { TimeSide } from './TimeSide';
import { LessonActions } from './LessonActions';
import { LessonLinkForm, StartLessonButton } from './LessonLink';
import type { Lesson, LessonAction, LessonLabels } from './types';
import { LESSON_STATUS_TONES } from '../keys';
/** اسم بس؛ الكود في title (مش في النص). لو الاسم مش متاح بنكتب «غير متاح». */
const Named=({name,id}:{name:string|null;id:string})=><bdi dir="auto" title={id}>{name??'مش متاح'}</bdi>;
export function LessonDetail({me,lesson,own,labels,locked,busy,submitDisabled,onSubmit,message,onUpdated}:{me:Me;lesson:Lesson;own:Teacher|null;labels:LessonLabels;locked:boolean;busy?:boolean;submitDisabled?:boolean;onSubmit:(a:LessonAction)=>void|boolean|Promise<boolean|void>;message?:string|null;onUpdated?:(l:Lesson)=>void}){
  const dir=useDirectory(me,[lesson.family_id]),fam=dir.family(lesson.family_id)?.parent_name??null,when=lesson.cairo.date?formatDate(lesson.cairo.date)+' '+clock12Text(lesson.cairo.start):null;
  // موجة ٤: الحالة في شريط الحالة بس — نفس قاعدة الفاتورة والمصروف والاشتراك.
  const states = labels.lesson_statuses.map(l => ({ key: l.key, label: l.label }));
  return <FormViewLayout statusbar={<RecordStatusBar steps={states} active={lesson.status} tone={headerTone(lesson.status)} label="حالة الحصة" />}><FormSheet><section className="card"><h3>تفاصيل الحصة</h3><dl className="sub-details"><dt>الحصة</dt><dd title={lesson.id}>{when?<>حصة <bdi dir="ltr">{when}</bdi></>:'مش متاح'}</dd>{lesson.child_name&&<><dt>الطالب</dt><dd><bdi>{lesson.child_name}</bdi></dd></>}<dt>الأسرة</dt><dd><Named name={fam} id={lesson.family_id}/></dd><dt>الاشتراك</dt><dd><Named name={lesson.child_name?'اشتراك '+lesson.child_name:fam?'اشتراك '+fam:null} id={lesson.subscription_id}/></dd><dt>المدرس الفعلي</dt><dd><Named name={dir.teacher(lesson.teacher_id)} id={lesson.teacher_id}/></dd><dt>القاهرة</dt><dd><TimeSide side={lesson.cairo}/></dd><dt>العميل</dt><dd><TimeSide side={lesson.client}/></dd><dt>الدقائق</dt><dd>{lesson.duration_min}</dd>{lesson.changed_by_party&&<><dt>اللي غيّر الموعد</dt><dd>{labelFor(labels.changed_by_parties,lesson.changed_by_party)}</dd></>}{lesson.rescheduled_to_id&&<><dt>الحصة البديلة</dt><dd title={lesson.rescheduled_to_id}>تم إنشاء حصة بديلة</dd></>}{'join_url' in lesson&&<><dt>رابط الحصة</dt><dd>{lesson.join_url?<bdi dir="ltr" className="cell-id">{lesson.join_url}</bdi>:'مفيش رابط لسه'}</dd></>}</dl><StartLessonButton lesson={lesson}/></section>{onUpdated&&<LessonLinkForm key={'link:'+lesson.id+':'+lesson.updated_at} me={me} lesson={lesson} own={own} locked={locked} onUpdated={onUpdated}/>}<LessonActions key={'actions:'+lesson.id+':'+lesson.updated_at} me={me} lesson={lesson} own={own} labels={labels} busy={busy??locked} submitDisabled={submitDisabled??locked} onSubmit={onSubmit} message={message}/></FormSheet></FormViewLayout>;
}
