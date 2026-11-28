// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import type { DailyHook } from '../../contracts/module';
import { TxImpl } from '../../worker/tx';
import { RATE_LIMIT } from './auth';

// Pilot retention only; elapsed UTC days, not a change to session TTL or the rate limiter.
export const LOGIN_ATTEMPT_RETENTION_DAYS=30, SESSION_RETENTION_DAYS=30;
export const AUTH_RETENTION_BATCH_PER_TABLE=50; // at most 100 total deletes per daily tick
const DAY_MS=86400000;
const RECEIPT="SELECT 1 FROM audit_log WHERE entity='auth_retention' AND entity_id=?1 AND action='cleanup'";
const canonical=(column:string)=>`strftime('%Y-%m-%dT%H:%M:%fZ',${column})=${column}`;
const attempts=`updated_at<?1 AND ${canonical('updated_at')} AND first_fail_at<?1 AND first_fail_at<=?2 AND ${canonical('first_fail_at')} AND (locked_until IS NULL OR (locked_until<=?3 AND ${canonical('locked_until')}))`;
const sessions=`expires_at<?1 AND ${canonical('expires_at')} AND (deleted_at IS NULL OR (deleted_at<?1 AND ${canonical('deleted_at')})) AND updated_at<?1 AND ${canonical('updated_at')}`;

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Existing daily hook owns the transaction; replay of the same scheduled instant must not drain another batch.
export const cleanupAuthRetention:DailyHook=async({env,tx,now})=>{
  // TODO(owner): approve retention/holds and staging costs before enabling on production.
  if(env.APP_ENV!=='local'&&env.APP_ENV!=='staging')return;
  if(!(tx instanceof TxImpl))throw Error('auth retention requires runtime transaction');
  const at=now.toISOString(),cutoff=(days:number)=>new Date(now.getTime()-days*DAY_MS).toISOString();
  const attemptArgs=[cutoff(LOGIN_ATTEMPT_RETENTION_DAYS),new Date(now.getTime()-RATE_LIMIT.windowMs).toISOString(),at],sessionArgs=[cutoff(SESSION_RETENTION_DAYS)];
  if(await env.DB.prepare(RECEIPT).bind(at).first())return;
  const select=async(table:'login_attempts'|'user_sessions',where:string,args:string[],order:string)=>
    (await env.DB.prepare(`SELECT id FROM ${table} WHERE ${where} ORDER BY ${order} LIMIT ?${args.length+1}`).bind(...args,AUTH_RETENTION_BATCH_PER_TABLE).all<{id:string}>()).results.map(r=>r.id);
  const loginIds=await select('login_attempts',attempts,attemptArgs,'updated_at,id'),sessionIds=await select('user_sessions',sessions,sessionArgs,'expires_at,rowid');
  tx.assert('SELECT 1 WHERE NOT EXISTS ('+RECEIPT+')',[at]);
  // Recheck eligibility in the same atomic batch. Any missing, renewed, locked or changed-to-ineligible candidate aborts both deletes and the receipt.
  const stage=(table:'login_attempts'|'user_sessions',where:string,args:string[],ids:string[])=>{
    const predicate=`(${where}) AND id IN (SELECT value FROM json_each(?${args.length+1}))`,params=[...args,JSON.stringify(ids)];
    tx.assert(`SELECT 1 WHERE (SELECT COUNT(*) FROM ${table} WHERE ${predicate})=?${params.length+1}`,[...params,ids.length]);
    return {sql:`DELETE FROM ${table} WHERE ${predicate}`,params};
  };
  const writes=[stage('login_attempts',attempts,attemptArgs,loginIds),stage('user_sessions',sessions,sessionArgs,sessionIds)];
  tx.stageAuthRetention(writes,{login_attempts_deleted:loginIds.length,user_sessions_deleted:sessionIds.length});
};
