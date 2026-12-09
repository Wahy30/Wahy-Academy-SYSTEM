import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me } from '../../../../web/api';
import { cairoDateTimeInput } from '../../../../web/format';
import { FamilyForm } from '../FamilyForm';
import { pickDay } from '../../../../web/__tests__/date-picker-helpers';
import type { FamilyLabels } from '../client';
const me:Me={user:{id:'fictional-sales',name:'موظف تجريبي',username:'fictional',role:'sales',totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS.sales)};
const labels={sources:[{key:'referral',label:'ترشيح'}]} as unknown as FamilyLabels;
// ٩ ديسمبر ٢٠٢٦: الشاشة بقت على عقد الحقول الإجبارية — الملخص فوق الخانات، الرسالة من كتالوج
// `web/form/messages.ts`، والفوكس من العقد. وأسطورة «الخانات اللي عليها * لازم تتملى» اتشالت:
// النجمة على الخانة نفسها والملخص بيقول المطلوب.
describe('family form missing fields (B8-15)',()=>{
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
  it('keeps save enabled, lists only what is still missing, and focuses the first one',async()=>{
    await act(async()=>root.render(<FamilyForm me={me} labels={labels} busy={false} onSave={b=>saved.push(b)} onCancel={()=>{}}/>));
    expect(button('حفظ').disabled).toBe(false);
    // الأسطورة القديمة اتشالت — النجمة والملخص بيقولوا نفس الحاجة.
    expect(host.textContent).not.toContain('الخانات اللي عليها * لازم تتملى.');
    expect(summary()).toBeNull();
    await click('حفظ');
    expect(summary()!.textContent).toContain('فيه خانات لازم تتملى قبل الحفظ');
    expect(summaryLines()).toEqual([
      'اسم ولي الأمر: اكتب اسم ولي الأمر.',
      'الخطوة التالية: اكتب الخطوة التالية.',
      'المصدر: اختار المصدر.',
      'موعد المتابعة: اختار موعد المتابعة من التقويم.',
      'رقم التواصل 1: اكتب رقم التواصل 1.',
    ]);
    expect(document.activeElement).toBe(host.querySelector('#family-parent_name'));
    await set('family-parent_name','ولي أمر تجريبي');await click('حفظ');
    expect(summaryLines()).toEqual([
      'الخطوة التالية: اكتب الخطوة التالية.',
      'المصدر: اختار المصدر.',
      'موعد المتابعة: اختار موعد المتابعة من التقويم.',
      'رقم التواصل 1: اكتب رقم التواصل 1.',
    ]);
    expect(document.activeElement).toBe(host.querySelector('#family-next_step'));
    expect(saved).toHaveLength(0);
  });
  it('الملخص بيودّي على الرقم الغلط بالذات مش على أول رقم',async()=>{
    await act(async()=>root.render(<FamilyForm me={me} labels={labels} busy={false} onSave={b=>saved.push(b)} onCancel={()=>{}}/>));
    await click('إضافة رقم آخر');
    await set('family-parent_name','ولي أمر تجريبي');await set('family-next_step','متابعة');
    await set('family-source_key','referral');
    // التاريخ من التقويم نفسه زي الموظف — مفيش كتابة يدوية في الحقل.
    const future=cairoDateTimeInput(new Date(Date.now()+86400000).toISOString()).slice(0,10);
    await pickDay(host, host.querySelector<HTMLElement>('#family-next_step_at')!, future);
    await set('family-phone-0','01000000000');await set('family-phone-1','01000000000');
    await click('حفظ');
    // الصف التاني هو المكرر، فالرسالة واللينك على الصف التاني بس.
    expect(summaryLines()).toEqual(['رقم التواصل 2: الرقم ده مكرر في الصف ٢. غيّره أو امسح الصف.']);
    const link=[...(summary()?.querySelectorAll('a')??[])][0]!;
    expect(link.getAttribute('href')).toBe('#family-phone-1');
    await act(async()=>link.click());
    expect(document.activeElement).toBe(host.querySelector('#family-phone-1'));
    expect(saved).toHaveLength(0);
  });
});
