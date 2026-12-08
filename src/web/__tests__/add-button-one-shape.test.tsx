import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AddButton } from '../ui/actions';
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
const src=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
// قرار 8 ديسمبر 2026: زرار إضافة واحد (فعل «إضافة» + المسمّى) في خانة التولبار، من غير `<button primary-action>` خام هناك.
it('AddButton writes «إضافة <noun>», is the primary tone, and a reason locks it',async()=>{
  const click=vi.fn();
  await act(async()=>root.render(<AddButton noun="أسرة" onClick={click}/>));
  const b=host.querySelector('button')!;
  expect(b.textContent).toBe('إضافة أسرة');expect(b.getAttribute('data-tone')).toBe('primary');
  await act(async()=>b.click());expect(click).toHaveBeenCalledTimes(1);
  await act(async()=>root.render(<AddButton noun="أسرة" onClick={click} reason="الكتابة للمالك بس"/>));
  expect(host.querySelector('button')!.disabled).toBe(true);expect(host.textContent).toContain('الكتابة للمالك بس');
});
it('toolbar add buttons on migrated screens go through AddButton, not a raw primary-action button',()=>{
  for(const [f,noun] of [['modules/families/ui/Families.tsx','أسرة'],['modules/tasks/ui/Tasks.tsx','مهمة'],['modules/billing/ui/InvoiceList.tsx','فاتورة'],['modules/billing/ui/ExpenseList.tsx','مصروف'],['modules/teachers/ui/Teachers.tsx','مدرس'],['modules/subscriptions/ui/SubscriptionList.tsx','اشتراك'],['modules/billing/ui/Staff.tsx','عامل']] as const){
    const s=src(f);expect(s,f).toContain('<AddButton noun="'+noun+'"');
  }
  expect(src('modules/families/ui/Families.tsx')).not.toMatch(/primary-action[^\n]*إضافة أسرة/);
  expect(src('modules/tasks/ui/Tasks.tsx')).not.toContain('مهمة جديدة');
  for(const f of ['modules/teachers/ui/Teachers.tsx','modules/subscriptions/ui/Subscriptions.tsx']) expect(src(f),f).not.toMatch(/PageHeader action=\{[^\n]{0,400}primary-action/);
  expect(src('modules/billing/ui/InvoiceList.tsx')).not.toContain('إنشاء فاتورة');
});
