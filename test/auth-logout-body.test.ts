// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional sessions only; use real authentication, not the fake resolver.
import { env,createExecutionContext,waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { createApp } from '../src/worker/app';
import { resolvePrincipal,clearSessionCookie } from '../src/modules/core/auth';
import { MAX_REQUEST_BODY_BYTES } from '../src/shared/body';
import { rt,resetAuth,seedUser,loginFull,send } from './support/auth-harness';
import { ORIGIN } from './support/harness';

beforeEach(resetAuth);
const app=createApp(rt,{resolvePrincipal});
async function raw(cookie:string,body:BodyInit|null,media:string|null,path='/auth/logout',origin=ORIGIN,length?:string){
 const headers=new Headers({cookie,origin});if(media!==null)headers.set('content-type',media);
 const req=new Request(ORIGIN+'/api'+path,{method:'POST',headers,body});if(length!==undefined)req.headers.set('content-length',length);
 const ctx=createExecutionContext(),res=await app.fetch(req,env,ctx);await waitOnExecutionContext(ctx);
 return {status:res.status,json:await res.json(),setCookie:res.headers.get('Set-Cookie')};
}
const shapes:[string,string|null,string|null][]=[
 ['no body, no content-type',null,null],
 ['no body, JSON content-type',null,'application/json'],
 ['empty JSON object','{}','application/json'],
 ['zero-length string with JSON content-type','','application/json'],
 ['zero-length string with implicit content-type','',null],
];
it.each(shapes)('logout: %s revokes the current session and clears its cookie',async(_name,body,media)=>{
 const u=await seedUser('sales'),cookie=await loginFull(u);
 expect(await raw(cookie,body,media)).toEqual({status:200,json:{ok:true},setCookie:clearSessionCookie()});
 expect((await send('GET','/auth/me',{cookie})).status).toBe(401);
});
it('logout: only actual empty bytes are exempt; nonempty invalid bodies and CSRF remain rejected',async()=>{
 const u=await seedUser('sales'),cookie=await loginFull(u);
 for(const [body,media] of [[' ','application/json'],['{','application/json'],['{}','text/plain'],['null','application/json']] as const){
  expect(await raw(cookie,body,media)).toMatchObject({status:400,json:{error:{code:'validation'}},setCookie:null});
 }
 expect(await raw(cookie,'{','application/json','/auth/logout',ORIGIN,'0')).toMatchObject({status:400,setCookie:null});
 expect(await raw(cookie,'','application/json','/auth/logout',ORIGIN,'1')).toMatchObject({status:400,setCookie:null});
 expect(await raw(cookie,'','application/json','/auth/logout',ORIGIN,String(MAX_REQUEST_BODY_BYTES+1))).toMatchObject({status:413,setCookie:null});
 expect(await raw(cookie,'','application/json','/auth/logout','https://example.invalid')).toMatchObject({status:403,setCookie:null});
 expect(await raw(cookie,'','application/json','/auth/password')).toMatchObject({status:400,setCookie:null});
 expect((await send('GET','/auth/me',{cookie})).status).toBe(200);
});
