import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { sha256Hex } from '../src/shared/crypto';
import { base32Decode } from '../src/shared/totp';
import { ulid } from '../src/shared/ulid';
import { codeFor, PW, resetAuth, seedUser, send } from './support/auth-harness';

beforeEach(resetAuth);
type Session = { id:string; user_id:string; stage:string; created_at:string; expires_at:string; deleted_at:string|null };
const session=async(cookie:string|null)=>{
  expect(cookie).not.toBeNull();
  const hash=await sha256Hex(cookie!.slice(cookie!.indexOf('=')+1));
  const row=await env.DB.prepare('SELECT id,user_id,stage,created_at,expires_at,deleted_at FROM user_sessions WHERE token_hash=?1').bind(hash).first<Session>();
  expect(row).not.toBeNull();return row!;
};
const expire=async(id:string)=>env.DB.prepare('UPDATE user_sessions SET expires_at=?2 WHERE id=?1').bind(id,new Date(Date.now()-60_000).toISOString()).run();
const ttl=(s:Session)=>Date.parse(s.expires_at)-Date.parse(s.created_at);
const login=(u:{username:string})=>send('POST','/auth/login',{body:{username:u.username,password:PW}});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('full session has a fixed 12-hour lifetime, is not extended by reads, and rejects an expired cookie',async()=>{
  const u=await seedUser('sales'),r=await login(u);
  expect(r.status).toBe(200);expect(r.json).toEqual({next:'done'});
  expect(r.setCookie).toContain('Max-Age=43200');
  const s=await session(r.cookie);
  expect(s).toMatchObject({user_id:u.id,stage:'full',deleted_at:null});expect(ttl(s)).toBe(12*60*60*1000);
  expect((await send('GET','/auth/me',{cookie:r.cookie})).status).toBe(200);
  expect(await session(r.cookie)).toEqual(s);
  await expire(s.id);
  const expired=await session(r.cookie);
  expect(expired.deleted_at).toBeNull();
  const rejected=await send('GET','/auth/me',{cookie:r.cookie}),missing=await send('GET','/auth/me');
  expect(rejected.status).toBe(401);expect(rejected.json).toEqual(missing.json);
  expect(await session(r.cookie)).toEqual(expired);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('pending MFA has a ten-minute lifetime; expiry rejects verification and fresh login can upgrade normally',async()=>{
  const u=await seedUser('admin',{totp:true}),r=await login(u);
  expect(r.status).toBe(200);expect(r.json).toEqual({next:'totp'});expect(r.setCookie).toContain('Max-Age=600');
  const s=await session(r.cookie);expect(s.stage).toBe('mfa_pending');expect(ttl(s)).toBe(10*60*1000);
  await expire(s.id);
  const v=await send('POST','/auth/2fa/verify',{cookie:r.cookie,body:{code:await codeFor(u.secret!)}});
  expect(v.status).toBe(401);expect(v.cookie).toBeNull();
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id=?1 AND stage='full'").bind(u.id).first()).toEqual({n:0});
  const fresh=await login(u),verified=await send('POST','/auth/2fa/verify',{cookie:fresh.cookie,body:{code:await codeFor(u.secret!)}});
  expect(verified.status).toBe(200);expect(verified.setCookie).toContain('Max-Age=43200');expect(verified.cookie).not.toBe(fresh.cookie);
  const full=await session(verified.cookie);expect(full.stage).toBe('full');expect(ttl(full)).toBe(12*60*60*1000);
  expect((await session(fresh.cookie)).deleted_at).not.toBeNull();
  expect((await send('GET','/auth/me',{cookie:verified.cookie})).status).toBe(200);
  await expire(full.id);expect((await send('GET','/auth/me',{cookie:verified.cookie})).status).toBe(401);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('expired enrollment session cannot start or finish MFA enrollment',async()=>{
  const u=await seedUser('owner'),r=await login(u);
  expect(r.status).toBe(200);expect(r.json).toEqual({next:'enroll'});expect(r.setCookie).toContain('Max-Age=600');
  const s=await session(r.cookie);expect(s.stage).toBe('mfa_enroll');expect(ttl(s)).toBe(10*60*1000);
  const setup=await send('POST','/auth/2fa/enroll',{cookie:r.cookie});expect(setup.status).toBe(200);
  await expire(s.id);
  expect((await send('POST','/auth/2fa/enroll',{cookie:r.cookie})).status).toBe(401);
  const confirm=await send('POST','/auth/2fa/enroll/confirm',{cookie:r.cookie,body:{code:await codeFor(base32Decode(setup.json.secret))}});
  expect(confirm.status).toBe(401);expect(confirm.cookie).toBeNull();
  expect(await env.DB.prepare('SELECT totp_secret_enc FROM users WHERE id=?1').bind(u.id).first()).toEqual({totp_secret_enc:null});
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id=?1 AND stage='full'").bind(u.id).first()).toEqual({n:0});
});

// Existing Bearer revocation contract only; no assumption of an approved token TTL.
it.each(['inactive','deleted'] as const)('service token is refused when %s, without changing its scopes',async state=>{
  const token='fictional-service-token-'+state,id=ulid(),at=new Date().toISOString();
  await env.DB.prepare("INSERT INTO api_tokens(id,name,token_hash,scopes,active,created_at,updated_at) VALUES(?1,'Fake service',?2,?3,1,?4,?4)").bind(id,await sha256Hex(token),JSON.stringify(['system.health']),at).run();
  const request=()=>send('POST','/system/health-check',{bearer:token,origin:null});
  expect((await request()).status).toBe(200);
  expect((await send('GET','/users',{bearer:token})).status).toBe(403);
  if(state==='inactive')await env.DB.prepare('UPDATE api_tokens SET active=0 WHERE id=?1').bind(id).run();
  else await env.DB.prepare('UPDATE api_tokens SET deleted_at=?2 WHERE id=?1').bind(id,at).run();
  const denied=await request();expect(denied.status).toBe(401);
  expect(denied.json).toEqual((await send('POST','/system/health-check',{bearer:'fictional-unknown',origin:null})).json);
  expect(await env.DB.prepare('SELECT scopes FROM api_tokens WHERE id=?1').bind(id).first()).toEqual({scopes:JSON.stringify(['system.health'])});
});
