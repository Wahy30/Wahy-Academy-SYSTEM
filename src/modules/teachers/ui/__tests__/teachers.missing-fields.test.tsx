import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me } from '../../../../web/api';
import { TeacherForm } from '../TeacherForm';
import type { TeacherLabels } from '../client';
const me:Me={user:{id:'fictional-owner',name:'موظف تجريبي',username:'fictional',role:'owner',totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS.owner)};
const labels={teacher_genders:[{key:'male',label:'ذكر'},{key:'female',label:'أنثى'}],teacher_subjects:[{key:'tajweed',label:'تجويد'}],teacher_languages:[{key:'ar',label:'عربي'}]} as unknown as TeacherLabels;
// ٩ ديسمبر ٢٠٢٦: الشاشة بقت على عقد الحقول الإجبارية (`useValidatedForm`) — الرسالة من كتالوج
// `web/form/messages.ts`، والملخص فوق الخانات، والفوكس من العقد مش من `getElementById` في الشاشة.
describe('teacher form missing fields (B8-16)',()=>{
  let host:HTMLDivElement,root:Root,saved:unknown[];
  beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);saved=[];
    (Element.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = vi.fn();
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({users:[]}),{status:200,headers:{'content-type':'application/json'}})));
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const button=(name:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===name)!;
  async function click(name:string){await act(async()=>button(name).click());}
  async function set(id:string,value:string){const el=host.querySelector<HTMLInputElement|HTMLSelectElement>('#'+id)!;await act(async()=>{const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});}
  const summary=()=>host.querySelector<HTMLElement>('[data-wahy-form-error-summary]');
  const summaryLines=()=>[...(summary()?.querySelectorAll('a')??[])].map(a=>a.textContent);
  // `TextField` بيرسم `.wahy-form-field-error`، و`LabelSelect` بيرسم `.field-error` — الاتنين رسالة الخانة.
  const inlineErrors=()=>[...host.querySelectorAll('.wahy-form-field-error, .field-error')].map(n=>n.textContent);
  it('names only what is still missing, marks each field, and focuses the first one',async()=>{
    await act(async()=>root.render(<TeacherForm me={me} labels={labels} busy={false} onSave={d=>{saved.push(d);}} onCancel={()=>{}}/>));
    expect(button('حفظ').disabled).toBe(false);
    // قبل أي محاولة حفظ مفيش أخطاء معروضة (القواعد المعلّمة live بس هي اللي بتظهر وهي بتتكتب).
    expect(summary()).toBeNull();
    await click('حفظ');
    expect(summary()!.textContent).toContain('فيه خانات لازم تتملى قبل الحفظ');
    expect(summaryLines()).toEqual(['اسم المدرس: اكتب اسم المدرس.','النوع: اختار النوع.','الحد الأسبوعي بالدقائق: اكتب الحد الأسبوعي بالدقائق.']);
    expect(inlineErrors()).toEqual(['اكتب اسم المدرس.','اختار النوع.','اكتب الحد الأسبوعي بالدقائق.']);
    expect(document.activeElement).toBe(host.querySelector('#teacher-name'));
    await set('teacher-name','مدرس تجريبي');await click('حفظ');
    expect(summaryLines()).toEqual(['النوع: اختار النوع.','الحد الأسبوعي بالدقائق: اكتب الحد الأسبوعي بالدقائق.']);
    expect(document.activeElement).toBe(host.querySelector('#teacher-gender'));
    await set('teacher-gender','female');await click('حفظ');
    expect(summaryLines()).toEqual(['الحد الأسبوعي بالدقائق: اكتب الحد الأسبوعي بالدقائق.']);
    expect(document.activeElement).toBe(host.querySelector('#teacher-max_weekly_minutes'));
    await set('teacher-max_weekly_minutes','600');await click('حفظ');
    expect(saved).toHaveLength(1);expect(host.querySelector('.field-error')).toBeNull();expect(summary()).toBeNull();
  });
  it('عدد الدقايق برّه النطاق بياخد رسالة النطاق من الكتالوج',async()=>{
    await act(async()=>root.render(<TeacherForm me={me} labels={labels} busy={false} onSave={d=>{saved.push(d);}} onCancel={()=>{}}/>));
    await set('teacher-name','مدرس تجريبي');await set('teacher-gender','female');await set('teacher-max_weekly_minutes','0');
    await click('حفظ');
    expect(summaryLines()).toEqual(['الحد الأسبوعي بالدقائق: اكتب الحد الأسبوعي بالدقائق من ١ إلى ١٠٠٨٠.']);
    expect(saved).toHaveLength(0);
  });
});
