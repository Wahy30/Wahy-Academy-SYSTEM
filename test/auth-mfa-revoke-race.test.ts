// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// L4 defensive regression: local fictional sessions, real auth routes and D1 batch seam from auth-version.test.ts.
import { env } from 'cloudflare:test';
import { beforeAll,describe,expect,it } from 'vitest';
import { base32Decode } from '../src/shared/totp';
import { clearSessionCookie } from '../src/modules/core/auth';
import { codeFor,PW,resetAuth,seedUser,send,type Sent } from './support/auth-harness';
import { count } from './support/harness';

for(const totp of [true,false])describe.sequential(`L4 partial MFA revocation (${totp?'verify':'enroll'})`,()=>{
  let completion:Sent,activeFull:number;
  // Keep all fixture checks outside it.fails: a broken fixture must not satisfy an expected failure.
  beforeAll(async()=>{
    await resetAuth();
    const u=await seedUser('admin',{totp}),login=await send('POST','/auth/login',{body:{username:u.username,password:PW}});
    expect(login.status).toBe(200);expect(login.json).toEqual({next:totp?'totp':'enroll'});expect(!!login.cookie).toBe(true);
    const cookie=login.cookie!;
    let secret=u.secret;
    if(!totp){const start=await send('POST','/auth/2fa/enroll',{cookie});expect(start.status).toBe(200);secret=base32Decode(start.json.secret);}
    const readSession=()=>env.DB.prepare('SELECT id,stage,deleted_at,auth_version FROM user_sessions WHERE user_id=?1').bind(u.id).first<{id:string;stage:string;deleted_at:string|null;auth_version:number}>();
    const partial=await readSession();
    expect(partial).toMatchObject({stage:totp?'mfa_pending':'mfa_enroll',deleted_at:null});
    const version=()=>count('SELECT auth_version AS n FROM users WHERE id=?1',u.id),initialVersion=await version();
    expect(partial!.auth_version).toBe(initialVersion);
    expect(await count("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id=?1 AND stage='full'",u.id)).toBe(0);
    const real=env.DB,db=Object.create(real) as D1Database;
    db.prepare=real.prepare.bind(real);
    let batches=0,revoked=false;
    db.batch=async stmts=>{
      if(++batches===1){
        const out=await send('POST','/auth/logout',{cookie});
        expect(out.status).toBe(200);expect(out.json).toEqual({ok:true});expect(out.setCookie===clearSessionCookie()).toBe(true);
        expect(await readSession()).toMatchObject({id:partial!.id,stage:partial!.stage,deleted_at:expect.any(String),auth_version:initialVersion});
        expect(await version()).toBe(initialVersion);
        revoked=true;
      }
      return real.batch(stmts);
    };
    completion=await send('POST',totp?'/auth/2fa/verify':'/auth/2fa/enroll/confirm',{cookie,body:{code:await codeFor(secret!)},envOverride:{DB:db}});
    expect(batches).toBe(1);expect(revoked).toBe(true);
    expect([200,401,403,409]).toContain(completion.status);
    activeFull=await count("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id=?1 AND stage='full' AND deleted_at IS NULL",u.id);
  },120000);
  it('fixture completes without infrastructure errors or unrelated MFA failure',()=>{
    if(completion.status===200)expect(completion.json).toEqual({next:'done'});
    else expect(completion.json?.error?.message).not.toBe('invalid code');
  });
  // Expected failure on the reviewed base: a completed logout must prevent any new full session.
  // Remove .fails when the commit-time revocation fence has been implemented and verified.
  it.fails('revoked originating partial session cannot complete MFA or create a full session',()=>{
    expect({rejected:[401,403,409].includes(completion.status),issuedCookie:completion.setCookie!==null,activeFull}).toEqual({rejected:true,issuedCookie:false,activeFull:0});
  });
});
