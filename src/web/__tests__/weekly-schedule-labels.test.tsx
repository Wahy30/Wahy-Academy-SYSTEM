import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { WEEKDAYS } from '../labels';
import { WEEKDAYS as teacherWeekdays } from '../../modules/teachers/ui/validation';
import { ScheduleEditor } from '../../modules/subscriptions/ui/ScheduleEditor';

it('weekly schedule uses one Sunday-first set of labels without changing numeric weekday keys',async()=>{
  expect(teacherWeekdays).toBe(WEEKDAYS);expect(WEEKDAYS).toEqual(['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت']);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const host=document.createElement('div');document.body.append(host);const root=createRoot(host),change=vi.fn();
  try{await act(async()=>root.render(<ScheduleEditor slots={[{weekday:0,start_local:'09:00'}]} count={1} tz="Africa/Cairo" disabled={false} onChange={change} onZone={()=>{}}/>));
    const select=host.querySelector('select')!;expect([...select.options].slice(1).map(o=>[o.value,o.textContent])).toEqual(WEEKDAYS.map((d,i)=>[String(i),d]));
    await act(async()=>{select.value='6';select.dispatchEvent(new Event('change',{bubbles:true}));});expect(change).toHaveBeenCalledWith([{weekday:6,start_local:'09:00'}]);
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
