import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ScheduleEditor } from '../ScheduleEditor';
let host:HTMLDivElement,root:Root;
beforeEach(()=>{host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);});
afterEach(()=>{act(()=>root.unmount());host.remove();});
function render(props:Parameters<typeof ScheduleEditor>[0]){act(()=>root.render(<ScheduleEditor {...props}/>));}
const noop=()=>{};
it('B8-02: الباقة غير المحددة الحصص بتقول اختار باقة تانية',()=>{
  render({slots:[],count:0,tz:'Africa/Cairo',disabled:false,onChange:noop,onZone:noop,hasPackage:true});
  expect(host.textContent).toContain('الباقة دي مش محددة الحصص، فمش بنضيف مواعيد. اختار باقة تانية.');
  expect(host.querySelector('button')?.disabled).toBe(true);
});
it('B8-02: الجدول المكتمل (٢ من ٢) بيتقال محايد مش تحذير',()=>{
  // ٩ ديسمبر ٢٠٢٦ (QA): الحالة دي سليمة — التحذير مكانه لما فيه زيادة فعلية، مش عند الاكتمال.
  render({slots:[{weekday:0,start_local:'10:00'},{weekday:1,start_local:'11:00'}],count:2,tz:'Africa/Cairo',disabled:false,onChange:noop,onZone:noop,hasPackage:true});
  expect(host.textContent).toContain('الجدول كامل: حصتين في الأسبوع، ودي كل مواعيد الباقة.');
  expect(host.textContent).not.toContain('وصلت للحد الأسبوعي');
  expect(host.querySelector('.disabled-reason.warn')).toBeNull();
  const add = Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'إضافة موعد');
  expect(add?.disabled).toBe(true);
});
