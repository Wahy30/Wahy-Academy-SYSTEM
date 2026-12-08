// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Characterization only: existing owner lockout tradeoff (TASKS.md:27,50; DEPLOY.md:58; OWNER-DECISIONS P12).
// Use local fictional counters, not external requests; no proposed recovery or bypass is implemented.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { RATE_LIMIT,assertNotLocked,recordFailure,usernameKey } from '../src/modules/core/auth';
import { def } from '../src/modules/core/module';
import { TxImpl } from '../src/worker/tx';
import { PW,resetAuth,seedUser,send } from './support/auth-harness';
beforeEach(resetAuth);
it('characterization: an owner username lock remains global until expiry; policy requires owner decision',async()=>{
  // قرار 7 ديسمبر 2026: الحد بقى ١٠ محاولات/١٥ دقيقة على الحساب (كان ٥/٥)، والـIP بقى حاجز منفصل ٥٠/٥ دقايق.
  // ٨ ديسمبر ٢٠٢٦ (WAHY-QA-002): السياسة المسجّلة ٥/٥/٥ — الكود كان ١٠/١٥ (ضعف القرار).
  expect(RATE_LIMIT).toEqual({maxFails:5,windowMs:5*60*1000,lockMs:5*60*1000});
  const u=await seedUser('owner',{totp:true}),key=await usernameKey(u.username),now=new Date();
  const counter=()=>env.DB.prepare('SELECT fail_count,locked_until FROM login_attempts WHERE key_hash=?1').bind(key).first<{fail_count:number;locked_until:string|null}>();
  for(let i=0;i<RATE_LIMIT.maxFails;i++){
    const tx=new TxImpl({db:env.DB,module:def,actor:'user:anonymous',now:()=>now});
    recordFailure(tx,[key],now,'bad_credentials');await tx.commit();
  }
  const expiry=new Date(now.getTime()+RATE_LIMIT.lockMs);
  expect(await counter()).toEqual({fail_count:RATE_LIMIT.maxFails,locked_until:expiry.toISOString()});
  const locked=await send('POST','/auth/login',{body:{username:u.username,password:PW}});
  expect(locked).toMatchObject({status:429,json:{error:{code:'rate_limited'}},setCookie:null});
  expect(await counter()).toEqual({fail_count:RATE_LIMIT.maxFails,locked_until:expiry.toISOString()});
  await expect(assertNotLocked(env.DB,[key],new Date(expiry.getTime()-1))).rejects.toMatchObject({code:'rate_limited'});
  await expect(assertNotLocked(env.DB,[key],expiry)).resolves.toBeUndefined();
  expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id=?1').bind(u.id).first()).toEqual({n:0});
},120000);
