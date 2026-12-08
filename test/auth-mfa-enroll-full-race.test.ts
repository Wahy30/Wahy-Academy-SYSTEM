// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional full-session enrollment; reuse the local batch seam from auth-mfa-revoke-race.test.ts.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { clearSessionCookie,usernameKey } from '../src/modules/core/auth';
import { sha256Hex } from '../src/shared/crypto';
import { base32Decode } from '../src/shared/totp';
import { codeFor,loginFull,PW,resetAuth,seedUser,send } from './support/auth-harness';
import { count } from './support/harness';

beforeEach(resetAuth);
it.each(['logout','expiry','version'] as const)('optional full-session enrollment rolls back when the originating session becomes invalid (%s)',async reason=>{
  const u=await seedUser('marketing'),cookie=await loginFull(u),other=await loginFull(u);
  const start=await send('POST','/auth/2fa/enroll',{cookie});expect(start.status).toBe(200);
  const secret=base32Decode(start.json.secret),key=await usernameKey(u.username),hash=await sha256Hex(cookie.slice(cookie.indexOf('=')+1));
  expect((await send('POST','/auth/login',{body:{username:u.username,password:'wrong-fictional-password'}})).status).toBe(401);
  const user=()=>env.DB.prepare('SELECT totp_secret_enc,totp_pending_enc,totp_last_step,auth_version,updated_at FROM users WHERE id=?1').bind(u.id).first<Record<string,unknown>>();
  const sessions=async()=>(await env.DB.prepare('SELECT id,stage,mfa_at,deleted_at,expires_at,auth_version,updated_at FROM user_sessions WHERE user_id=?1 ORDER BY id').bind(u.id).all()).results;
  const origin=()=>env.DB.prepare('SELECT id,stage,mfa_at,deleted_at,expires_at,auth_version FROM user_sessions WHERE token_hash=?1').bind(hash).first<{id:string;stage:string;mfa_at:string|null;deleted_at:string|null;expires_at:string;auth_version:number}>();
  const counter=()=>env.DB.prepare('SELECT fail_count,locked_until,updated_at FROM login_attempts WHERE key_hash=?1').bind(key).first();
  const before=await user(),initial=await origin(),failures=await counter();
  expect(before).toMatchObject({totp_secret_enc:null,totp_pending_enc:expect.any(String),totp_last_step:null});
  expect(initial).toMatchObject({stage:'full',deleted_at:null,mfa_at:null,auth_version:before!.auth_version});
  expect(failures).toMatchObject({fail_count:1,locked_until:null});expect(await sessions()).toHaveLength(2);
  expect((await send('GET','/auth/me',{cookie})).status).toBe(200);expect((await send('GET','/auth/me',{cookie:other})).status).toBe(200);
  const real=env.DB,db=Object.create(real) as D1Database;
  db.prepare=real.prepare.bind(real);
  let batches=0;
  const snapshot=async()=>({user:await user(),sessions:await sessions(),counter:await counter(),audit:await count('SELECT COUNT(*) AS n FROM audit_log')});
  let fenced:Awaited<ReturnType<typeof snapshot>>|undefined;
  db.batch=async stmts=>{
    if(++batches===1){
      if(reason==='logout'){
        const out=await send('POST','/auth/logout',{cookie});expect(out.status).toBe(200);expect(out.setCookie===clearSessionCookie()).toBe(true);
        expect(await origin()).toMatchObject({deleted_at:expect.any(String),auth_version:initial!.auth_version});
      }else if(reason==='expiry'){
        await real.prepare('UPDATE user_sessions SET expires_at=?2 WHERE id=?1').bind(initial!.id,new Date(Date.now()-60_000).toISOString()).run();
      }else{
        await real.prepare('UPDATE users SET auth_version=auth_version+1 WHERE id=?1').bind(u.id).run();
      }
      fenced=await snapshot();
    }
    return real.batch(stmts);
  };
  const result=await send('POST','/auth/2fa/enroll/confirm',{cookie,body:{code:await codeFor(secret)},envOverride:{DB:db}});
  expect(batches).toBe(1);expect(fenced).toBeDefined();
  // ٨ ديسمبر ٢٠٢٦: نفس 401 و`unauthorized`، والرسالة بقت عربية بدل «login again».
  expect(result.status).toBe(401);expect(result.json).toMatchObject({error:{code:'unauthorized',message:'الجلسة انتهت أو بيانات الدخول مش مقبولة، فالنظام مش عارف يكمّل الطلب ده. سجّل الدخول تاني وارجع لنفس الشاشة. أي حاجة في الصفحة مش محفوظة مش هتترجع لوحدها.'}});expect(result.setCookie).toBeNull();
  expect(await snapshot()).toEqual(fenced);
  expect(await user()).toMatchObject({totp_secret_enc:null,totp_pending_enc:before!.totp_pending_enc,totp_last_step:null});
  expect(await counter()).toEqual(failures);
  expect((await send('GET','/auth/me',{cookie})).status).toBe(401);
  if(reason!=='version')expect((await send('GET','/auth/me',{cookie:other})).status).toBe(200);
},120000);

it('optional enrollment from a live full session retains that session and revokes the other',async()=>{
  const u=await seedUser('marketing'),cookie=await loginFull(u),other=await loginFull(u);
  const start=await send('POST','/auth/2fa/enroll',{cookie});expect(start.status).toBe(200);
  const result=await send('POST','/auth/2fa/enroll/confirm',{cookie,body:{code:await codeFor(base32Decode(start.json.secret))}});
  expect(result.status).toBe(200);expect(result.json).toEqual({next:'done'});expect(result.setCookie).toBeNull();
  expect((await send('GET','/auth/me',{cookie})).status).toBe(200);expect((await send('GET','/auth/me',{cookie:other})).status).toBe(401);
  expect(await count("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id=?1 AND stage='full' AND deleted_at IS NULL AND mfa_at IS NOT NULL",u.id)).toBe(1);
},120000);
