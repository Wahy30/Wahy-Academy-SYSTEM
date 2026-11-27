import { useState,type FormEvent } from 'react';
import type { Me } from '../../../../web/api';
import { accessKey } from '../../../../web/access';
import { EmptyState,ErrorState,LoadingState,PageHeader } from '../../../../web/components';
import { useResource } from '../../../../web/useResource';
import { moneyText } from '../../../billing/ui/money';
import { canDashboard,canMetric,DEFAULT_FILTERS,loadDashboardDemo,validFilters,type DashboardLoader } from './demo';
import type { Metric,MetricKey,Reason,Scenario,Source } from './types';
export const DESIGN_NOTICE='اقتراح من المهندس وشات جي بي تي (بتفويض من أحمد، المستخدم)، مراجعة الـ011، غير مؤكد من المالك';
const names:Record<MetricKey,{title:string;definition:string;basis:string}>={
 meta_cost_per_conversation:{title:'تكلفة محادثة Meta',definition:'الصرف المختار ÷ محادثات Meta المسجلة، في نفس العملة والفترة.',basis:'تاريخ الصرف والتسجيل'},
 meta_cost_per_lead:{title:'تكلفة عميل محتمل (Meta CPL)',definition:'الصرف المختار ÷ العملاء المحتملين المسجلين في Meta، وليس الأسر المؤهلة.',basis:'تاريخ الصرف والتسجيل'},
 attribution_coverage:{title:'تغطية الإسناد',definition:'الأسر الدافعة لأول مرة ذات أول لمسة مطابقة ÷ الأسر المؤهلة للدفع الأول.',basis:'فوج أول دفعة مؤهلة'},
 hours_churn:{title:'توقف الساعات',definition:'الساعات المفقودة والمخفضة ÷ ساعات الافتتاح؛ المحذوفة منفصلة.',basis:'شهر تقويمي بتوقيت القاهرة'},
 student_churn:{title:'توقف الطلاب',definition:'طلاب الافتتاح المتوقفون دون اشتراك عند الإغلاق ÷ طلاب الافتتاح.',basis:'فوج طلاب الافتتاح في الشهر'},
 trial_outcomes:{title:'نتائج محاولات التجربة',definition:'حالات مواعيد التجارب في الفترة؛ التقرير والعرض مجموعتان قد تتداخلان.',basis:'موعد التجربة، لا تاريخ الدفع'},
 trial_no_show_rate:{title:'عدم حضور التجربة',definition:'عدم الحضور ÷ المحاولات المحسومة (حضر أو لم يحضر).',basis:'موعد التجربة والنتيجة المرصودة'},
 cash_collections:{title:'صافي التحصيل النقدي',definition:'المقبوضات ناقص المرتجعات المسجلة والتصحيحات النقدية، دون التسويات غير النقدية.',basis:'تاريخ الدفع/التسجيل، لا تسوية بنكية'},
 invoice_collection_rate:{title:'نسبة التحصيل النقدي للفواتير',definition:'النقد المخصص الصافي للفواتير المستحقة في الفترة ÷ صافي قيمتها المستحقة؛ التسوية غير النقدية منفصلة.',basis:'فوج تاريخ الاستحقاق حتى وقت الرصد'},
 overdue_receivables:{title:'الذمم المتأخرة',definition:'الرصيد غير المسوّى للفواتير بعد الاستحقاق والمهلة؛ يشمل الفواتير الأقدم من الفترة.',basis:'لقطة وقت الرصد، لا مجموع تدفقات الفترة'}
};
const sources:Record<Source,string>={meta_daily:'صرف Meta اليومي',attribution_payment:'الإسناد والدفع',reports_hours:'تقارير الساعات',trials:'التجارب',billing_source:'مصادر الفوترة'};
const units:Record<Metric['n_unit'],string>={meta_conversation:'محادثة Meta',meta_lead:'عميل محتمل Meta',family:'أسرة',opening_student:'طالب افتتاحي',trial_attempt:'محاولة تجربة',payment:'إيصال دفع',invoice:'فاتورة'};
const reasons:Record<Reason,string>={missing_source:'المصدر غير متاح',incomplete_period:'تغطية الفترة غير مكتملة',zero_denominator:'المقام صفر',incomplete_attribution:'الإسناد غير مكتمل',missing_fx:'بيانات سعر الصرف غير متاحة؛ لا تحويل',unreconciled:'المصالحة غير مكتملة',insufficient_history:'التاريخ غير كافٍ',invalid_source:'بيانات المصدر غير صالحة',unsupported_basis:'أساس الحساب غير مدعوم'};
const number=(n:number|null,integer=false)=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER&&!Object.is(n,-0)&&n>=0&&(!integer||Number.isSafeInteger(n))?String(n):'غير متاح';
const pct=(n:number|null,allowOver=false)=>n!==null&&(allowOver||n<=100)&&number(n)!=='غير متاح'?number(n)+'%':'غير متاح';
const money=(n:number|null,c:Metric['currency'],signed=false)=>typeof n==='number'&&Number.isSafeInteger(n)&&!Object.is(n,-0)&&(signed||n>=0)&&c?moneyText(n,c):'غير متاح';
type Pair=[string,string];
function values(r:Metric):{main:string;details:Pair[]}{
 const n=(v:number|null)=>number(v,true),h=(v:number|null)=>number(v),m=(v:number|null,signed=false)=>money(v,r.currency,signed);
 switch(r.metric_key){
 case 'meta_cost_per_conversation':return {main:m(r.cost_per_conversation_minor),details:[['الصرف',m(r.spend_minor)],['المحادثات',n(r.conversations)],['أيام مرصودة',n(r.observed_days)],['أساس الصرف',r.spend_basis==='reported_spend'?'الصرف المبلّغ':'الصرف المحمّل']]};
 case 'meta_cost_per_lead':return {main:m(r.cost_per_lead_minor),details:[['الصرف',m(r.spend_minor)],['العملاء المحتملون',n(r.leads)],['أيام مرصودة',n(r.observed_days)],['أساس الصرف',r.spend_basis==='reported_spend'?'الصرف المبلّغ':'الصرف المحمّل']]};
 case 'attribution_coverage':return {main:pct(r.coverage_percent),details:[['الأسر المؤهلة',n(r.eligible_paid_families)],['أول لمسة مطابقة',n(r.matched_first_touch_families)],['عضوي',n(r.organic_families)],['يدوي',n(r.manual_families)],['ملتبس',n(r.ambiguous_families)],['مجهول',n(r.unknown_families)]]};
 case 'hours_churn':return {main:pct(r.hours_churn_percent,true),details:[['ساعات الافتتاح',h(r.opening_hours)],['الساعات المتوقفة',h(r.stopped_hours)],['المفقودة',h(r.lost_hours)],['التخفيض',h(r.reduction_hours)],['المحذوفة',h(r.erased_hours)]]};
 case 'student_churn':return {main:pct(r.student_churn_percent),details:[['طلاب الافتتاح',n(r.students_active_start)],['طلاب توقفوا',n(r.students_stopped)]]};
 case 'trial_outcomes':return {main:n(r.scheduled_attempts),details:[['حضر',n(r.attended)],['لم يحضر',n(r.no_show)],['ملغاة',n(r.cancelled)],['أعيدت جدولتها',n(r.rescheduled)],['محجوزة دون حسم',n(r.booked_unresolved)],['تقرير مقدم',n(r.report_submitted)],['عرض مرسل',n(r.offer_sent)]]};
 case 'trial_no_show_rate':return {main:pct(r.no_show_percent),details:[['حضر',n(r.attended)],['لم يحضر',n(r.no_show)],['محاولات محسومة',n(r.resolved_attempts)],['نسبة الحضور',pct(r.attendance_percent)]]};
 case 'cash_collections':return {main:m(r.net_cash_minor,true),details:[['المقبوضات',m(r.gross_receipts_minor)],['المرتجعات المسجلة',m(r.recorded_refunds_minor)],['التصحيحات النقدية',m(r.cash_corrections_minor)]]};
 case 'invoice_collection_rate':return {main:pct(r.collection_percent),details:[['صافي المستحق',m(r.due_net_minor)],['النقد المخصص الصافي',m(r.allocated_cash_net_minor)],['التسوية غير النقدية',m(r.noncash_settlement_minor)]]};
 case 'overdue_receivables':return {main:m(r.overdue_amount_minor),details:[['الفواتير المتأخرة',n(r.overdue_invoice_count)],['أيام المهلة',n(r.grace_days)]]};
 }
}
const groups:readonly {title:string;keys:readonly MetricKey[]}[]=[{title:'الإعلان والاستحواذ',keys:['meta_cost_per_conversation','meta_cost_per_lead','attribution_coverage']},{title:'الاحتفاظ والساعات',keys:['hours_churn','student_churn']},{title:'التجارب والحضور',keys:['trial_outcomes','trial_no_show_rate']},{title:'التحصيل والذمم',keys:['cash_collections','invoice_collection_rate','overdue_receivables']}];
function MetricCard({row:r}:{row:Metric}){
 const d=names[r.metric_key],v=values(r),unavailable=r.availability==='unavailable',sample=number(r.n,true);
 return <article className="decision-metric" data-metric={r.metric_key} data-currency={r.currency??'none'} aria-label={d.title+' — '+(r.currency??'لا ينطبق')}>
   <header><h4>{d.title}</h4><span className="decision-unit"><bdi>{r.currency??'لا ينطبق'}</bdi></span></header>
   <div className="decision-value"><bdi dir="auto">{unavailable?'غير متاح':v.main}</bdi></div>
   {unavailable&&<p className="decision-warning">{reasons[r.reason_code]}</p>}
   <p className="decision-definition">{d.definition}</p>
   <dl className="decision-facts">{v.details.map(([label,value])=><div key={label}><dt>{label}</dt><dd><bdi dir="auto">{value}</bdi></dd></div>)}</dl>
   <footer><div>الفترة: <bdi dir="ltr">{r.period.from} — {r.period.to}</bdi> (النهاية غير شاملة)</div><div>الرصد: <bdi dir="ltr">{r.as_of}</bdi></div><div>المصدر: {sources[r.source]} · {d.basis}</div><div>العينة (n): <bdi>{sample}</bdi> · {units[r.n_unit]} {r.small_sample===true&&<span className="decision-warning">عينة صغيرة</span>}</div>{r.small_sample===null&&<div>حجم العينة غير متاح</div>}</footer>
 </article>;
}
export function DecisionDashboard({me,load=loadDashboardDemo}:{me:Me;load?:DashboardLoader}){
 if(!canDashboard(me))return <p role="alert">لوحة القرارات غير متاحة لحسابك.</p>;
 return <DashboardScreen key={JSON.stringify([me.user.id,accessKey(me)])} me={me} load={load}/>;
}
function DashboardScreen({me,load}:{me:Me;load:DashboardLoader}){
 const [draft,setDraft]=useState(DEFAULT_FILTERS),[filters,setFilters]=useState(DEFAULT_FILTERS),[scenario,setScenario]=useState<Scenario>('sample'),[error,setError]=useState(false);
 const {resource,reload}=useResource(JSON.stringify([filters,scenario]),s=>load(me,filters,scenario,s));
 function apply(e:FormEvent){e.preventDefault();if(!validFilters(draft)){setError(true);return;}setError(false);setFilters({...draft});}
 const rows=resource.status==='ready'?resource.data.filter(r=>canMetric(me,r.metric_key)):[];
 return <section className="decision-screen" dir="rtl"><PageHeader title="لوحة القرارات" action={<span className="decision-demo">معاينة تصميم · بيانات وهمية</span>}><p>المرحلة الأولى — المؤشرات الأساسية</p></PageHeader>
 <p className="decision-notice">{DESIGN_NOTICE}. لا اتصال بمصادر التقارير أو الدفتر، ولا أرقام تشغيلية فعلية.</p>
 <form className="decision-filters" onSubmit={apply} noValidate><label>من (القاهرة)<input type="date" dir="ltr" value={draft.from} onChange={e=>setDraft(v=>({...v,from:e.target.value}))}/></label><label>إلى (غير شامل)<input type="date" dir="ltr" value={draft.to} onChange={e=>setDraft(v=>({...v,to:e.target.value}))}/></label><label>شهر الساعات والطلاب<input type="month" dir="ltr" value={draft.month} onChange={e=>setDraft(v=>({...v,month:e.target.value}))}/></label><button className="primary-action" type="submit">تطبيق الفترة</button></form>
 <p className="hint">الفترة من 1 إلى 31 يومًا للتجارب والمؤشرات التدفقية؛ الساعات والطلاب شهر تقويمي مستقل. مثال وهمي: أكتوبر 2026.</p>{error&&<p role="alert" className="decision-warning">اختر فترة صحيحة من يوم إلى 31 يومًا وشهرًا صالحًا.</p>}
 <div className="decision-controls"><label>حالة المعاينة<select value={scenario} onChange={e=>setScenario(e.target.value as Scenario)}><option value="sample">بيانات نموذجية</option><option value="empty">لا سجلات</option><option value="unavailable">غير متاح</option><option value="error">خطأ تحميل</option></select></label><button type="button" className="link" onClick={reload}>إعادة تحميل البيانات</button></div>
 {resource.status==='loading'||resource.status==='idle'?<LoadingState/>:resource.status==='error'?<ErrorState message={resource.code==='forbidden'||resource.code==='not_found'?'لوحة القرارات غير متاحة حاليًا.':'تعذر تحميل معاينة لوحة القرارات.'} retry={reload}/>:!rows.length?<EmptyState message="لا توجد سجلات وهمية لهذه الفترة في المعاينة."/>:<>{groups.map(g=>{const selected=g.keys.flatMap(key=>rows.filter(r=>r.metric_key===key));return selected.length?<section className="decision-section" key={g.title}><h3>{g.title}</h3><div className="decision-grid">{selected.map(r=><MetricCard key={r.metric_key+':'+r.currency} row={r}/>)}</div></section>:null;})}</>}
 </section>;
}
