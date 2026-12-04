import { afterEach,expect,it,vi } from 'vitest';
import { api,errorText } from '../api';
afterEach(()=>vi.unstubAllGlobals());

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('sends JSON media for every write even without a body; GET stays unchanged',async()=>{
  const transport=vi.fn(async (_url:string,_init:RequestInit)=>new Response('{}',{status:200}));
  vi.stubGlobal('fetch',transport);
  for(const method of ['POST','PATCH','DELETE']){
    await api(method,'/fictional');
    const init=transport.mock.calls.at(-1)![1];expect(new Headers(init.headers).get('content-type')).toBe('application/json');expect(init.body).toBeUndefined();
    await api(method,'/fictional',{fake:true});const withBody=transport.mock.calls.at(-1)![1];
    expect(new Headers(withBody.headers).get('content-type')).toBe('application/json');expect(withBody.body).toBe('{"fake":true}');
  }
  await api('GET','/fictional');expect(transport.mock.calls.at(-1)![1].headers).toBeUndefined();
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('keeps the existing Arabic validation message for 413',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('{"error":{"code":"validation","message":"body too large"}}',{status:413})));
  const e=await api('POST','/fictional',{}).catch(e=>e);
  expect(e).toMatchObject({status:413,code:'validation'});expect(errorText(e)).toBe('فيه بيانات ناقصة أو مش صح. راجع الخانات المعلّمة.');
});
