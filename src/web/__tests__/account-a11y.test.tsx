import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Account } from '../../modules/core/ui/Account';
import { me, response } from '../../modules/subscriptions/ui/__tests__/fixtures';
import { expectArabicControlNames } from './arabic-control-names';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.each([true,false])('account: Arabic password and enrollment field names (MFA enabled=%s)',async(enabled)=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const actor=me('sales'),onChanged=vi.fn();
  const transport=vi.fn(async(url:string,init?:RequestInit)=>{
    if(url==='/api/auth/2fa/enroll'&&init?.method==='POST')return response({secret:'FAKESECRET',uri:'otpauth://totp/Fictional'});
    throw new Error('Unexpected fictional request');
  });
  vi.stubGlobal('fetch',transport);
  const fields=()=>Array.from(host.querySelectorAll<HTMLInputElement>('input'));
  const names=()=>fields().map(el=>el.getAttribute('aria-label'));
  const passwords=['الحالية','الجديدة (10 حروف على الأقل)'];
  try{
    await act(async()=>root.render(<Account me={{...actor,user:{...actor.user,totp_enabled:enabled}}} onChanged={onChanged}/>));
    expectArabicControlNames(host,2);expect(names()).toEqual(passwords);
    expect(fields().map(el=>el.placeholder)).toEqual(passwords);
    expect(fields().map(el=>el.autocomplete)).toEqual(['current-password','new-password']);
    expect(fields().every(el=>el.required&&el.type==='password')).toBe(true);
    expect(transport).not.toHaveBeenCalled();
    if(!enabled){
      const enroll=Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.trim()==='تفعيل التحقق بخطوتين');
      expect(enroll).toBeDefined();await act(async()=>enroll!.click());
      expectArabicControlNames(host,3);expect(names()).toEqual([...passwords,'الكود']);
      expect(fields().map(el=>el.placeholder)).toEqual([...passwords,'الكود']);
      const code=fields()[2]!;expect(code.required).toBe(true);expect(code.maxLength).toBe(6);
      expect(transport).toHaveBeenCalledTimes(1);expect(transport.mock.calls[0]?.[0]).toBe('/api/auth/2fa/enroll');
    }
    expect(onChanged).not.toHaveBeenCalled();
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
