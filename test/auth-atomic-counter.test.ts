// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Regression coverage for the existing atomic UPSERT (auth.ts:133–139 at 76fc806a).
// Fictional fixtures only. Counter conservation is not a guarantee of atomic admission.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { RATE_LIMIT,recordFailure,usernameKey } from '../src/modules/core/auth';
import { def } from '../src/modules/core/module';
import { TxImpl } from '../src/worker/tx';
import { PW,resetAuth,seedUser,send } from './support/auth-harness';

beforeEach(resetAuth);
const N=12;
const readCounter=(key:string)=>env.DB.prepare('SELECT fail_count,locked_until FROM login_attempts WHERE key_hash=?1').bind(key).first<{fail_count:number;locked_until:string|null}>();

it('parallel fictional login failures conserve the username counter and preserve the existing lock',async()=>{
 const u=await seedUser('sales'),key=await usernameKey(u.username);
 const replies=await Promise.all(Array.from({length:N},(_,i)=>send('POST','/auth/login',{body:{username:u.username,password:'wrong-fictional-password'},ip:'192.0.2.'+(10+i)})));
 const failures=replies.filter(r=>r.status===401).length,blocked=replies.filter(r=>r.status===429).length;
 expect(failures+blocked).toBe(N);expect(failures).toBeGreaterThanOrEqual(RATE_LIMIT.maxFails);
 for(const r of replies){expect(r.cookie).toBeNull();expect(r.json).toMatchObject({error:{code:r.status===401?'unauthorized':'rate_limited'}});}
 const row=await readCounter(key);expect(row?.fail_count).toBe(failures);expect(Date.parse(row?.locked_until??'')).toBeGreaterThan(Date.now());
 const after=await send('POST','/auth/login',{body:{username:u.username,password:PW},ip:'192.0.2.99'});
 expect(after.status).toBe(429);expect(await readCounter(key)).toEqual(row);
},120000);

it('all N staged failures increment the same key without lost updates',async()=>{
 const u=await seedUser('sales'),key=await usernameKey(u.username),now=new Date();
 const txs=Array.from({length:N},()=>new TxImpl({db:env.DB,module:def,actor:`user:${u.id}`,now:()=>now}));
 for(const tx of txs)recordFailure(tx,[key],now,'bad_credentials');
 await Promise.all(txs.map(tx=>tx.commit()));
 expect(await readCounter(key)).toEqual({fail_count:N,locked_until:new Date(now.getTime()+RATE_LIMIT.lockMs).toISOString()});
},120000);
