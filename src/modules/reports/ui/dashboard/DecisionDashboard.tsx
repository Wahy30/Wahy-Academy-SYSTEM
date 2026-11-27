/// <reference types="vite/client" />
import { useId,useState,type FormEvent } from 'react';
import type { Me } from '../../../../web/api';
import { accessKey } from '../../../../web/access';
import { PageHeader } from '../../../../web/components';
import { useResource,type Resource } from '../../../../web/useResource';
import { isIsoDate } from '../../../../shared/time';
import { moneyText } from '../../../billing/ui/money';
import { canDashboard,canMetric,DEFAULT_FILTERS,loadDashboardDemo,validFilters,type DashboardLoader } from './demo';
import type { Filters,Metric,MetricKey,Reason,Scenario,Source } from './types';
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
type Group={title:string;keys:readonly MetricKey[]};
const groups:readonly Group[]=[{title:'الإعلان والاستحواذ',keys:['meta_cost_per_conversation','meta_cost_per_lead','attribution_coverage']},{title:'الاحتفاظ والساعات',keys:['hours_churn','student_churn']},{title:'التجارب والحضور',keys:['trial_outcomes','trial_no_show_rate']},{title:'التحصيل والذمم',keys:['cash_collections','invoice_collection_rate','overdue_receivables']}];
function MetricCard({row:r}:{row:Metric}){
 const d=names[r.metric_key],v=values(r),unavailable=r.availability==='unavailable',sample=number(r.n,true);
 return <article className="decision-metric" data-metric={r.metric_key} data-currency={r.currency??'none'} data-availability={unavailable?'unavailable':'available'} aria-label={d.title+' — '+(r.currency??'لا ينطبق')}>
   <header><h4>{d.title}</h4><span className="decision-unit"><bdi>{r.currency??'لا ينطبق'}</bdi></span></header>
   <div className="decision-value"><bdi dir="auto">{unavailable?'غير متاح':v.main}</bdi></div>
   {unavailable&&<p className="decision-warning">{reasons[r.reason_code]}</p>}
   <p className="decision-definition">{d.definition}</p>
   <footer><div>الفترة: <bdi dir="ltr">{r.period.from} — {r.period.to}</bdi> (النهاية غير شاملة)</div><div>العينة (n): <bdi>{sample}</bdi> · {units[r.n_unit]} {r.small_sample===true&&<span className="decision-warning">عينة صغيرة</span>}</div>{r.small_sample===null&&<div>حجم العينة غير متاح</div>}</footer>
   <details className="decision-breakdown"><summary>تفاصيل المؤشر</summary><dl className="decision-facts">{v.details.map(([label,value])=><div key={label}><dt>{label}</dt><dd><bdi dir="auto">{value}</bdi></dd></div>)}</dl><div className="decision-source">الرصد: <bdi dir="ltr">{r.as_of}</bdi><p>المصدر: {sources[r.source]} · {d.basis}</p></div></details>
 </article>;
}
// Display-only UI input. Not a DTO field, configuration write, rate provider or arithmetic operand.
export type OwnerRate={egpPerUsd:string;enteredOn:string};
function ExchangeRateFooter({rate}:{rate:OwnerRate|null}){
 const valid=rate!==null&&typeof rate.egpPerUsd==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,6})?$/.test(rate.egpPerUsd)&&/[1-9]/.test(rate.egpPerUsd)&&isIsoDate(rate.enteredOn);
 return <footer className="decision-footer"><aside className="decision-rate" aria-label="سعر الصرف الإرشادي"><strong>{valid?<>سعر إرشادي: <bdi dir="ltr">{rate.egpPerUsd}</bdi> جنيه للدولار، المصدر: إدخال المالك، تاريخ الإدخال: <bdi dir="ltr">{rate.enteredOn}</bdi>، غير محاسبي</>:'سعر الصرف غير متاح'}</strong><p>للعرض المعلوماتي فقط، لا يدخل في أي حساب أو تحويل عملات.</p></aside></footer>;
}
type SectionScenario=Scenario|'loading';
type Overrides=Partial<Record<MetricKey,SectionScenario>>;
type SectionStatus='loading'|'error'|'empty'|'unavailable';
function SectionState({status,message,retry}:{status:SectionStatus;message?:string;retry?:()=>void}){
 const title={loading:'جاري التحميل…',error:'تعذر تحميل القسم',empty:'لا توجد بيانات للفترة',unavailable:'غير متاح'}[status];
 return <div className="decision-section-state" data-tone={status} role={status==='error'?'alert':'status'}><span className="decision-state-mark" aria-hidden="true">{status==='loading'?'…':status==='error'?'!':status==='empty'?'—':'i'}</span><div><strong>{title}</strong><p>{message??(status==='loading'?'جارٍ تجهيز المؤشرات.':status==='empty'?'لا توجد سجلات وهمية لهذه الفترة في المعاينة.':'المؤشرات غير متاحة في هذا القسم.')}</p></div>{retry&&<button type="button" className="decision-retry" onClick={retry}>إعادة تحميل القسم</button>}{status==='loading'&&<div className="decision-skeleton" aria-hidden="true"><span/><span/></div>}</div>;
}
function ScenarioOptions({section=false}:{section?:boolean}){return <>{section&&<option value="shared">الحالة العامة</option>}<option value="sample">بيانات نموذجية</option>{section&&<option value="loading">جارٍ التحميل</option>}<option value="empty">لا سجلات</option><option value="unavailable">غير متاح</option><option value="error">خطأ تحميل</option></>;}
function DecisionSection({group,me,filters,scenario,load,shared,override,setOverride}:{group:Group;me:Me;filters:Filters;scenario:Scenario;load:DashboardLoader;shared:Resource<readonly Metric[]>;override:SectionScenario|null;setOverride:(v:SectionScenario)=>void}){
 const titleId=useId();
 const local=useResource(override===null||override==='loading'?null:JSON.stringify([filters,override]),s=>load(me,filters,override as Scenario,s));
 const resource:Resource<readonly Metric[]>=override==='loading'?{status:'loading'}:override===null?shared:local.resource;
 const rows=resource.status==='ready'?group.keys.flatMap(key=>canMetric(me,key)?resource.data.filter(r=>r.metric_key===key):[]):[];
 const denied=resource.status==='error'&&['forbidden','not_found','unauthorized','csrf'].includes(resource.code);
 const status=resource.status==='idle'||resource.status==='loading'?'loading':resource.status==='error'?denied?'unavailable':'error':!rows.length?'empty':rows.every(r=>r.availability==='unavailable')?'unavailable':'ready';
 const retry=()=>{if(override===null)setOverride(scenario);else if(override==='loading')setOverride('sample');else local.reload();};
 return <section className="decision-section" aria-labelledby={titleId} aria-busy={status==='loading'} data-section={group.keys[0]} data-state={status}><header className="decision-section-heading"><h3 id={titleId}>{group.title}</h3></header>
 {status==='loading'?<SectionState status="loading"/>:status==='error'||denied?<SectionState status={denied?'unavailable':'error'} message={denied?'بيانات القسم غير متاحة حاليًا.':'تعذر تحميل معاينة لوحة القرارات — '+group.title+'.'} retry={retry}/>:status==='empty'?<SectionState status="empty"/>:<>{status==='unavailable'&&<SectionState status="unavailable" retry={retry}/>}<div className="decision-grid">{rows.map(r=><MetricCard key={r.metric_key+':'+r.currency} row={r}/>)}</div></>}
 </section>;
}
function RestrictedSection({wholePage=false}:{wholePage?:boolean}){return <div className="decision-restricted" dir="rtl" role={wholePage?'alert':'status'}><strong>غير متاح لصلاحيتك</strong><p>{wholePage?'لوحة القرارات غير متاحة لحسابك.':'هذا القسم غير متاح لحسابك.'}</p></div>;}
export function DecisionDashboard({me,load=loadDashboardDemo,exchangeRate=null}:{me:Me;load?:DashboardLoader;exchangeRate?:OwnerRate|null}){
 if(!canDashboard(me))return <RestrictedSection wholePage/>;
 return <DashboardScreen key={JSON.stringify([me.user.id,accessKey(me)])} me={me} load={load} exchangeRate={canMetric(me,'cash_collections')?exchangeRate:null}/>;
}
function DashboardScreen({me,load,exchangeRate}:{me:Me;load:DashboardLoader;exchangeRate:OwnerRate|null}){
 const [draft,setDraft]=useState(DEFAULT_FILTERS),[filters,setFilters]=useState(DEFAULT_FILTERS),[scenario,setScenario]=useState<Scenario>('sample'),[error,setError]=useState(false),[revision,setRevision]=useState(0),[overrides,setOverrides]=useState<Overrides>({});
 const {resource,reload}=useResource(JSON.stringify([filters,scenario]),s=>load(me,filters,scenario,s));
 function apply(e:FormEvent){e.preventDefault();if(!validFilters(draft)){setError(true);return;}setError(false);if(JSON.stringify(draft)!==JSON.stringify(filters))setOverrides({});setFilters({...draft});}
 return <section className="decision-screen" dir="rtl"><PageHeader title="لوحة القرارات" action={<span className="decision-demo">معاينة تصميم · بيانات وهمية</span>}><p>المرحلة الأولى — المؤشرات الأساسية</p></PageHeader>
 <details className="decision-notice"><summary><span>تصميم غير معتمد</span><span className="decision-summary-label">التفاصيل</span></summary><p>{DESIGN_NOTICE}. لا اتصال بمصادر التقارير أو الدفتر، ولا أرقام تشغيلية فعلية.</p></details>
 <form className="decision-filters" onSubmit={apply} noValidate><label>من (القاهرة)<input type="date" dir="ltr" value={draft.from} onChange={e=>setDraft(v=>({...v,from:e.target.value}))}/></label><label>إلى (غير شامل)<input type="date" dir="ltr" value={draft.to} onChange={e=>setDraft(v=>({...v,to:e.target.value}))}/></label><label>شهر الساعات والطلاب<input type="month" dir="ltr" value={draft.month} onChange={e=>setDraft(v=>({...v,month:e.target.value}))}/></label><button className="primary-action" type="submit">تطبيق الفترة</button></form>
 <p className="hint">الفترة من 1 إلى 31 يومًا للتجارب والمؤشرات التدفقية؛ الساعات والطلاب شهر تقويمي مستقل. مثال وهمي: أكتوبر 2026.</p>{error&&<p role="alert" className="decision-warning">اختر فترة صحيحة من يوم إلى 31 يومًا وشهرًا صالحًا.</p>}
 {import.meta.env.DEV&&<details className="decision-dev-drawer"><summary>أدوات المعاينة للمطور</summary><div className="decision-dev-controls"><label>حالة المعاينة<select value={scenario} onChange={e=>{setOverrides({});setScenario(e.target.value as Scenario);}}><ScenarioOptions/></select></label>{groups.filter(g=>g.keys.some(key=>canMetric(me,key))).map(g=><label key={g.title}>حالة القسم — {g.title}<select data-preview-section={g.keys[0]} aria-label={'حالة المعاينة — '+g.title} value={overrides[g.keys[0]!]??'shared'} onChange={e=>{const value=e.target.value;setOverrides(old=>({...old,[g.keys[0]!]:value==='shared'?undefined:value as SectionScenario}));}}><ScenarioOptions section/></select></label>)}<button type="button" className="decision-retry" onClick={()=>{setOverrides({});setRevision(v=>v+1);reload();}}>إعادة تحميل البيانات</button></div></details>}
 {groups.map(g=>g.keys.some(key=>canMetric(me,key))?<DecisionSection key={JSON.stringify([g.title,filters,scenario,revision])} group={g} me={me} filters={filters} scenario={scenario} load={load} shared={resource} override={overrides[g.keys[0]!]??null} setOverride={v=>setOverrides(old=>({...old,[g.keys[0]!]:v}))}/>:<RestrictedSection key={g.title}/>)} 
 {canMetric(me,'cash_collections')&&<ExchangeRateFooter rate={exchangeRate}/>}
 </section>;
}
