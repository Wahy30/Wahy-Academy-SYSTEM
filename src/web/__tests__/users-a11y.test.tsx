import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../ui/components';
import { Users } from '../../modules/core/ui/Users';
import { response, stamp } from '../../modules/subscriptions/ui/__tests__/fixtures';
import { expectArabicControlNames } from './arabic-control-names';
const name=(el:Element)=>{const aria=el.getAttribute('aria-label');if(aria)return aria;const lab=((el as HTMLInputElement).labels?.[0]?.textContent??'').replace(/\s*\*/,'').trim();return lab||null;};

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('users: creation fields and each row role selector have explicit Arabic names',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const user={id:'fictional-user',name:'موظف تجريبي',username:'fake_user',role:'sales',active:true,totp_enabled:true,mfa_required:false,last_login_at:null,updated_at:stamp};
  vi.stubGlobal('fetch',vi.fn(async()=>response({users:[user,{...user,id:'fictional-owner',name:'مالك تجريبي',username:'fake_owner',role:'owner'},{...user,id:'fictional-disabled',name:'موقوف تجريبي',username:'fake_disabled',active:false}]})));
  try{
    await act(async()=>root.render(<Users meId="fictional-owner"/>));
    const table=host.querySelector('table[aria-label="المستخدمين"]')!;expect(table).not.toBeNull();expect(table.querySelector('th.cell-actions')?.textContent).toBe('إجراءات');expect(table.querySelectorAll('tbody td.cell-wrap[dir="ltr"]')).toHaveLength(3);expect(table.querySelectorAll('tbody tr.muted')).toHaveLength(1);expect(table.querySelectorAll('tbody td.cell-actions details')).toHaveLength(3);
    expect(host.querySelectorAll('tbody select')).toHaveLength(0); // الدور نص، والقايمة بتظهر بس بعد «تغيير»
    expect(host.querySelectorAll('form input,form select')).toHaveLength(5);
    expectArabicControlNames(host,5);
    expect(Array.from(host.querySelectorAll('form input,form select'),el=>name(el))).toEqual(['الاسم','اسم المستخدم','الإيميل','دور المستخدم الجديد','كلمة سر مؤقتة']);
    // 65 بيرندر نفس الخلية تاني جوه <details> «تفاصيل» (النسخة دي مخفية بالـCSS على الديسكتوب). jsdom مابيطبقش CSS،
    // فبيفضل فيه محرّرين مفتوحين و«autoFocus»/«onBlur» بيتخانقوا. بنشيل نسخة التفاصيل هنا عشان نقيس سلوك الديسكتوب.
    for(const td of Array.from(host.querySelectorAll('td.lv-more'))) td.replaceChildren();
    const change=Array.from(host.querySelectorAll<HTMLButtonElement>('tbody button')).find(b=>b.textContent==='تغيير')!;
    await act(async()=>change.click());
    expect(Array.from(host.querySelectorAll('dialog select'),el=>name(el))).toEqual(['دور المستخدم: موظف تجريبي']); // مفيش «تغيير» لصف المالك نفسه
    // Native required validation exists; jsdom does not implement the browser's invalid-field focusing algorithm.
    const form=host.querySelector('form')!;expect(form.checkValidity()).toBe(false);
    expect(Array.from(form.querySelectorAll(':invalid')).filter(el=>el instanceof HTMLInputElement).map(el=>name(el))).toEqual(['الاسم','اسم المستخدم','الإيميل','كلمة سر مؤقتة']);
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});

// Existing dialog focus restoration, not a claim of first-invalid-field focus.
it('shared confirmation restores focus to the previous control on dismissal',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const proto=HTMLDialogElement.prototype,showDescriptor=Object.getOwnPropertyDescriptor(proto,'showModal'),closeDescriptor=Object.getOwnPropertyDescriptor(proto,'close');
  if(!proto.showModal)Object.defineProperty(proto,'showModal',{configurable:true,writable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
  if(!proto.close)Object.defineProperty(proto,'close',{configurable:true,writable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  const show=vi.spyOn(HTMLDialogElement.prototype,'showModal').mockImplementation(function(this:HTMLDialogElement){this.setAttribute('open','');});
  const close=vi.spyOn(HTMLDialogElement.prototype,'close').mockImplementation(function(this:HTMLDialogElement){this.removeAttribute('open');});
  const render=(open:boolean)=> <><button type="button">فتح التأكيد</button>{open&&<ConfirmDialog title="تأكيد" onCancel={()=>{}} onConfirm={()=>{}}>رسالة تجريبية</ConfirmDialog>}</>;
  try{
    await act(async()=>root.render(render(false)));const opener=host.querySelector('button')!;opener.focus();
    await act(async()=>root.render(render(true)));expectArabicControlNames(host,0);
    host.querySelector<HTMLButtonElement>('dialog button')!.focus();
    await act(async()=>root.render(render(false)));expect(document.activeElement).toBe(opener);
  }finally{await act(async()=>root.unmount());host.remove();show.mockRestore();close.mockRestore();if(showDescriptor)Object.defineProperty(proto,'showModal',showDescriptor);else Reflect.deleteProperty(proto,'showModal');if(closeDescriptor)Object.defineProperty(proto,'close',closeDescriptor);else Reflect.deleteProperty(proto,'close');vi.unstubAllGlobals();}
});
