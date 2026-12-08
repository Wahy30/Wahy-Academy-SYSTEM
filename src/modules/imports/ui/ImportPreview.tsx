import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState } from 'react';
import { EmptyState } from '../../../web/ui/components';
import { LIMITS, KINDS } from './mapping-model';
import { KIND_LABELS } from './MappingEditor';
import type { Preview } from './normalize';
import { safeError } from './import-client';
import { ImportTable } from './ImportTable';
import { ListView } from '../../../web/list/ListView';
import { CheckField } from '../../../web/form';
const labels:Record<string,string>={required:'قيمة مطلوبة',invalid_value:'القيمة مش صالحة. صحّحه في الملف وارفعه تاني.',invalid_enum:'مفتاح مش معتمد',invalid_reference:'المرجع مش صالح. صحّحه في الملف وارفعه تاني.. صحّحه في الملف وارفعه تاني.',invalid_amount:'المبلغ مش صالح. اكتبه كرقم في الملف وارفعه تاني.',invalid_date:'التاريخ مش صالح أو مش واضح. اكتب تاريخ حقيقي في الملف وارفعه تاني.',invalid_list:'القائمة مش صالحة. راجع شكلها في الملف وارفعه تاني.',invalid_schedule:'المواعيد مش صالحة. راجعها في الملف وارفعه تاني.',invalid_phone:'رقم التليفون مش صالح. اكتبه كنص صحيح في الملف وارفعه تاني.',duplicate_phone:'تليفون مكرر',body_limit:'حجم الصف أكبر من المسموح',dependency_failed:'الالمرجع مش صالح. صحّحه في الملف وارفعه تاني.. صحّحه في الملف وارفعه تاني.',layout_changed:'شكل الملف اتغير عن وقت المعاينة. ارفع الملف تاني وابدأ المعاينة من الأول.',unknown_field:'حقل مش معتمد',ambiguous_mapping:'ربط ملتبس',required_mapping:'ربط الحقول المطلوبة ناقص',exclusive_reference:'اختار مرجع واحد فقط',conversion_required:'حدد طريقة التحويل',workbook_limit:'عدد الصفوف أكبر من الحد المسموح',workbook_empty:'الملف مفيهوش صفوف بيانات. ضيف صفوف تحت صف العناوين وجرب تاني.'};
export function issueLabel(code:string){return labels[code]??safeError(new Error(code));}
const fieldLabels:Record<string,string>={workbook:'الملف',mapping:'ربط الحقول',row:'الصف',row_number:'رقم الصف'};
export function fieldLabel(field:string){return fieldLabels[field]??(KIND_LABELS as Record<string,string>)[field]??field;}
export function ImportPreview({preview,confirmed,onConfirm,allowRejected,onAllow}:{preview:Preview;confirmed:boolean;onConfirm:(v:boolean)=>void;allowRejected:boolean;onAllow:(v:boolean)=>void}){
  const [page,setPage]=useState(0),bad=preview.rows.filter(r=>r.issues.length).length;
  // نفس الشرط اللي بيعطّل المربع هو اللي بيطلّع السبب — سبب ثابت لحقل بيفتح ويقفل غلط.
  const confirmBlocked=!!preview.issues.length||!preview.rows.length||(bad>0&&!allowRejected);
  const confirmReason=!preview.rows.length?'مفيش صفوف في المعاينة.':preview.issues.length?'في أخطاء في الربط لازم تتحل الأول.':bad>0&&!allowRejected?'في صفوف مرفوضة — علّم استيراد الصالح أو صلّحها.':null;
  const pages=Math.max(1,Math.ceil(preview.rows.length/LIMITS.preview)),p=Math.min(page,pages-1);
  return <Panel ><h3>3. المعاينة</h3><p>الإجمالي: {preview.rows.length} · صالح مبدئيًا: {preview.rows.length-bad} · به أخطاء: {bad}</p>
  <p className="hint">التحقق المحلي مش ضمان قبول السيستم. القيم ظاهرة هنا للمراجعة بس. أخطاء التقرير مش بتعرض القيم.</p>
  {preview.issues.map((i,n)=><p className="error" key={n}>{fieldLabel(i.field)}: {issueLabel(i.code)}</p>)}
  <ListView label="معاينة الصفوف" rows={preview.rows.slice(p*LIMITS.preview,(p+1)*LIMITS.preview)} rowKey={r=>r.kind+':'+r.row_number} tableAdapter={ImportTable} empty={<EmptyState message="مفيش صفوف في المعاينة على الصفحة دي."/>} columns={[
    {key:'kind',label:'النوع',render:r=><>{KIND_LABELS[r.kind]}</>},
    {key:'row',label:'الصف',render:r=><>{r.row_number}</>},
    {key:'cells',label:'القيم المحولة',render:r=><dl>{Object.entries(r.cells).map(([k,v])=><div key={k}><dt><code>{k}</code></dt><dd>{typeof v==='string'?v:JSON.stringify(v)}</dd></div>)}</dl>},
    {key:'issues',label:'الأخطاء',render:r=><>{r.issues.length?r.issues.map((i,n)=><div key={n} className="error">{fieldLabel(i.field)}: {issueLabel(i.code)}</div>):'صالح مبدئيًا'}</>}]}/>
  <div className="import-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!p) }} onClick={()=>setPage(p-1)} label={<>السابق</>} /><span>{p+1} / {pages}</span><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(p+1>=pages) }} onClick={()=>setPage(p+1)} label={<>التالي</>} /></div>
  {bad>0&&<CheckField ariaLabel="استيراد الصالح وتسجيل الباقي كمرفوض" label="استيراد الصالح وتسجيل الباقي كمرفوض" checked={allowRejected} onChange={onAllow}/>}
  <CheckField ariaLabel="راجعت الربط والمعاينة وأوافق على إرسال الصفوف" label="راجعت الربط والمعاينة وأوافق على إرسال الصفوف" checked={confirmed} disabled={confirmBlocked} reason={confirmReason} onChange={onConfirm}/>
  </Panel>;
}
