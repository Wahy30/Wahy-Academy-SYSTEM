import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TimeRange } from '../schedule/TimeRange';
import { TimeSide as TrialTimeSide } from '../../modules/trials/ui/TrialSlots';
import { TimeSide as SubscriptionTimeSide } from '../../modules/subscriptions/ui/TimeSide';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ResourceResult, WeekdaySelect, LocalStartTimeField } from '../ui/components';
import { Result } from '../../modules/billing/ui/parts';
import { numberText, percentText } from '../format';
import { numberText as legacyNumber, percentText as legacyPercent } from '../../modules/reports/ui/ReportComponents';
import { WEEKDAYS } from '../labels';
import { currentReportMonth, completedReportMonth, defaultRange } from '../../modules/reports/ui/periods';
import { defaultRange as legacyRange, MetricFrame, Metric, ReportResult } from '../../modules/reports/ui/ReportComponents';
import { previousMonth } from '../../modules/reports/ui/client';
it('shared metric format preserves legacy rounding, missing values and signed values',()=>{
  expect(legacyNumber).toBe(numberText);expect(legacyPercent).toBe(percentText);
  expect(numberText(-0.004,true)).toBe('0');expect(numberText(12.5,true)).toBe('+12.5');
  for(const v of [null,undefined,NaN,Infinity,-Infinity]){expect(numberText(v)).toBe('مش متاح');expect(percentText(v)).toBe('مش متاح');}
  expect(percentText(0)).toBe('0%');
});
it('resource states are identical across billing and shared UI and never render stale children',async()=>{
  expect(Result).toBe(ResourceResult);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),reload=vi.fn(),renderData=vi.fn((value:string)=><p>{value}</p>);
  try{
    await act(async()=>root.render(<ResourceResult resource={{status:'loading'}} reload={reload}>{renderData}</ResourceResult>));
    expect(host.querySelector('.skeleton')).not.toBeNull();expect(renderData).not.toHaveBeenCalled();
    await act(async()=>root.render(<ResourceResult<string> resource={{status:'error',message:'تعذر التحميل',code:'internal',read:true,network:false}} reload={reload}>{renderData}</ResourceResult>));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('تعذر التحميل');expect(renderData).not.toHaveBeenCalled();
    await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='تحديث البيانات')!.click());expect(reload).toHaveBeenCalledTimes(1);
    await act(async()=>root.render(<ResourceResult resource={{status:'ready',data:'بيانات جديدة'}} reload={reload}>{renderData}</ResourceResult>));
    expect(host.textContent).toBe('بيانات جديدة');expect(host.querySelector('[role="alert"]')).toBeNull();
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
it('weekly controls preserve domain sentinel values, required flag and wall-clock strings',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const host=document.createElement('div');document.body.append(host);const root=createRoot(host),day=vi.fn(),time=vi.fn();
  try{await act(async()=>root.render(<><WeekdaySelect label="اليوم" required value="" onChange={day}/><WeekdaySelect label="يوم الاشتراك" value={-1} emptyValue={-1} placeholder="اختار اليوم" onChange={day}/><LocalStartTimeField label="البداية" required dir="ltr" value="09:00" onChange={time}/></>));
    const [teacher,subscription]=host.querySelectorAll('select');expect(teacher!.value).toBe('');expect(teacher!.required).toBe(true);expect(subscription!.value).toBe('-1');expect(subscription!.required).toBe(false);
    for(const select of [teacher!,subscription!])expect([...select.options].slice(1).map(o=>[o.value,o.textContent])).toEqual(WEEKDAYS.map((d,i)=>[String(i),d]));
    await act(async()=>{teacher!.value='6';teacher!.dispatchEvent(new Event('change',{bubbles:true}));});expect(day).toHaveBeenCalledWith('6');
    const input=host.querySelector('input')!;expect(input.step).toBe('60');expect(input.required).toBe(true);expect(input.dir).toBe('ltr');expect(input.value).toBe('09:00');
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'23:30');input.dispatchEvent(new Event('input',{bubbles:true}));});expect(time).toHaveBeenCalledWith('23:30');
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});

it('report defaults use the same Cairo dates at month/year boundaries and preserve the exclusive range',()=>{
  const midnight=new Date('2026-12-31T22:00:00Z'),before=new Date('2026-12-31T21:59:59Z');
  expect(currentReportMonth(midnight)).toBe('2027-01');expect(completedReportMonth(midnight)).toBe('2026-12');expect(currentReportMonth(before)).toBe('2026-12');expect(completedReportMonth(before)).toBe('2026-11');
  expect(previousMonth('2027-01')).toBe('2026-12');expect(legacyRange).toBe(defaultRange);expect(defaultRange(midnight)).toEqual({from:'2026-12-03',to:'2027-01-02'});expect(defaultRange(new Date('2026-07-31T21:00:00Z'))).toEqual({from:'2026-07-03',to:'2026-08-02'});
});
it('report wrappers preserve error retry and loading skeleton while sharing resource branching and metric frames',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const host=document.createElement('div');document.body.append(host);const root=createRoot(host),reload=vi.fn(),renderData=vi.fn((n:number)=><Metric label="مؤشر" value={n} unit="%" sample={null}/>);
  try{
    await act(async()=>root.render(<ReportResult<number> resource={{status:'loading'}} reload={reload}>{renderData}</ReportResult>));expect(host.querySelector('.reports-state .loading-state .skeleton')).not.toBeNull();expect(host.querySelectorAll('.reports-skeleton span')).toHaveLength(3);expect(renderData).not.toHaveBeenCalled();
    await act(async()=>root.render(<ReportResult<number> resource={{status:'error',message:'تعذر التحميل',code:'internal',read:true,network:false}} reload={reload}>{renderData}</ReportResult>));expect(host.querySelector('.reports-state-error h3')?.textContent).toContain('معرفتش أحمّل التقرير');expect(renderData).not.toHaveBeenCalled();await act(async()=>host.querySelector<HTMLButtonElement>('.reports-state-error button')!.click());expect(reload).toHaveBeenCalledTimes(1);
    await act(async()=>root.render(<ReportResult resource={{status:'ready',data:12.5}} reload={reload}>{renderData}</ReportResult>));expect(host.querySelector('.reports-metric-value')?.textContent).toBe('12.5%');expect(host.querySelector('.reports-sample')?.textContent).toContain('مش متاح');expect(host.querySelector('.reports-state')).toBeNull();
    await act(async()=>root.render(<MetricFrame label="مؤشر" sample={{count:1,small_sample:true}}>عينة صغيرة جداً</MetricFrame>));expect(host.querySelector('.reports-metric.reports-tone-neutral h4')?.textContent).toBe('مؤشر');expect(host.querySelector('.reports-metric-value')?.textContent).toBe('عينة صغيرة جداً');expect(host.querySelector('.reports-sample')?.textContent).toContain('عينة صغيرة');
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});

it('shared wall-clock range preserves midnight, timezone captions and domain empty labels',()=>{
  const side={date:'2026-12-06',weekday:0,start:'23:30',end:'24:00',end_date:'2026-12-07',tz:'Africa/Cairo'};
  const trial=renderToStaticMarkup(<TrialTimeSide side={side}/>),subscription=renderToStaticMarkup(<SubscriptionTimeSide side={side}/>);
  expect(trial).toBe(renderToStaticMarkup(<TimeRange side={side} showZone missing="مش محدد"/>));expect(subscription).toBe(renderToStaticMarkup(<TimeRange side={side} isolated showZone/>));
  expect(trial).toContain('11:30 م – 24:00');expect(trial).toContain('data-tz="Africa/Cairo"');expect(trial).toContain('بتوقيت القاهرة');expect(trial).toContain(' · ');
  expect(renderToStaticMarkup(<TimeRange side={{...side,end_date:side.date}}/>)).not.toContain(' · ');expect(renderToStaticMarkup(<TimeRange side={side}/>)).not.toContain('data-tz');
  expect(renderToStaticMarkup(<TrialTimeSide side={null}/>)).toBe('مش محدد');expect(renderToStaticMarkup(<SubscriptionTimeSide side={null}/>)).toBe('غير محدد');
});
