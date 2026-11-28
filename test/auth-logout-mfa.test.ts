// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional local sessions; real routes and existing auth harness.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { SESSION_COOKIE } from '../src/contracts/api';
import { clearSessionCookie } from '../src/modules/core/auth';
import { sha256Hex } from '../src/shared/crypto';
import { base32Decode } from '../src/shared/totp';
import { codeFor,PW,resetAuth,seedUser,send } from './support/auth-harness';
beforeEach(resetAuth);
it.each([true,false])('logout revokes partial MFA session (enrolled=%s) before a valid code can be submitted',async(totp)=>{
 const u=await seedUser('admin',{totp}),login=await send('POST','/auth/login',{body:{username:u.username,password:PW}});
 expect(login.status).toBe(200);expect(login.json).toEqual({next:totp?'totp':'enroll'});
 expect(login.cookie).toBeTruthy();expect(login.setCookie).toMatch(/^__Host-wahy_session=[^;]+; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
 const cookie=login.cookie!,hash=await sha256Hex(cookie.slice(SESSION_COOKIE.name.length+1));
 const session=()=>env.DB.prepare('SELECT id,stage,deleted_at FROM user_sessions WHERE token_hash=?1').bind(hash).first<{id:string;stage:string;deleted_at:string|null}>();
 const initial=await session();expect(initial).toMatchObject({stage:totp?'mfa_pending':'mfa_enroll',deleted_at:null});
 expect((await send('GET','/auth/me',{cookie})).status).toBe(401);
 expect((await send('POST','/system/health-check',{cookie})).status).toBe(401);
 let secret=u.secret;
 if(!totp){const start=await send('POST','/auth/2fa/enroll',{cookie});expect(start.status).toBe(200);secret=base32Decode(start.json.secret);}
 expect((await send('POST','/auth/logout',{cookie,origin:null})).status).toBe(403);
 expect((await send('POST','/auth/logout',{cookie,origin:'https://example.invalid'})).status).toBe(403);
 expect(await session()).toEqual(initial);
 const out=await send('POST','/auth/logout',{cookie});
 expect(out.status).toBe(200);expect(out.json).toEqual({ok:true});expect(out.setCookie).toBe(clearSessionCookie());
 expect(await session()).toMatchObject({id:initial!.id,stage:initial!.stage,deleted_at:expect.any(String)});
 const replay=await send('POST',totp?'/auth/2fa/verify':'/auth/2fa/enroll/confirm',{cookie,body:{code:await codeFor(secret!)}});
 expect(replay.status).toBe(401);expect(replay.setCookie).toBeNull();
 expect((await send('GET','/auth/me',{cookie})).status).toBe(401);
 expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id=?1 AND stage='full' AND deleted_at IS NULL").bind(u.id).first()).toEqual({n:0});
},120000);
it('logout still rejects absent or invalid session cookies',async()=>{
 for(const cookie of [null,SESSION_COOKIE.name+'=fictional-invalid-token']){
  const r=await send('POST','/auth/logout',{cookie});expect(r.status).toBe(401);expect(r.setCookie).toBeNull();
 }
});
