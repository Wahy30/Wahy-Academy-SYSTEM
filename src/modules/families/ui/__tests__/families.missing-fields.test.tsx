import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me } from '../../../../web/api';
import { FamilyForm } from '../FamilyForm';
import type { FamilyLabels } from '../client';
const me:Me={user:{id:'fictional-sales',name:'موظف تجريبي',username:'fictional',role:'sales',totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS.sales)};
const labels={sources:[{key:'referral',label:'ترشيح'}]} as unknown as FamilyLabels;
describe('family form missing fields (B8-15)',()=>{
  let host:HTMLDivElement,root:Root,saved:unknown[];
  beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);saved=[];
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({users:[]}),{status:200,headers:{'content-type':'application/json'}})));
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const button=(name:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===name)!;
  async function click(name:string){await act(async()=>button(name).click());}
  async function set(id:string,value:string){const el=host.querySelector<HTMLInputElement|HTMLSelectElement>('#'+id)!;await act(async()=>{const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});}
  it('keeps save enabled, lists only what is still missing, and focuses the first one',async()=>{
    await act(async()=>root.render(<FamilyForm me={me} labels={labels} busy={false} onSave={b=>saved.push(b)} onCancel={()=>{}}/>));
    expect(button('حفظ الأسرة').disabled).toBe(false);
    expect(host.textContent).toContain('الخانات اللي عليها * لازم تتملى.');
    await click('حفظ الأسرة');
    expect(host.textContent).toContain('في خانات لازم تتملى قبل الحفظ: اسم ولي الأمر، الخطوة الجاية، مصدر الأسرة، موعد الخطوة الجاية، رقم الهاتف.');
    expect(host.textContent).toContain('اكتب اسم ولي الأمر، 120 حرف كحد أقصى.');
    expect(document.activeElement).toBe(host.querySelector('#family-parent_name'));
    await set('family-parent_name','ولي أمر تجريبي');await click('حفظ الأسرة');
    expect(host.textContent).toContain('في خانات لازم تتملى قبل الحفظ: الخطوة الجاية، مصدر الأسرة، موعد الخطوة الجاية، رقم الهاتف.');
    expect(host.textContent).not.toContain('اكتب اسم ولي الأمر، 120 حرف كحد أقصى.');
    expect(document.activeElement).toBe(host.querySelector('#family-next_step'));
    expect(saved).toHaveLength(0);
  });
});
