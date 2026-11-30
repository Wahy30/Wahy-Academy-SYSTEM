// Fictional bodies and IDs only. No deployment or external requests.
import { env,createExecutionContext,waitOnExecutionContext } from 'cloudflare:test';
import { beforeAll,expect,it } from 'vitest';
import { createApp } from '../src/worker/app';
import { MAX_REQUEST_BODY_BYTES } from '../src/shared/body';
import { fakeResolver,ORIGIN } from './support/harness';
import { frt,n,resetFamilies } from './support/families-harness';

beforeAll(resetFamilies);
const app=createApp(frt,{resolvePrincipal:fakeResolver});
const fakeId='01ARZ3NDEKTSV4RRFFQ69G5FAV';
const writes=frt.routes.filter(({route})=>route.method!=='GET'&&route.path!=='/meta/spend/import'&&route.path!=='/webhooks/respondio').map(({route})=>[route.method,route.path] as const);
async function raw(method:string,path:string,body:BodyInit|null,media:string|null='application/json',length?:string){
  const ctx=createExecutionContext(),headers=new Headers({origin:ORIGIN,'x-test-role':'owner'});
  if(media!==null)headers.set('content-type',media);
  const request=new Request(ORIGIN+'/api'+path.replace(/:[^/]+/g,fakeId),{method,headers,body});
  if(length!==undefined)request.headers.set('content-length',length);
  const res=await app.fetch(request,env,ctx);await waitOnExecutionContext(ctx);
  return {status:res.status,json:await res.json(),cache:res.headers.get('Cache-Control')};
}
const failure=(status:number,message:string)=>({status,json:{error:{code:'validation',message}},cache:'no-store'});
const counts=async()=>Promise.all(['audit_log','events','imports','families','users','trials','subscriptions','payments','payment_requests','ad_spend_daily','integration_credentials'].map(t=>n('SELECT COUNT(*) AS n FROM '+t)));

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Per-route table from the registered production modules: includes bodyless writes.
it.each(writes)('%s %s rejects malformed JSON and non-JSON media before writing',async(method,path)=>{
  const before=await counts(),message=path.startsWith('/imports')?'invalid import row':path==='/meta/spend'?'invalid JSON':'invalid JSON or UTF-8';
  expect(await raw(method,path,'{')).toEqual(failure(400,message));
  expect(await raw(method,path,'{}','text/plain')).toEqual(failure(400,'expected application/json'));
  expect(await raw(method,path,new Uint8Array([123,125]),null)).toEqual(failure(400,'expected application/json'));
  expect(await counts()).toEqual(before);
});

// respond.io webhook: التوقيع بيتفحص قبل قراية الجسم — جسم بايظ من غير توقيع = 401 مش 400 (مفيش parsing لطلب مش موثوق).
it('POST /webhooks/respondio checks the signature before parsing the body',async()=>{
  for(const [body,media] of [['{','application/json'],['{}','text/plain']] as const) expect((await raw('POST','/webhooks/respondio',body,media)).status).toBe(401);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('preserves the CSV route contract, not a text/plain exception',async()=>{
  const before=await counts();
  expect(await raw('POST','/meta/spend/import','{}')).toEqual(failure(400,'expected text/csv'));
  expect(await raw('POST','/meta/spend/import','x','text/plain')).toEqual(failure(400,'expected text/csv'));
  expect(await counts()).toEqual(before);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('rejects duplicate keys, malformed UTF-8 and non-object bodies without changing the import state',async()=>{
  const before=await counts();
  for(const body of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}',new Uint8Array([123,34,97,34,58,34,255,34,125])]){
    expect(await raw('POST','/families',body)).toEqual(failure(400,'invalid JSON or UTF-8'));
  }
  for(const body of ['null','[]','"text"','1'])expect(await raw('POST','/families',body)).toEqual(failure(400,'expected JSON object'));
  expect(await counts()).toEqual(before);
});

const stream=(size:number)=>new ReadableStream<Uint8Array>({start(c){c.enqueue(new TextEncoder().encode('{}'));c.enqueue(new Uint8Array(size-2).fill(32));c.close();}});
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('enforces the global cap with declared length and streamed bytes, keeping narrower limits',async()=>{
  const before=await counts();
  expect(await raw('POST','/families','{}','application/json',String(MAX_REQUEST_BODY_BYTES+1))).toEqual(failure(413,'body too large'));
  expect(await raw('POST','/families',stream(MAX_REQUEST_BODY_BYTES+1))).toEqual(failure(413,'body too large'));
  expect(await raw('POST','/imports',stream(8193))).toEqual(failure(400,'invalid import row'));
  expect(await raw('POST','/billing/payments',stream(16385))).toEqual(failure(400,'body too large'));
  expect(await raw('POST','/meta/spend',stream(32769))).toEqual(failure(400,'body exceeds 32 KiB'));
  expect(await raw('POST','/meta/spend/import',stream(MAX_REQUEST_BODY_BYTES+1),'text/csv')).toEqual(failure(413,'body too large'));
  expect(await counts()).toEqual(before);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('accepts JSON with charset and bodyless actions without a media header',async()=>{
  expect(await raw('POST','/imports','{}','application/json; charset=utf-8')).toMatchObject({status:201,json:{id:expect.any(String),status:'open'}});
  expect(await raw('POST','/system/health-check',null)).toMatchObject({status:200,json:{ok:true}});
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  expect(await raw('POST','/system/health-check',null,null)).toMatchObject({status:200,json:{ok:true}});
  expect(await raw('POST','/system/health-check',null,null,'0')).toMatchObject({status:200,json:{ok:true}});
  expect(await raw('POST','/system/health-check','{}','text/plain')).toEqual(failure(400,'expected application/json'));
});
