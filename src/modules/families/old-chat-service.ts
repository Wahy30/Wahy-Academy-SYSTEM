import { ApiError } from '../../contracts/api';
import type { JobRunner, PeriodicHook, RouteHandler, HandlerTx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { assignee, phone, queueFamily, text } from './create-ops';
import { resolvePhones } from './import-service';
import { canonicalFamilyId } from './queries';
import { assertImporter, boundedBody, commitStage, conflict, done, importUser, invalid, jobAuth } from '../imports/common';
import { fakeChat, fakeClassifier, FAKE_CHAT_COUNT, OLD_CHAT_BATCH_LIMIT } from '../imports/old-chat-fixtures';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { strayQueryParam } from '../../shared/query-params';
import { REASON_TEXT } from '../../shared/reason-text';
import { assertOwner, ownerId, uploadEnvironment, AI_RESERVE, providerReady, readOldChatConfig, deploymentReady } from '../imports/old-chat-policy';
import { ARCHIVE_LIMIT, archiveKeyValid, CHUNK_LIMIT, digest, uploadChat, type UploadChat } from '../imports/old-chat-upload-format';
import { providerClassifier, classificationSignals, ProviderUnavailable } from '../../integrations/old-chat-classifier';
// The original generated-range endpoint remains local only; uploaded rows have a distinct owner-only path.
function local(env:{APP_ENV:string}){if(env.APP_ENV!=='local')throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');}
const activeStaff="SELECT 1 FROM users WHERE id=?1 AND role<>'teacher' AND active=1 AND deleted_at IS NULL";
interface ChatRow { id:string; external_id:string; batch_id:string; family_id:string|null; job_id:string|null; phone_e164:string|null; parent_name:string|null; raw_text:string|null; ai_category:string|null; priority:string|null; status:string; reason_key:string|null; updated_at:string; created_by:string|null; assignee_id:string; archive_key:string|null; ai_reserved_day:string|null; ai_reserved_neurons:number }
const rowSql='SELECT r.*,b.assignee_id,b.archive_key FROM old_chats r JOIN old_chat_batches b ON b.id=r.batch_id WHERE r.id=?1 AND r.deleted_at IS NULL AND b.deleted_at IS NULL';
async function readRow(db:D1Database,id:string){return db.prepare(rowSql).bind(id).first<ChatRow>();}
function guard(tx:HandlerTx,r:ChatRow){tx.expect('old_chats',r.id,r.updated_at);tx.assert('SELECT 1 FROM old_chats WHERE id=?1 AND status=?2 AND family_id IS ?3 AND deleted_at IS NULL',[r.id,r.status,r.family_id]);}
function failRow(tx:HandlerTx,id:string,at:string,reason:'importer_inactive'|'invalid_fixture'|'job_failed',prev:{status:string;reason_key:string|null}){
  // «قبل» من الصف المقروء — الحدث بيقول من أنهي حالة لفشل ولأي سبب
  tx.run("UPDATE old_chats SET status='failed',reason_key=?2,raw_text=NULL,parent_name=NULL,phone_e164=NULL,updated_at=?3 WHERE id=?1 AND status='pending'",[id,reason,at],{entity:'old_chats',entityId:id,action:'classify_failed',before:{status:prev.status,reason_key:prev.reason_key},after:{status:'failed',reason_key:reason}});
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Existing duplicate lookup includes reserved removed numbers; never reactivate those contacts.
async function assertLiveContact(db:D1Database,tx:HandlerTx,normalized:string){
  const active='SELECT 1 FROM family_contacts WHERE phone_e164=?1 AND deleted_at IS NULL';
  if(!await db.prepare(active).bind(normalized).first())throw conflict();
  tx.assert(active,[normalized]);
}
function fixtureFor(r:ChatRow){
  const i=Number(r.external_id.slice('fake-chat-v1-'.length));
  if(!Number.isSafeInteger(i)||i<0||i>=FAKE_CHAT_COUNT)return null;
  const f=fakeChat(i);
  return r.external_id===f.external_id&&r.raw_text===f.raw_text&&r.parent_name===f.parent_name&&r.phone_e164===phone(f.phone)?f:null;
}
async function batchResult(db:D1Database,id:string){
  const rows=(await db.prepare('SELECT id,external_id,job_id FROM old_chats WHERE batch_id=?1 ORDER BY external_id LIMIT ?2').bind(id,OLD_CHAT_BATCH_LIMIT).all()).results;
  return {id,rows};
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
async function stageChatRows(db:D1Database,tx:HandlerTx,id:string,actor:string,at:string,fixtures:(UploadChat&{external_id:string})[],uploaded:boolean){
  const ids=JSON.stringify(fixtures.map(r=>r.external_id)),overlap='SELECT 1 FROM old_chats WHERE external_id IN (SELECT value FROM json_each(?1))';
  if(await db.prepare(overlap).bind(ids).first())throw conflict();
  tx.assert('SELECT 1 WHERE NOT EXISTS ('+overlap+')',[ids]);
  for(const fixture of fixtures){
    const rowId=ulid(),normalized=phone(fixture.phone),match=await resolvePhones(db,tx,[normalized]);if(match.ambiguous)throw conflict();if(match.family)await assertLiveContact(db,tx,normalized);
    const jobId=tx.enqueueJob('imports.oldChatClassify',{rowId});
    tx.run('INSERT INTO old_chats(id,batch_id,external_id,job_id,family_id,phone_e164,parent_name,raw_text,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?9)',[rowId,id,fixture.external_id,jobId,match.family?.id??null,normalized,fixture.parent_name,fixture.raw_text,at,actor],{entity:'old_chats',entityId:rowId,action:uploaded?'stage_uploaded_chat':'stage_fake_chat'});
  }
}
export const stageOldChats:RouteHandler=async c=>{
  local(c.env);const user=importUser(c.var.auth),body=await boundedBody(c),{start,count}=body;
  if(Object.keys(body).some(k=>!['start','count','assignee_id'].includes(k))||typeof start!=='number'||typeof count!=='number'||!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||start<0||count<1||count>OLD_CHAT_BATCH_LIMIT||start+count>FAKE_CHAT_COUNT)throw invalid('field_invalid_format');
  const db=c.env.DB,tx=c.var.tx,actor='user:'+user,at=new Date().toISOString();
  const uploaded='SELECT 1 FROM old_chat_batches WHERE archive_key IS NOT NULL';
  if(await db.prepare(uploaded).first())throw conflict();tx.assert('SELECT 1 WHERE NOT EXISTS ('+uploaded+')',[]);
  const existing=await db.prepare('SELECT id,created_by,assignee_id FROM old_chat_batches WHERE start_index=?1 AND row_count=?2 AND deleted_at IS NULL').bind(start,count).first<{id:string;created_by:string;assignee_id:string}>();
  if(existing){if(existing.created_by!==actor||existing.assignee_id!==body.assignee_id)throw conflict();return c.json(await batchResult(db,existing.id),200);}
  const owner=await assignee(db,c.var.auth!,body.assignee_id),id=ulid(),fixtures=Array.from({length:count},(_,i)=>fakeChat(start+i));
  assertImporter(tx,user);tx.assert(activeStaff,[owner]);
  tx.run('INSERT INTO old_chat_batches(id,start_index,row_count,assignee_id,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?5)',[id,start,count,owner,at,actor],{entity:'old_chat_batches',entityId:id,action:'stage_fake_batch',after:{start_index:start,row_count:count,assignee_id:owner}});
  await stageChatRows(db,tx,id,actor,at,fixtures,false);
  await commitStage(tx);return c.json(await batchResult(db,id),202);
};
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// File and paste use the same bounded JSON-chunk endpoint. One ordered archive per environment.
export const stageUploadedOldChats:RouteHandler=async c=>{
  const user=ownerId(c.var.auth);uploadEnvironment(c.env);
  const body=await boundedBody(c),{archive_key,start,total,rows,assignee_id}=body;
  if(Object.keys(body).length!==5||!archiveKeyValid(archive_key)||typeof start!=='number'||!Number.isSafeInteger(start)||start<0||typeof total!=='number'||!Number.isSafeInteger(total)||total<1||total>ARCHIVE_LIMIT||!Array.isArray(rows)||!rows.length||rows.length>CHUNK_LIMIT||start+rows.length>total)throw invalid('field_invalid_format');
  const db=c.env.DB,tx=c.var.tx,actor='user:'+user,at=new Date().toISOString(),count=rows.length;
  const fixtures=rows.map((v,i)=>{const r=uploadChat(v);if(!r)throw invalid('field_invalid_format');const normalized=phone(r.phone);
    if(c.env.APP_ENV==='local'&&!/^\+1[2-9]\d{2}55501\d{2}$/.test(normalized))throw invalid('field_invalid_format');
    return {...r,phone:normalized,parent_name:text(r.parent_name,'parent_name',120,true),external_id:'upload-v1-'+String(start+i).padStart(4,'0')};});
  const owner=await assignee(db,c.var.auth!,assignee_id);
  const hash=await digest(fixtures),existing=await db.prepare('SELECT id,archive_key,archive_total,chunk_digest,created_by,assignee_id,row_count FROM old_chat_batches WHERE start_index=?1 AND deleted_at IS NULL').bind(start).first<{id:string;archive_key:string|null;archive_total:number|null;chunk_digest:string|null;created_by:string;assignee_id:string;row_count:number}>();
  if(existing){if(existing.archive_key!==archive_key||existing.archive_total!==total||existing.chunk_digest!==hash||existing.created_by!==actor||existing.assignee_id!==owner||existing.row_count!==count)throw conflict();return c.json(await batchResult(db,existing.id),200);}
  const id=ulid();assertOwner(tx,user);tx.assert(activeStaff,[owner]);
  const compatible='SELECT 1 FROM old_chat_batches WHERE archive_key IS NOT ?1 OR archive_total IS NOT ?2 OR created_by<>?3 OR assignee_id<>?4 OR deleted_at IS NOT NULL';
  const args=[archive_key,total,actor,owner];
  if(await db.prepare(compatible).bind(...args).first())throw conflict();tx.assert('SELECT 1 WHERE NOT EXISTS ('+compatible+')',args);
  const offset='SELECT COALESCE(SUM(row_count),0) AS n FROM old_chat_batches WHERE archive_key=?1';
  if((await db.prepare(offset).bind(archive_key).first<{n:number}>())?.n!==start)throw conflict();
  tx.assert('SELECT 1 WHERE ('+offset.replace(' AS n','')+')=?2',[archive_key,start]);
  tx.run('INSERT INTO old_chat_batches(id,start_index,row_count,assignee_id,created_at,created_by,updated_at,archive_key,archive_total,chunk_digest) VALUES(?1,?2,?3,?4,?5,?6,?5,?7,?8,?9)',[id,start,count,owner,at,actor,archive_key,total,hash],{entity:'old_chat_batches',entityId:id,action:'stage_uploaded_batch',after:{start,count,total}});
  await stageChatRows(db,tx,id,actor,at,fixtures,true);await commitStage(tx);return c.json(await batchResult(db,id),202);
};
export const uploadedOldChatProgress:RouteHandler=async c=>{
  const user=ownerId(c.var.auth);uploadEnvironment(c.env);const db=c.env.DB,actor='user:'+user;
  const header=await db.prepare('SELECT archive_total AS total,assignee_id FROM old_chat_batches WHERE archive_key IS NOT NULL AND created_by=?1 AND deleted_at IS NULL ORDER BY start_index LIMIT 1').bind(actor).first<{total:number;assignee_id:string}>();
  const groups=(await db.prepare('SELECT r.status,COUNT(*) AS n FROM old_chats r JOIN old_chat_batches b ON b.id=r.batch_id WHERE b.archive_key IS NOT NULL AND b.created_by=?1 AND b.deleted_at IS NULL AND r.deleted_at IS NULL GROUP BY r.status').bind(actor).all<{status:string;n:number}>()).results;
  const counts={pending:0,classified:0,converted:0,failed:0,erased:0};for(const g of groups)if(Object.hasOwn(counts,g.status))counts[g.status as keyof typeof counts]=g.n;
  return c.json({total:header?.total??0,assignee_id:header?.assignee_id??null,uploaded:Object.values(counts).reduce((a,b)=>a+b,0),...counts});
};
export const uploadedOldChatReview:RouteHandler=async c=>{
  const q=c.req.queries();
  const stray=strayQueryParam(q,['after']);
  if(stray)throw new ApiError('validation',REASON_TEXT.query_param_unsupported,'query_param_unsupported',stray);
  const user=ownerId(c.var.auth);uploadEnvironment(c.env);const after=q['after']?.[0]??'';
  if(after&&!/^upload-v1-\d{4}$/.test(after))throw invalid('field_invalid_format');
  const rows=(await c.env.DB.prepare('SELECT r.id,r.external_id,r.status,r.ai_category,r.priority,r.family_id,r.reason_key FROM old_chats r JOIN old_chat_batches b ON b.id=r.batch_id WHERE b.archive_key IS NOT NULL AND b.created_by=?1 AND b.deleted_at IS NULL AND r.deleted_at IS NULL AND r.external_id>?2 ORDER BY r.external_id LIMIT 51').bind('user:'+user,after).all<{id:string;external_id:string}>()).results;
  return c.json({rows:rows.slice(0,50),next:rows.length>50?rows[49]!.external_id:null});
};
async function reserved(db:D1Database,day:string){return (await db.prepare('SELECT COALESCE(SUM(ai_reserved_neurons),0) AS n FROM old_chats WHERE ai_reserved_day=?1').bind(day).first<{n:number}>())?.n??0;}
export const classifyOldChat:JobRunner=async(job,ctx)=>{
  const {env,env:{DB:db},tx,now}=ctx,at=now.toISOString(),id=(job.payload as {rowId?:unknown}|null)?.rowId;
  if(typeof id!=='string')throw new Error('invalid old chat job');
  const r=await readRow(db,id);if(!r||r.status!=='pending'||r.job_id!==job.id)return done(0);
  const uploaded=r.archive_key!==null;if(!uploaded)local(env);
  guard(tx,r);const auth=await jobAuth(db,r.created_by);
  if(!auth||auth.principal.kind!=='user'||(uploaded&&auth.principal.role!=='owner')){failRow(tx,id,at,'importer_inactive',r);return done();}
  let result:Awaited<ReturnType<typeof fakeClassifier.classify>>;
  if(!uploaded){
    assertImporter(tx,auth.principal.userId);
    const fixture=fixtureFor(r);if(!fixture){failRow(tx,id,at,'invalid_fixture',r);return done();}
    result=await fakeClassifier.classify(fixture.raw_text);
  }else{
    assertOwner(tx,auth.principal.userId);
    const config=await readOldChatConfig(env),classifier=providerClassifier(env,config);
    if(!classifier)return done(0); // cleanup requeues when deployment/config permits; do not starve other jobs.
    if(!r.raw_text){failRow(tx,id,at,'invalid_fixture',r);return done();}
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // An opt-out row never spends the reserved neuron budget; the classifier also short-circuits it before any model call.
    const optOut=config.provider==='workers_ai'&&classificationSignals(r.raw_text).opt_out;
    if(config.provider==='workers_ai'&&!optOut){
      const day=now.toISOString().slice(0,10),cursor='ai:'+day;
      if(job.cursor!==cursor||r.ai_reserved_day!==day){
        if(await reserved(db,day)+AI_RESERVE>config.daily_neurons)return done(0);
        tx.assert('SELECT 1 WHERE (SELECT COALESCE(SUM(ai_reserved_neurons),0) FROM old_chats WHERE ai_reserved_day=?1)+?2<=?3',[day,AI_RESERVE,config.daily_neurons]);
        tx.run('UPDATE old_chats SET ai_reserved_day=?2,ai_reserved_neurons=CASE WHEN ai_reserved_day=?2 THEN ai_reserved_neurons+?3 ELSE ?3 END,updated_at=?4 WHERE id=?1 AND status=\'pending\'',[id,day,AI_RESERVE,at],{entity:'old_chats',entityId:id,action:'reserve_ai_budget',before:{status:r.status,ai_reserved_day:r.ai_reserved_day,ai_reserved_neurons:r.ai_reserved_neurons},after:{status:'pending',ai_reserved_day:day,ai_reserved_neurons:AI_RESERVE}});
        return {cursor,done:false,processed:0};
      }
      // A day rollover or lowered budget stops already-reserved work; a requeue makes a new reservation.
      if(await reserved(db,day)>config.daily_neurons)return done(0);
    }
    if(optOut)result={category:'opt_out',priority:'cold'};
    else try{result=await classifier.classify(r.raw_text);}catch(e){if(e instanceof ProviderUnavailable)return done(0);throw e;}
  }
  tx.run("UPDATE old_chats SET status='classified',ai_category=?2,priority=?3,updated_at=?4 WHERE id=?1 AND status='pending'",[id,result.category,result.priority,at],{entity:'old_chats',entityId:id,action:uploaded?'classify_uploaded_chat':'classify_fake_chat',before:{status:r.status,ai_category:r.ai_category,priority:r.priority},after:{status:'classified',ai_category:result.category,priority:result.priority}});
  return done();
};
async function convertChat(c:Parameters<RouteHandler>[0],uploaded:boolean){
  if(uploaded)uploadEnvironment(c.env);else local(c.env);
  const user=uploaded?ownerId(c.var.auth):importUser(c.var.auth),body=await boundedBody(c);if(Object.keys(body).length)throw invalid('field_invalid_format');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const id=c.req.param('id');if(!id)throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const db=c.env.DB,tx=c.var.tx,now=new Date(),r=await readRow(db,id);
  if(!r||r.created_by!=='user:'+user||(r.archive_key!==null)!==uploaded)throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if(r.status==='converted'&&r.family_id)return c.json({id:r.id,family_id:r.family_id,status:'converted'});
  // Explicit staff review only; no inferred qualification, opt-out override or automatic CRM priority changes.
  if(r.status!=='classified'||!['schedule_interest','price_question'].includes(r.ai_category??'')||!r.phone_e164||!r.parent_name)throw conflict();
  if(uploaded){
    if(!r.raw_text||classificationSignals(r.raw_text).opt_out)throw conflict();assertOwner(tx,user);
  }else{
    const fixture=fixtureFor(r);if(!fixture)throw conflict();
    const expected=await fakeClassifier.classify(fixture.raw_text);if(expected.category!==r.ai_category||expected.priority!==r.priority)throw conflict();
    assertImporter(tx,user);
  }
  guard(tx,r);
  const normalized=phone(r.phone_e164),match=await resolvePhones(db,tx,[normalized]);
  if(match.ambiguous||(r.family_id&&(!match.family||await canonicalFamilyId(db,r.family_id)!==match.family.id)))throw conflict();
  let familyId:string;
  if(match.family){await assertLiveContact(db,tx,normalized);const f=match.family;if(!f.source_key||!f.next_step||!f.next_step_at||!f.assignee_id||f.contact_opt_out)throw conflict();tx.expect('families',f.id,f.updated_at);tx.assert(activeStaff,[f.assignee_id]);familyId=f.id;}
  else{tx.assert(activeStaff,[r.assignee_id]);familyId=await queueFamily({db,tx,auth:c.var.auth!,now},{contacts:[{phone:normalized}],source_key:'old_chat',next_step:'Review historical conversation',next_step_at:now.toISOString(),assignee_id:r.assignee_id,parent_name:r.parent_name});}
  tx.run("UPDATE old_chats SET status='converted',family_id=?2,updated_at=?3 WHERE id=?1 AND status='classified'",[r.id,familyId,now.toISOString()],{entity:'old_chats',entityId:r.id,action:uploaded?'convert_uploaded_chat':'convert_fake_chat',before:{status:r.status,family_id:r.family_id},after:{status:'converted',family_id:familyId}});
  await commitStage(tx);return c.json({id:r.id,family_id:familyId,status:'converted'});
}
export const convertOldChat:RouteHandler=c=>convertChat(c,false);
export const convertUploadedOldChat:RouteHandler=c=>convertChat(c,true);
export const oldChatStatus:RouteHandler=async c=>{
  local(c.env);const user=importUser(c.var.auth),row=await c.env.DB.prepare('SELECT id,external_id,status,ai_category,priority,family_id,reason_key FROM old_chats WHERE id=?1 AND created_by=?2 AND deleted_at IS NULL AND external_id LIKE \'fake-chat-v1-%\'').bind(c.req.param('id'),'user:'+user).first();
  if(!row)throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');return c.json(row);
};
export const oldChatCleanup:PeriodicHook=async({env,tx,now})=>{
  if(env.APP_ENV!=='local'&&!deploymentReady(env))return;
  const rows=(await env.DB.prepare("SELECT r.id,r.updated_at,r.reason_key FROM old_chats r JOIN jobs j ON j.id=r.job_id WHERE r.status='pending' AND j.status='failed' AND r.deleted_at IS NULL ORDER BY r.created_at,r.id LIMIT 10").all<{id:string;updated_at:string;reason_key:string|null}>()).results;
  for(const r of rows){tx.expect('old_chats',r.id,r.updated_at);tx.assert("SELECT 1 FROM old_chats r JOIN jobs j ON j.id=r.job_id WHERE r.id=?1 AND r.status='pending' AND j.status='failed'",[r.id]);failRow(tx,r.id,now.toISOString(),'job_failed',{status:'pending',reason_key:r.reason_key});}
  const config=await readOldChatConfig(env),day=now.toISOString().slice(0,10);
  if(!providerReady(env,config)||config.provider==='workers_ai'&&await reserved(env.DB,day)+AI_RESERVE>config.daily_neurons)return;
  // A quota/config pause finishes its old job without touching the row. Requeue at most ten, no raw payload.
  const deferred=(await env.DB.prepare("SELECT r.id,r.job_id,r.updated_at FROM old_chats r JOIN old_chat_batches b ON b.id=r.batch_id JOIN jobs j ON j.id=r.job_id WHERE b.archive_key IS NOT NULL AND r.status='pending' AND j.status='done' AND r.deleted_at IS NULL AND b.deleted_at IS NULL AND (?1=0 OR r.ai_reserved_day IS NULL OR r.ai_reserved_day<>?2) ORDER BY r.created_at,r.id LIMIT 10").bind(config.provider==='workers_ai'?1:0,day).all<{id:string;job_id:string;updated_at:string}>()).results;
  for(const r of deferred){
    tx.expect('old_chats',r.id,r.updated_at);tx.assert("SELECT 1 FROM old_chats WHERE id=?1 AND job_id=?2 AND status='pending'",[r.id,r.job_id]);
    const job=tx.enqueueJob('imports.oldChatClassify',{rowId:r.id});tx.run("UPDATE old_chats SET job_id=?2,updated_at=?3 WHERE id=?1 AND status='pending'",[r.id,job,now.toISOString()],{entity:'old_chats',entityId:r.id,action:'resume_classification',before:{status:'pending',job_id:r.job_id},after:{status:'pending',job_id:job}});
  }
};
