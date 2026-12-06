import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ResourceResult, WeekdaySelect, LocalStartTimeField } from '../components';
import { Result } from '../../modules/billing/ui/parts';
import { numberText, percentText } from '../format';
import { numberText as legacyNumber, percentText as legacyPercent } from '../../modules/reports/ui/ReportComponents';
import { WEEKDAYS } from '../labels';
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
    await act(async()=>root.render(<ResourceResult<string> resource={{status:'error',message:'تعذر التحميل',code:'internal'}} reload={reload}>{renderData}</ResourceResult>));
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
