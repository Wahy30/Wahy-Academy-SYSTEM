// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { module as core } from '../src/modules/core/module';
import { assertNotLocked } from '../src/modules/core/auth';
import { AUTH_RETENTION_BATCH_PER_TABLE } from '../src/modules/core/auth-retention';
import { buildRuntime } from '../src/worker/registry';
import { CRON_DAILY,handleScheduled } from '../src/worker/cron';
import { resetAuth,seedUser } from './support/auth-harness';
import { count } from './support/harness';

const rt=buildRuntime([core]),day=86400000,base=new Date('2026-11-20T03:00:00.000Z');
const stamp=(d:number,ms=0)=>new Date(base.getTime()+d*day+ms).toISOString();
const old=stamp(-31),fresh=stamp(-1),boundary=stamp(-30),future=stamp(1);
const attempt=(id:string,updated=old,first=old,locked:string|null=null)=>env.DB.prepare('INSERT INTO login_attempts(id,key_hash,fail_count,first_fail_at,locked_until,created_at,updated_at) VALUES(?1,?2,5,?3,?4,?3,?5)').bind(id,'fake-key-'+id,first,locked,updated).run();
const session=(id:string,user:string,expires=old,revoked:string|null=null,updated=old,stage='full')=>env.DB.prepare('INSERT INTO user_sessions(id,user_id,token_hash,stage,expires_at,created_at,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)').bind(id,user,'fake-token-'+id,stage,expires,old,updated,revoked).run();
const tick=(now=base,db=env.DB,APP_ENV:'local'|'staging'|'production'='local')=>handleScheduled(CRON_DAILY,{...env,DB:db,APP_ENV},rt,now);
const ids=async(table:'login_attempts'|'user_sessions')=>(await env.DB.prepare('SELECT id FROM '+table+' ORDER BY id').all<{id:string}>()).results.map(r=>r.id);
const receipts=async(now=base)=>(await env.DB.prepare("SELECT actor,user_id,request_id,before_json,after_json FROM audit_log WHERE entity='auth_retention' AND entity_id=?1 AND action='cleanup'").bind(now.toISOString()).all()).results;
const expected=(a:number,s:number)=>[{actor:'cron:daily',user_id:null,request_id:null,before_json:null,after_json:JSON.stringify({login_attempts_deleted:a,user_sessions_deleted:s})}];
beforeEach(resetAuth);

it('daily Core hook removes only old eligible rows, preserves live/locked/recent/boundary rows, and audits counts only',async()=>{
  const u=await seedUser('sales');
  await attempt('old');await attempt('fresh',fresh);await attempt('boundary',boundary);await attempt('locked',old,old,future);await attempt('window',old,stamp(0,-60000));await attempt('invalid','');await attempt('old-unlocked',old,old,old);
  await session('old',u.id);await session('old-revoked',u.id,old,old);await session('fresh',u.id,fresh);await session('boundary',u.id,boundary);await session('live',u.id,future);await session('live-mfa',u.id,future,null,old,'mfa_pending');await session('revoked-future-expiry',u.id,future,old);await session('recent-revocation',u.id,old,fresh,fresh);await session('recent-update',u.id,old,null,fresh);await session('invalid',u.id,'');
  const result=await tick();expect(result.daily.failed).toEqual([]);
  expect(await ids('login_attempts')).toEqual(['boundary','fresh','invalid','locked','window']);
  expect(await ids('user_sessions')).toEqual(['boundary','fresh','invalid','live','live-mfa','recent-revocation','recent-update','revoked-future-expiry']);
  await expect(assertNotLocked(env.DB,['fake-key-locked'],base)).rejects.toMatchObject({code:'rate_limited'});
  expect(await receipts()).toEqual(expected(2,2));
  await tick();expect(await receipts()).toEqual(expected(2,2));
});

it('bounded batches drain only on a new tick; exact tick replay and empty subsequent run do not delete extra rows',async()=>{
  const now=new Date(base.getTime()+2*day),u=await seedUser('sales'),limit=AUTH_RETENTION_BATCH_PER_TABLE;
  for(let i=0;i<=limit;i++){await attempt('a'+String(i).padStart(3,'0'));await session('s'+String(i).padStart(3,'0'),u.id);}
  expect((await tick(now)).daily.failed).toEqual([]);expect(await ids('login_attempts')).toHaveLength(1);expect(await ids('user_sessions')).toHaveLength(1);
  expect(await receipts(now)).toEqual(expected(limit,limit));
  await tick(now);expect(await ids('login_attempts')).toHaveLength(1);expect(await ids('user_sessions')).toHaveLength(1);expect(await receipts(now)).toEqual(expected(limit,limit));
  const next=new Date(now.getTime()+day),empty=new Date(next.getTime()+day);
  await tick(next);expect(await ids('login_attempts')).toEqual([]);expect(await ids('user_sessions')).toEqual([]);expect(await receipts(next)).toEqual(expected(1,1));
  await tick(empty);await tick(empty);expect(await receipts(empty)).toEqual(expected(0,0));
});

it('a failed audit write rolls back both deletes and leaves no success receipt; retry remains possible',async()=>{
  const now=new Date(base.getTime()+6*day),u=await seedUser('sales');await attempt('a');await session('s',u.id);
  const real=env.DB,db=Object.create(real) as D1Database;db.prepare=real.prepare.bind(real);let once=true;
  db.batch=async statements=>{if(!once)return real.batch(statements);once=false;return real.batch([...statements.slice(0,-1),real.prepare('INSERT INTO tx_guards(ok) VALUES(NULL)')]);};
  expect((await tick(now,db)).daily.failed).toEqual(['core.cleanupAuthRetention']);
  expect(await ids('login_attempts')).toEqual(['a']);expect(await ids('user_sessions')).toEqual(['s']);expect(await receipts(now)).toEqual([]);
  expect((await tick(now)).daily.failed).toEqual([]);expect(await ids('login_attempts')).toEqual([]);expect(await ids('user_sessions')).toEqual([]);expect(await receipts(now)).toEqual(expected(1,1));
});

it('a concurrent fresh failure before commit aborts the entire cleanup rather than deleting either candidate',async()=>{
  const now=new Date(base.getTime()+8*day),u=await seedUser('sales');await attempt('a');await session('s',u.id);
  const real=env.DB,db=Object.create(real) as D1Database;db.prepare=real.prepare.bind(real);let once=true;
  db.batch=async statements=>{if(once){once=false;await real.prepare('UPDATE login_attempts SET updated_at=?1,first_fail_at=?1,locked_until=?2 WHERE id=?3').bind(now.toISOString(),new Date(now.getTime()+900000).toISOString(),'a').run();}return real.batch(statements);};
  expect((await tick(now,db)).daily.failed).toEqual(['core.cleanupAuthRetention']);expect(await ids('login_attempts')).toEqual(['a']);expect(await ids('user_sessions')).toEqual(['s']);expect(await receipts(now)).toEqual([]);
});

it('production remains disabled pending retention approval',async()=>{
  const now=new Date(base.getTime()+10*day),u=await seedUser('sales');await attempt('a');await session('s',u.id);
  expect((await tick(now,env.DB,'production')).daily.failed).toEqual([]);
  expect(await count('SELECT COUNT(*) AS n FROM login_attempts')).toBe(1);expect(await count('SELECT COUNT(*) AS n FROM user_sessions')).toBe(1);expect(await receipts(now)).toEqual([]);
});
