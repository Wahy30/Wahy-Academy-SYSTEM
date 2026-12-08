import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { KINDS } from './mapping-model';
import { EmptyState } from '../../../web/ui/components';
import { safeReason, type Report } from './import-client';
import { KIND_LABELS } from './MappingEditor';
import { ImportTable } from './ImportTable';
import { ListView } from '../../../web/list/ListView';
import { Pager } from '../../../web/control-panel/Pager';
const reasonLabels:Record<string,string>={client_invalid:'المعاينة فشلت. ارفع الملف تاني، ولو اتكررت كلّم الإدارة.',server_rejected:'السيستم رفض الصف قبل إدراجه',dependency_failed:'مرجع السطر ده فشل. راجع المرجع في الملف وارفعه تاني.',duplicate_or_ambiguous_teacher:'مدرس مكرر أو ملتبس',duplicate_or_ambiguous_child:'طفل مكرر أو ملتبس',duplicate_or_ambiguous_subscription:'اشتراك مكرر أو ملتبس',no_list_price:'مفيش سعر مطابق في القائمة',importer_inactive:'حسابك اللي بيستورد مش نشط. كلّم المالك يفعّله وبعدها ابدأ الاستيراد تاني.',teacher_account_inactive:'حساب المدرس مش نشط. فعّله أو شيل سطره من الملف.',existing_teacher:'مدرس موجود مطابق',existing_teacher_differs:'مدرس موجود ببيانات مختلفة',invalid_teacher:'بيانات المدرس مش صالحة. راجع سطره في الملف وارفعه تاني.',invalid_family:'بيانات الأسرة مش صالحة. راجع سطرها في الملف وارفعه تاني.',family_contact_conflict:'تعارض في مراجع الأسرة',existing_family_differs:'أسرة موجودة ببيانات مختلفة',existing_family:'أسرة موجودة',family_closed:'أسرة مقفولة',invalid_child:'بيانات الطفل مش صالحة. راجع سطره في الملف وارفعه تاني.',family_or_child_invalid:'مرجع الأسرة أو الطفل مش صالح. راجعه في الملف وارفعه تاني.',invalid_subscription:'بيانات الاشتراك مش صالحة. راجع سطره في الملف وارفعه تاني.',teacher_at_capacity:'المدرس بلغ حد الساعات',teacher_unavailable:'المدرس مش متاح للاشتراك ده. اختار مدرس تاني في الملف وارفعه تاني.',schedule_conflict:'تعارض في المواعيد',teacher_not_bookable:'المدرس مش قابل للحجز',job_failed_or_expired:'مهمة الاستيراد فشلت أو انتهت. ابدأ الاستيراد من الأول.',family_erased:'اتخفت هوية الأسرة',contact_removed:'اتحذفت وسيلة الاتصال',unknown_reason:'سبب مش معروف'};
// كود السبب الإنجليزي مبيظهرش للموظف (معيار رسائل الخطأ 5 ديسمبر): النص العربي بس، والكود في اللوج.
const reasonText=(v:unknown)=>{const code=safeReason(v);console.info('import row reason',JSON.stringify({code}));return reasonLabels[code]??'سبب مش معروف';};
// QA-I16: honest counts. "نجح" used to mix new records with reused existing ones, and rows that never reached the
// server were invisible. Now: expected (from the workbook), received, created, already existed, failed, pending, not sent.
const missing=(declared:number|null,total:number)=>declared===null?null:Math.max(declared-total,0);
const dash=(n:number|null)=>n===null?'مش متاح':n;
export function ImportReport({report,onNext,onRefresh,busy}:{report:Report;onNext:()=>void;onRefresh:()=>void;busy:boolean}){
  const known=KINDS.every(k=>report.declared[k]!==null),expected=known?KINDS.reduce((n,k)=>n+(report.declared[k]??0),0):null,notSent=missing(expected,report.total);
  return <Panel ><h3>التقرير الدائم، {report.status==='completed'?'مكتمل':report.status==='sealed'?'مقفول للاستقبال':'مفتوح (مكملش)'}</h3>
  {report.status!=='completed'&&<p role="alert">{notSent?`الاستيراد مكملش: وصل للسيستم ${report.total} صف من ${expected}، و${notSent} صف لسه متبعتش خالص. الأرقام دي جزئية. كمّل الاستيراد بنفس الملف ونفس رقم الجلسة.`:'الاستيراد لسه مكملش، فالأرقام دي جزئية لحد ما يبقى «مكتمل».'}</p>}
  <p role="status">المتوقع من الملف: {dash(expected)} · وصل للسيستم: {report.total} · اتعمل جديد: {report.succeeded-report.existing} · كان موجود قبل كده (اتربط من غير تعديل): {report.existing} · فشل: {report.failed} · منتظر: {report.pending} · لسه متبعتش: {dash(notSent)}</p>
  <p>مكرر مرفوض (ضمن الفاشل): {report.duplicates_rejected} · بدون سعر مطابق (ضمن الجديد): {report.no_list_price}</p>
  <ListView label="الأعداد حسب النوع" rows={KINDS} rowKey={k=>k} tableAdapter={ImportTable} columns={[
    {key:'kind',label:'النوع',render:k=><>{KIND_LABELS[k]}</>},
    {key:'declared',label:'المتوقع',render:k=><>{dash(report.declared[k])}</>},
    {key:'total',label:'وصل',render:k=><>{report.by_kind[k].total}</>},
    {key:'created',label:'اتعمل جديد',render:k=><>{report.by_kind[k].succeeded-report.by_kind[k].existing}</>},
    {key:'existing',label:'كان موجود',render:k=><>{report.by_kind[k].existing}</>},
    {key:'failed',label:'فشل',render:k=><>{report.by_kind[k].failed}</>},
    {key:'pending',label:'منتظر',render:k=><>{report.by_kind[k].pending}</>},
    {key:'not_sent',label:'لسه متبعتش',render:k=><>{dash(missing(report.declared[k],report.by_kind[k].total))}</>},
    {key:'duplicates',label:'مكرر مرفوض',render:k=><>{report.by_kind[k].duplicates_rejected}</>},
    {key:'no_price',label:'بدون سعر مطابق',render:k=><>{report.by_kind[k].no_list_price}</>}]}/>
  <ListView label="صفوف التقرير" rows={report.rows} rowKey={r=>r.kind+':'+r.row_number} tableAdapter={ImportTable} empty={<EmptyState message="التقرير مفيهوش صفوف."/>} columns={[
    {key:'kind',label:'النوع',render:r=><>{KIND_LABELS[r.kind]}</>},
    {key:'row',label:'الصف',render:r=><>{r.row_number}</>},
    {key:'status',label:'الحالة',render:r=><>{{pending:'منتظر',succeeded:'نجح',failed:'فشل',erased:'محذوف'}[r.status]}</>},
    {key:'reason',label:'السبب الثابت',render:r=><>{r.reason_key===null?'مش محدد':reasonText(r.reason_key)}</>},
    {key:'origin',label:'المصدر',render:r=><>{r.origin==='client'?'الواجهة (مش مؤكد من السيستم)':'السيستم'}</>}]}/>
  <div className="import-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={onRefresh} label={<>تحديث / أول صفحة</>} /><Pager showPrevious={false} label="صفوف التقرير" canPrev={false} canNext={!busy&&!!report.next} nextReason={!report.next?"مفيش صفحة تانية.":null} onPrev={()=>{}} onNext={onNext} /></div></Panel>;
}
