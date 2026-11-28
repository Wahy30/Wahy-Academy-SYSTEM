// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional full sessions; use the existing real auth harness and batch seam.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { clearSessionCookie } from '../src/modules/core/auth';
import { sha256Hex } from '../src/shared/crypto';
import { loginFull,resetAuth,seedUser,send,type Sent } from './support/auth-harness';

beforeEach(resetAuth);
it.each(['revoked','double logout'] as const)('full logout remains idempotent at commit (%s)',async mode=>{
  const u=await seedUser('sales'),cookie=await loginFull(u),other=await loginFull(u);
  const hash=await sha256Hex(cookie.slice(cookie.indexOf('=')+1));
  const read=()=>env.DB.prepare('SELECT id,stage,deleted_at,updated_at,auth_version FROM user_sessions WHERE token_hash=?1').bind(hash).first<{id:string;stage:string;deleted_at:string|null;updated_at:string;auth_version:number}>();
  const initial=await read();expect(initial).toMatchObject({stage:'full',deleted_at:null});
  expect((await send('GET','/auth/me',{cookie})).status).toBe(200);
  expect((await send('GET','/auth/me',{cookie:other})).status).toBe(200);
  const real=env.DB,db=Object.create(real) as D1Database;
  db.prepare=real.prepare.bind(real);
  let batches=0,prior:Sent|undefined,revoked:Awaited<ReturnType<typeof read>>|undefined;
  db.batch=async stmts=>{
    if(++batches===1){
      if(mode==='revoked'){
        const at=new Date().toISOString();
        await real.prepare('UPDATE user_sessions SET deleted_at=?2,updated_at=?2 WHERE id=?1 AND deleted_at IS NULL').bind(initial!.id,at).run();
      }else{
        prior=await send('POST','/auth/logout',{cookie});
        expect(prior).toMatchObject({status:200,json:{ok:true},setCookie:clearSessionCookie()});
      }
      revoked=await read();
      expect(revoked).toMatchObject({id:initial!.id,stage:'full',deleted_at:expect.any(String),auth_version:initial!.auth_version});
    }
    return real.batch(stmts);
  };
  const out=await send('POST','/auth/logout',{cookie,envOverride:{DB:db}});
  expect(batches).toBe(1);expect(revoked).toBeDefined();
  expect(out).toMatchObject({status:200,json:{ok:true},setCookie:clearSessionCookie()});
  if(mode==='double logout')expect(prior).toMatchObject({status:200,json:{ok:true},setCookie:clearSessionCookie()});
  expect(await read()).toEqual(revoked);
  expect((await send('GET','/auth/me',{cookie})).status).toBe(401);
  expect((await send('GET','/auth/me',{cookie:other})).status).toBe(200);
  // A fresh request after revocation is not an already-authorized concurrent logout.
  const stale=await send('POST','/auth/logout',{cookie});
  expect(stale.status).toBe(401);expect(stale.setCookie).toBeNull();
},120000);
