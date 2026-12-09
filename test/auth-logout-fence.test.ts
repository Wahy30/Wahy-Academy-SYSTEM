// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional local sessions; reverse-order regression using the existing auth batch seam.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { base32Decode } from '../src/shared/totp';
import { codeFor,PW,resetAuth,seedUser,send,type Sent } from './support/auth-harness';
import { count } from './support/harness';
import { REASON_TEXT } from '../src/shared/reason-text';

beforeEach(resetAuth);
it.each([true,false])('logout rejects a superseded originating session at commit (%s)',async totp=>{
  const u=await seedUser('admin',{totp}),login=await send('POST','/auth/login',{body:{username:u.username,password:PW}});
  expect(login.status).toBe(200);expect(login.json).toEqual({next:totp?'totp':'enroll'});expect(login.cookie).toBeTruthy();
  const cookie=login.cookie!;
  let secret=u.secret;
  if(!totp){const start=await send('POST','/auth/2fa/enroll',{cookie});expect(start.status).toBe(200);secret=base32Decode(start.json.secret);}
  const sessions=async()=>(await env.DB.prepare('SELECT id,stage,deleted_at,auth_version,updated_at FROM user_sessions WHERE user_id=?1 ORDER BY id').bind(u.id).all()).results;
  const version=()=>count('SELECT auth_version AS n FROM users WHERE id=?1',u.id);
  const snapshot=async()=>({sessions:await sessions(),version:await version(),audit:await count('SELECT COUNT(*) AS n FROM audit_log')});
  const initial=await snapshot();
  expect(initial.sessions).toHaveLength(1);expect(initial.sessions[0]).toMatchObject({stage:totp?'mfa_pending':'mfa_enroll',deleted_at:null,auth_version:initial.version});
  const real=env.DB,db=Object.create(real) as D1Database;
  db.prepare=real.prepare.bind(real);
  let batches=0,winner:Sent|undefined,committed:Awaited<ReturnType<typeof snapshot>>|undefined;
  db.batch=async stmts=>{
    if(++batches===1){
      winner=await send('POST',totp?'/auth/2fa/verify':'/auth/2fa/enroll/confirm',{cookie,body:{code:await codeFor(secret!)}});
      expect(winner.status).toBe(200);expect(winner.json).toEqual({next:'done'});expect(winner.cookie).toBeTruthy();
      committed=await snapshot();
      expect(committed.sessions).toHaveLength(2);expect(committed.version).toBe(initial.version);
      expect(committed.sessions).toContainEqual(expect.objectContaining({id:initial.sessions[0]!.id,deleted_at:expect.any(String)}));
      expect(committed.sessions).toContainEqual(expect.objectContaining({stage:'full',deleted_at:null}));
    }
    return real.batch(stmts);
  };
  const out=await send('POST','/auth/logout',{cookie,envOverride:{DB:db}});
  expect(batches).toBe(1);expect(winner).toBeDefined();expect(committed).toBeDefined();
  expect(out.status).toBe(401);expect(out.json).toMatchObject({error:{code:'unauthorized',reason:'sign_in_again',message:REASON_TEXT.sign_in_again}});expect(out.setCookie).toBeNull();
  expect(await snapshot()).toEqual(committed);
  expect((await send('GET','/auth/me',{cookie})).status).toBe(401);
  expect((await send('GET','/auth/me',{cookie:winner!.cookie})).status).toBe(200);
},120000);
