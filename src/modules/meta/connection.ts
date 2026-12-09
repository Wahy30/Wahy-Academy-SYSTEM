// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Owner-only write-only credentials. No provider I/O inside an HTTP request.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { validMetaSpendPeriod, type ConnectionStatus, type PullStatus, type MetaConnectionStatus, type MetaSpendPeriod } from '../../contracts/meta-connection';
import type { HandlerCtx, HandlerTx, JobRecord, JobBatchResult } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { ulid } from '../../shared/ulid';
import { cairoToday, addDays } from '../../shared/time';
import { ACTIVE_USER_WITH_ROLE_SQL, getUserRef } from '../core/queries';
import { hasMetaBillingAccount } from '../billing/queries';
import { integrationKeyAvailable, openIntegrationValue, sealIntegrationValue } from '../../integrations/credential-crypto';
import { MetaGraphError, graphMetaClient, metaLivePullReady, metaLiveReadReady, metaMappingFingerprint, validMetaCredential, type MetaCredential, type MetaCredentialClientFactory } from '../../integrations/meta-graph';
import type { Ctx } from './service';
import type { MetaPullConfig } from './daily-pull';
export const META_CONNECTION_JOB='meta.testConnection';
const ID='meta',TABLE='integration_credentials';
type Stored={revision:string;account_ciphertext:string;token_ciphertext:string|null;test_job_id:string|null};
type TestJob={status:string;cursor:string|null};
const unavailable=():never=>{throw new ApiError('internal',REASON_TEXT.meta_connection_unavailable, 'meta_connection_unavailable');};
const invalid=():never=>{throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'credentials');};
const conflict=():never=>{throw new ApiError('conflict','meta connection changed or unavailable', 'record_changed');};
const read=(db:D1Database)=>db.prepare('SELECT revision,account_ciphertext,token_ciphertext,test_job_id FROM integration_credentials WHERE id=?1').bind(ID).first<Stored>();
const readTest=async(env:Env,s:Stored)=>s.test_job_id?env.DB.prepare("SELECT status,cursor FROM jobs WHERE id=?1 AND type=?2 AND deleted_at IS NULL AND json_extract(payload_json,'$.revision')=?3 AND json_extract(payload_json,'$.mapping_fingerprint')=?4").bind(s.test_job_id,META_CONNECTION_JOB,s.revision,await metaMappingFingerprint(env)).first<TestJob>():null;
const tested=(j:TestJob|null)=>j?.status==='done'&&j.cursor==='connected';
const readAllowed=(env:Env)=>env.APP_ENV==='local'||metaLiveReadReady(env);
const pullAllowed=(env:Env)=>env.APP_ENV==='local'||metaLivePullReady(env);
async function owner(ctx:Ctx,write=false){
  const p=ctx.auth.principal;if(ctx.auth.permission!=='settings.manage'||ctx.auth.scope!=='all'||p.kind!=='user'||p.role!=='owner'||ctx.tx.actor!=='user:'+p.userId)throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const user=await getUserRef(ctx.db,p.userId);if(!user?.active||user.role!=='owner')throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  if(write)ctx.tx.assert(ACTIVE_USER_WITH_ROLE_SQL,[p.userId,'owner']);
}
function guard(tx:HandlerTx,s:Stored|null){
  if(!s){tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM integration_credentials WHERE id=?1)',[ID]);return;}
  tx.assert('SELECT 1 FROM integration_credentials WHERE id=?1 AND revision=?2 AND test_job_id IS ?3',[ID,s.revision,s.test_job_id]);
}
const audit=(action:string,configured:boolean)=>({entity:TABLE,entityId:ID,action,after:{configured}});
async function credential(env:Env,s:Stored):Promise<MetaCredential>{
  if(!s.token_ciphertext)throw Error('meta connection unavailable');
  const result={account_id:await openIntegrationValue(env,ID,'account',s.account_ciphertext),access_token:await openIntegrationValue(env,ID,'token:'+s.revision,s.token_ciphertext)};
  if(!validMetaCredential(result))throw Error('meta connection unavailable');return result;
}
function client(env:Env,c:MetaCredential,s:Stored,fake?:MetaCredentialClientFactory){
  if(env.APP_ENV==='local')return fake?.(c)??null;
  return metaLiveReadReady(env)?graphMetaClient(env,c,async()=>{const latest=await read(env.DB);return !!latest?.token_ciphertext&&latest.revision===s.revision&&latest.test_job_id===s.test_job_id;}):null;
}
export async function connectionStatus(ctx:Ctx,env:Env):Promise<MetaConnectionStatus>{
  await owner(ctx);const s=await read(ctx.db);
  if(!s?.token_ciphertext)return {configured:false,connection_status:'not_configured',pull_status:'not configured'};
  let connection_status:ConnectionStatus='untested',pull_status:PullStatus='awaiting connection';
  if(!integrationKeyAvailable(env))connection_status='key_unavailable';
  else if(!readAllowed(env))connection_status='deployment_pending';
  else{const t=await readTest(env,s);if(tested(t))connection_status='connected';else if(t?.status==='queued'||t?.status==='running')connection_status='testing';else if(t?.cursor==='deployment pending')connection_status='deployment_pending';else if(t)connection_status='failed';}
  if(await hasMetaBillingAccount(ctx.db,'USD'))pull_status='blocked: accounting cutover';
  else if(!pullAllowed(env))pull_status='deployment pending';
  else if(connection_status==='connected'){
    pull_status='ready';const last=await ctx.db.prepare("SELECT status,cursor FROM jobs WHERE type='meta.pullDailySpend' AND deleted_at IS NULL AND json_extract(payload_json,'$.revision')=?1 ORDER BY created_at DESC,id DESC LIMIT 1").bind(s.revision).first<TestJob>();
    if(last?.status==='queued'||last?.status==='running'||last?.status==='failed')pull_status=last.status;
    else if(last?.cursor==='observed'||last?.cursor==='missing')pull_status=last.cursor;
  }
  return {configured:true,connection_status,pull_status};
}
export async function saveConnection(ctx:Ctx,env:Env,input:unknown){
  await owner(ctx,true);if(!validMetaCredential(input))return invalid();if(!integrationKeyAvailable(env))return unavailable();
  const old=await read(ctx.db),revision=ulid();let accountCipher:string,tokenCipher:string;
  try{
    if(old){if(await openIntegrationValue(env,ID,'account',old.account_ciphertext)!==input.account_id)return conflict();accountCipher=old.account_ciphertext;}
    else accountCipher=await sealIntegrationValue(env,ID,'account',input.account_id);
    tokenCipher=await sealIntegrationValue(env,ID,'token:'+revision,input.access_token);
  }catch(e){if(e instanceof ApiError)throw e;return unavailable();}
  guard(ctx.tx,old);
  if(old)ctx.tx.run('UPDATE integration_credentials SET revision=?2,token_ciphertext=?3,test_job_id=NULL,updated_at=?4 WHERE id=?1',[ID,revision,tokenCipher,ctx.now.toISOString()],audit('replace',true));
  else ctx.tx.run('INSERT INTO integration_credentials(id,revision,account_ciphertext,token_ciphertext,updated_at) VALUES(?1,?2,?3,?4,?5)',[ID,revision,accountCipher,tokenCipher,ctx.now.toISOString()],audit('connect',true));
  await ctx.tx.commit();return {configured:true};
}
export async function disconnectConnection(ctx:Ctx){
  await owner(ctx,true);const s=await read(ctx.db);if(!s?.token_ciphertext)return {configured:false};
  guard(ctx.tx,s);ctx.tx.run('UPDATE integration_credentials SET revision=?2,token_ciphertext=NULL,test_job_id=NULL,updated_at=?3 WHERE id=?1',[ID,ulid(),ctx.now.toISOString()],audit('disconnect',false));
  await ctx.tx.commit();return {configured:false};
}
export async function queueConnectionTest(ctx:Ctx,env:Env){
  await owner(ctx,true);const s=await read(ctx.db);if(!s?.token_ciphertext||!readAllowed(env)||!integrationKeyAvailable(env))return conflict();
  const prior=await readTest(env,s);if(prior?.status==='queued'||prior?.status==='running')return {configured:true,connection_status:'testing'};
  guard(ctx.tx,s);const job=ctx.tx.enqueueJob(META_CONNECTION_JOB,{revision:s.revision,mapping_fingerprint:await metaMappingFingerprint(env)});
  ctx.tx.run('UPDATE integration_credentials SET test_job_id=?2,updated_at=?3 WHERE id=?1',[ID,job,ctx.now.toISOString()],audit('test_connection',true));
  await ctx.tx.commit();return {configured:true,connection_status:'testing'};
}
export async function runConnectionTest(job:JobRecord,ctx:HandlerCtx,fake?:MetaCredentialClientFactory):Promise<JobBatchResult>{
  const p=job.payload as {revision?:unknown;mapping_fingerprint?:unknown}|null;
  if(job.type!==META_CONNECTION_JOB||ctx.tx.actor!=='job:'+META_CONNECTION_JOB||job.cursor!==null||typeof p?.revision!=='string')throw Error('invalid meta connection job');
  let stage = 'load_credentials';
  try{
    const s=await read(ctx.env.DB);if(!s?.token_ciphertext||s.revision!==p.revision||s.test_job_id!==job.id)return {cursor:'superseded',done:true};
    stage = 'deployment_config';
    if(!readAllowed(ctx.env)||p.mapping_fingerprint!==await metaMappingFingerprint(ctx.env))return {cursor:'deployment pending',done:true};
    stage = 'decrypt_credentials';
    const savedCredential = await credential(ctx.env,s);
    stage = 'initialize_client';
    const c=client(ctx.env,savedCredential,s,fake);if(!c)return {cursor:'deployment pending',done:true};
    stage = 'recheck_credentials';
    const latest=await read(ctx.env.DB);if(latest?.revision!==s.revision||latest.test_job_id!==job.id
||!latest.token_ciphertext)return {cursor:'superseded',done:true};
    stage = 'test_client';
    guard(ctx.tx,s);
    const day = c.latestCompletedDay
      ? await c.latestCompletedDay(ctx.now)
      : addDays(cairoToday(ctx.now), -1);
    await c.testConnection(day);
    return {cursor:'connected',done:true};
  } catch (error) {
    if (ctx.env.APP_ENV === 'local') throw Error('meta connection test failed');
    const detail = error instanceof MetaGraphError ? error.message : stage;
    throw Error('meta connection test failed: ' + detail);
  }
}
// The runtime owns commit; no credential in a job payload. Recheck the same revision and test receipt before financial writes.
export async function storedPullConfig(ctx:Pick<HandlerCtx,'env'>,fake?:MetaCredentialClientFactory):Promise<MetaPullConfig|undefined>{
  if (!pullAllowed(ctx.env)) return undefined;
  const verified = await verifiedConnection(ctx.env, fake);
  if (!verified) return undefined;
  const {stored, connectedClient, testJobId} = verified;
  return {account:'usd',client:connectedClient,revision:stored.revision,testJobId,
    mappingFingerprint:await metaMappingFingerprint(ctx.env)};
}

async function verifiedConnection(env: Env, fake?: MetaCredentialClientFactory) {
  try {
    if (!readAllowed(env)) return undefined;
    const stored = await read(env.DB);
    if (!stored?.token_ciphertext || !stored.test_job_id || !tested(await readTest(env,stored))) return undefined;
    const connectedClient = client(env, await credential(env,stored), stored, fake);
    return connectedClient ? {stored, connectedClient, testJobId: stored.test_job_id} : undefined;
  }catch{throw Error('meta credential unavailable');}
}
export async function syncStatus(ctx: Ctx, env: Env) {
  const status = await connectionStatus(ctx, env);
  const {results: days} = await ctx.db.prepare(
    "SELECT date, spend FROM ad_spend_daily WHERE account='usd' AND created_by='job:meta.pullDailySpend' AND deleted_at IS NULL ORDER BY date DESC LIMIT 30",
  ).all<{date: string; spend: number}>();
  return { ...status, days };
}

export async function spendSnapshot(ctx: Ctx, env: Env) {
  await owner(ctx);
  if (await hasMetaBillingAccount(ctx.db, 'USD')) return conflict();
  const config = await storedPullConfig({env});
  const client = config?.client;
  if (!client?.latestCompletedDay) return conflict();

  const date = addDays(await client.latestCompletedDay(ctx.now), 1);
  const spend = await client.fetchDailySpend('usd', date);
  return { date, requested_at: ctx.now.toISOString(), spend: spend?.amount_minor ?? null };
}

export async function spendPeriod(ctx: Ctx, env: Env, from: string, to: string): Promise<MetaSpendPeriod> {
  await owner(ctx);
  if (!validMetaSpendPeriod(from, to)) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'period');
  const verified = await verifiedConnection(env);
  const client = verified?.connectedClient;
  if (!client?.latestCompletedDay || !client.fetchSpendPeriod) return conflict();

  const account_today = addDays(await client.latestCompletedDay(ctx.now), 1);
  // Cairo can enter a new day before the linked account does.
  const endsOnCairoToday = to === cairoToday(ctx.now);
  const reportEnd = endsOnCairoToday && to > account_today ? account_today : to;
  if (reportEnd > account_today || from > reportEnd) {
    throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'period');
  }
  const observed = await client.fetchSpendPeriod(from, reportEnd);
  const spendByDate = new Map(observed.map(day => [day.date, day.spend]));
  const sum = Number(observed.reduce((total, day) => total + BigInt(day.spend), 0n));
  if (!Number.isSafeInteger(sum)) return unavailable();
  const days: MetaSpendPeriod['days'] = [];
  for (let date = from; date <= reportEnd; date = addDays(date, 1)) {
    days.push({date, spend: spendByDate.get(date) ?? null});
  }
  return {from, to: reportEnd, requested_to: to, account_today, requested_at: ctx.now.toISOString(), total_minor: observed.length ? sum : null, days};
}

export const STORED_PULL_FENCE="SELECT 1 FROM integration_credentials c JOIN jobs j ON j.id=c.test_job_id WHERE c.id='meta' AND c.revision=?1 AND c.test_job_id=?2 AND c.token_ciphertext IS NOT NULL AND j.type='meta.testConnection' AND j.status='done' AND j.cursor='connected' AND j.deleted_at IS NULL AND json_extract(j.payload_json,'$.revision')=c.revision AND json_extract(j.payload_json,'$.mapping_fingerprint')=?3";
