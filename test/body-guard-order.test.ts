import { env,createExecutionContext,waitOnExecutionContext } from 'cloudflare:test';
import { expect,it } from 'vitest';
import { ApiError } from '../src/contracts/api';
import type { ModuleImpl } from '../src/contracts/module';
import { ERROR_CODE_TEXT } from '../src/shared/error-text';
import { REASON_TEXT } from '../src/shared/reason-text';
import { MAX_REQUEST_BODY_BYTES } from '../src/shared/body';
import { createApp } from '../src/worker/app';
import { buildRuntime } from '../src/worker/registry';
import { fakeResolver,ORIGIN } from './support/harness';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('runs the guard before media validation and caps before the handler',async()=>{
  const calls:string[]=[];
  const mod:ModuleImpl={
    def:{name:'bodyGuardTest',tables:[],emits:[],handles:{},routes:[
      {method:'POST',path:'/t/json',handler:'json',permission:'public_guarded',guard:'login_rate_limit',bodyMedia:'application/json'},
      {method:'POST',path:'/t/raw',handler:'raw',permission:'public_guarded',guard:'webhook_signature'},
    ]},
    api:{
      json:async c=>{calls.push('handler');return c.json({ok:true});},
      raw:async c=>{calls.push('handler');return c.json({ok:await c.req.text()==='fictional payload'});},
    },
    guards:{
      login_rate_limit:async c=>{calls.push('guard');if(c.req.header('x-test-block'))throw new ApiError('rate_limited','too many attempts');},
      webhook_signature:async c=>{calls.push('guard');if(c.req.header('x-test-signature')!=='valid')throw new ApiError('unauthorized','bad signature');},
    },
  };
  const app=createApp(buildRuntime([mod]),{resolvePrincipal:fakeResolver});
  async function send(path:string,body:BodyInit|null,headers:Record<string,string>){
    calls.length=0;const ctx=createExecutionContext();
    const res=await app.fetch(new Request(ORIGIN+'/api'+path,{method:'POST',headers,body}),env,ctx);
    await waitOnExecutionContext(ctx);return {status:res.status,json:await res.json()};
  }
  const origin={Origin:ORIGIN},plain={...origin,'content-type':'text/plain'},json={...origin,'content-type':'application/json'};
  // ٨ ديسمبر ٢٠٢٦: نص السيرفر الإنجليزي بيتحوّل عربي في app.ts والتفصيل بيتحفظ في details.detail.
  expect(await send('/t/json',null,{...origin,'x-test-block':'1'})).toEqual({status:429,json:{error:{code:'rate_limited',message:ERROR_CODE_TEXT.rate_limited,details:{detail:'too many attempts'}}}});expect(calls).toEqual(['guard']);
  expect(await send('/t/json','{}',{...plain,'x-test-block':'1'})).toMatchObject({status:429});expect(calls).toEqual(['guard']);
  expect(await send('/t/json','{}',plain)).toEqual({status:400,json:{error:{code:'validation',message:REASON_TEXT.media_type_unsupported,reason:'media_type_unsupported'}}});expect(calls).toEqual(['guard']);
  expect(await send('/t/json','{',json)).toMatchObject({status:400});expect(calls).toEqual(['guard']);
  expect(await send('/t/json','{}',json)).toEqual({status:200,json:{ok:true}});expect(calls).toEqual(['guard','handler']);
  const signed={'x-test-signature':'valid','content-type':'text/plain'};
  expect(await send('/t/raw','fictional payload',signed)).toEqual({status:200,json:{ok:true}});expect(calls).toEqual(['guard','handler']);
  expect(await send('/t/raw','fictional payload',{'content-type':'text/plain'})).toMatchObject({status:401});expect(calls).toEqual(['guard']);
  const stream=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new Uint8Array(MAX_REQUEST_BODY_BYTES+1));controller.close();}});
  expect(await send('/t/raw',stream,signed)).toEqual({status:413,json:{error:{code:'validation',message:REASON_TEXT.body_too_large,reason:'body_too_large'}}});expect(calls).toEqual(['guard']);
});
