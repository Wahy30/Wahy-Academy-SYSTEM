import { expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { requests } from '../../modules/billing/ui/client';
import type { Me } from '../api';
// 8 ديسمبر 2026: السيرفر بقى يقبل count ويرجّع `total` بنفس الفلتر (requests.ts، قرار 7 ديسمبر).
// العميل كان لسه بيقفل الطلب بتعليق عن 400 قديم، فالإجمالي في الشاشة كان «مش متاح» على طول.
// التست القديم كان بيثبّت السلوك الغلط («ما بتبعتش count»)، فاتصلح مع الإصلاح.
const owner:Me={user:{id:'u',name:'x',username:'x',role:'owner',totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS.owner)};
it('requests() بتطلب count=1 والإجمالي بيوصل للشاشة', async () => {
  const urls:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    urls.push(url);
    return new Response(JSON.stringify({rows:[],next_cursor:null,total:16}),{status:200,headers:{'content-type':'application/json'}});
  }));
  const p=await requests(owner,new AbortController().signal);
  expect(urls[0]).toContain('/billing/payment-requests');
  expect(urls[0]).toContain('count=1');
  expect(p.total).toBe(16);
  vi.unstubAllGlobals();
});
it('لو السيرفر رفض count بـ400، بترجع لصفحة من غير إجمالي بدل ما الشاشة تبوظ', async () => {
  vi.resetModules();
  const urls:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    urls.push(url);
    if(url.includes('count='))return new Response(JSON.stringify({error:{code:'field_unknown'}}),{status:400,headers:{'content-type':'application/json'}});
    return new Response(JSON.stringify({rows:[],next_cursor:null}),{status:200,headers:{'content-type':'application/json'}});
  }));
  const fresh=await import('../../modules/billing/ui/client');
  const p=await fresh.requests(owner,new AbortController().signal);
  expect(urls.length).toBe(2);
  expect(urls[0]).toContain('count=1');
  expect(urls[1]).not.toContain('count=');
  expect(p.total).toBeUndefined();
  vi.unstubAllGlobals();
});
