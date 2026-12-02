// External audit #11: a correct password must not reset the account counter for a user who still owes a second factor.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { recordFailure,usernameKey } from '../src/modules/core/auth';
import { def } from '../src/modules/core/module';
import { TxImpl } from '../src/worker/tx';
import { PW,resetAuth,seedUser,send } from './support/auth-harness';
beforeEach(resetAuth);
it('password success keeps the fail counter for an MFA user (staff owner/admin with TOTP)',async()=>{
  const u=await seedUser('owner',{totp:true}),key=await usernameKey(u.username),now=new Date();
  const counter=async()=>(await env.DB.prepare('SELECT fail_count FROM login_attempts WHERE key_hash=?1').bind(key).first<{fail_count:number}>())?.fail_count;
  for(let i=0;i<2;i++){const tx=new TxImpl({db:env.DB,module:def,actor:'user:anonymous',now:()=>now});recordFailure(tx,[key],now,'bad_code');await tx.commit();}
  expect(await counter()).toBe(2);
  const r=await send('POST','/auth/login',{body:{username:u.username,password:PW}});
  expect(r.status).toBe(200);
  expect(await counter()).toBe(2);
},120000);
