import { useState,type FormEvent } from 'react';
import type { Me } from '../../../../web/api';
import { accessKey,permissionScope } from '../../../../web/access';
import { EmptyState,ErrorState,LoadingState,PageHeader,StatusBadge,FilterBar } from '../../../../web/components';
import { useResource } from '../../../../web/useResource';
import { canReadStudents,canReadStudentNames,emptyFilter,loadStudents,loadStudentLabels,loadStudentNames,validStudentFilter,STUDENT_LIMIT,STUDENT_PAGE_SIZE,type StudentFilter,type StudentList,type StudentLabels } from './client';
import { StudentRows,Unavailable } from './StudentRows';
const num=(v:number)=>v.toLocaleString('ar-EG');
export function Students({me}:{me:Me}){
  if(!canReadStudents(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <Screen key={JSON.stringify([me.user.id,accessKey(me)])} me={me}/>;
}
function Screen({me}:{me:Me}){
  const [draft,setDraft]=useState<StudentFilter>(emptyFilter),[query,setQuery]=useState<StudentFilter>(emptyFilter),[invalid,setInvalid]=useState(false);
  const data=useResource(JSON.stringify(query),s=>loadStudents(me,query,s)),labels=useResource(permissionScope(me,'account.self')==='all'?'student-labels':null,s=>loadStudentLabels(me,s));
  const result=data.resource,own=permissionScope(me,'subscriptions.read')==='own';
  function apply(e:FormEvent){e.preventDefault();const next={teacher_id:own?'':draft.teacher_id.trim(),child_id:draft.child_id.trim(),family_id:draft.family_id.trim()};if(!validStudentFilter(next)){setInvalid(true);return;}setInvalid(false);if(JSON.stringify(next)===JSON.stringify(query))data.reload();else setQuery(next);}
  function refresh(){data.reload();labels.reload();}
  return <section className="students-screen" dir="rtl"><PageHeader title="الطلاب" action={<StatusBadge>قراءة فقط</StatusBadge>}><p>الأطفال أصحاب الاشتراكات النشطة، حسب نطاق حسابك.</p></PageHeader><section className="students-panel"><div className="students-toolbar"><h3>قائمة الطلاب</h3><button type="button" className="students-secondary" onClick={refresh}>تحديث البيانات</button></div>
    <form onSubmit={apply}><FilterBar>{(['teacher_id','child_id','family_id'] as const).filter(k=>!own||k!=='teacher_id').map(k=><label key={k}>{{teacher_id:'معرّف المدرس',child_id:'معرّف الطالب',family_id:'معرّف الأسرة'}[k]}<input dir="ltr" value={draft[k]} maxLength={128} onChange={e=>setDraft(old=>({...old,[k]:e.target.value}))} autoComplete="off"/></label>)}<button type="submit" className="primary-action">عرض النتائج</button></FilterBar></form>{invalid&&<ErrorState message="راجع المعرفات المدخلة."/>}
    <p className="students-note">حتى {num(STUDENT_LIMIT)} اشتراك نشط في الطلب، مع عرض كل طالب مرة واحدة. إجمالي طلاب الأكاديمية: <Unavailable/></p>
    {result.status==='error'?<div className="students-state students-error"><h3>تعذر تحميل الطلاب</h3><ErrorState message={result.message} retry={refresh}/></div>:result.status==='ready'?<List me={me} data={result.data} labels={labels.resource.status==='ready'?labels.resource.data:{}}/>:<div className="students-state"><LoadingState/><div className="students-skeleton" aria-hidden="true"><span/><span/><span/></div></div>}
  </section></section>;
}
function List({me,data,labels}:{me:Me;data:StudentList;labels:StudentLabels}){
  const [page,setPage]=useState(0),[name,setName]=useState(''),pages=Math.max(1,Math.ceil(data.students.length/STUDENT_PAGE_SIZE)),pageRows=data.students.slice(page*STUDENT_PAGE_SIZE,(page+1)*STUDENT_PAGE_SIZE),allowed=canReadStudentNames(me);
  const enriched=useResource(allowed&&pageRows.length?JSON.stringify([page,pageRows.map(s=>[s.id,s.familyId])]):null,s=>loadStudentNames(me,pageRows,s)),resource=enriched.resource;
  const names=resource.status==='ready'?resource.data.names:{},needle=name.trim().toLocaleLowerCase(),visible=pageRows.filter(s=>!needle||s.id.toLocaleLowerCase().includes(needle)||(names[s.id]?.name??'').toLocaleLowerCase().includes(needle));
  return <><div className="students-count"><span>الطلاب في النتائج المستلمة</span><strong>{num(data.students.length)}</strong></div>
    {data.limitReached&&<p className="students-note" role="status">تم الوصول إلى حد الاشتراكات؛ النتائج قد تكون غير كاملة. لا توجد صفحات إضافية من الخادم.</p>}{data.scopeMismatch&&<p className="students-note" role="status">تم استبعاد نتائج خارج نطاق المدرس.</p>}
    {!allowed&&<p className="students-note">أسماء الطلاب والأسر ومستوياتهم وأهدافهم غير متاحة ضمن صلاحية حسابك.</p>}
    {data.students.length===0?<div className="students-state"><EmptyState message="لا يوجد طلاب مطابقون في النتائج الحالية."/></div>:<>
      <label className="students-search">بحث بالاسم أو المعرّف (الصفحة الحالية)<input value={name} onChange={e=>setName(e.target.value)} autoComplete="off"/></label>
      {resource.status==='loading'&&<p role="status" className="students-note">جاري تحميل الأسماء المتاحة…</p>}{resource.status==='error'?<ErrorState message={resource.message} retry={enriched.reload}/>:resource.status==='ready'&&resource.data.partial&&<ErrorState message="تعذر تحميل بعض بيانات الأسماء." retry={enriched.reload}/>}
      {visible.length?<StudentRows students={visible} names={names} labels={labels}/>:<div className="students-state"><EmptyState message={resource.status==='loading'?'جاري تحميل الأسماء المتاحة للبحث.':'لا توجد نتائج مطابقة في الصفحة الحالية.'}/></div>}
      <div className="students-pager"><button type="button" className="students-secondary" disabled={page===0} onClick={()=>{setName('');setPage(p=>p-1);}}>السابقة</button><span>صفحة {num(page+1)} من {num(pages)} · النتائج المستلمة فقط</span><button type="button" className="students-secondary" disabled={page+1>=pages} onClick={()=>{setName('');setPage(p=>p+1);}}>التالية</button></div>
    </>}
  </>;
}
