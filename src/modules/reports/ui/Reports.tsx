import './reports.css';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { PageHeader, StatusBadge } from '../../../web/components';
import { canReadPeriodReports, canReadReports, reportGaps } from './client';
import { FunnelReport } from './FunnelReport';
import { HoursReport } from './HoursReport';
import { StopReasonsReport } from './StopReasonsReport';
import { GapPanel } from './ReportComponents';
import { MonthlyReport, WeeklyReport } from './PeriodReports';
import { AdsReport, canReadAdsReport } from './AdsReport';
const baseTabs=[['funnel','مراحل التحويل'],['hours','الساعات والنمو'],['stops','أسباب التوقف']] as const;
const periodTabs=[['weekly','التقرير الأسبوعي'],['monthly','تقرير المالك الشهري']] as const;
type Tab=typeof baseTabs[number][0]|typeof periodTabs[number][0]|'ads';
export function Reports({me,initialTab,initialBasis}:{me:Me;initialTab?:string;initialBasis?:string}){
  if(!canReadReports(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <Screen key={JSON.stringify([me.user.id,accessKey(me)])} me={me} initialTab={initialTab} initialBasis={initialBasis}/>;
}
function Screen({me,initialTab,initialBasis}:{me:Me;initialTab?:string;initialBasis?:string}){
  const allowed:string[]=[...baseTabs.map(t=>t[0]),...(canReadPeriodReports(me)?periodTabs.map(t=>t[0]):[]),...(canReadAdsReport(me)?['ads']:[])];
  const [tab,setTab]=useState<Tab>(()=>initialTab&&allowed.includes(initialTab)?initialTab as Tab:'funnel');
  return <section className="reports-screen" dir="rtl"><PageHeader title="التقارير" action={<span className="reports-preview"><StatusBadge>نسخة تجريبية · قيد المراجعة</StatusBadge></span>}><p className="reports-intro">متابعة أداء الأكاديمية ونمو الاشتراكات والاحتفاظ بالطلاب.</p></PageHeader>
    <nav className="reports-tabs" aria-label="أقسام التقارير">{[...(canReadPeriodReports(me)?[...baseTabs,...periodTabs]:baseTabs),...(canReadAdsReport(me)?[['ads','الإعلانات (ميتا)'] as const]:[])].map(([key,label])=><button key={key} type="button" aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>)}</nav>
    <section className="reports-panel">{tab==='ads'?<AdsReport me={me}/>:tab==='weekly'?<WeeklyReport me={me}/>:tab==='monthly'?<MonthlyReport me={me}/>:tab==='funnel'?<FunnelReport me={me} initialBasis={initialBasis}/>:tab==='hours'?<HoursReport me={me}/>:<StopReasonsReport me={me}/>}</section>
    <GapPanel items={[{label:'اكتمال البيانات',value:reportGaps.dataCompleteness,why:'مؤشر الاكتمال غير مرتبط بمصدر معتمد حاليًا.'}]}/>
  </section>;
}
