import { ApiError } from '../../contracts/api';
import type { JobRunner, PeriodicHook, RouteHandler, HandlerTx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { assignee, phone, queueFamily } from './create-ops';
import { resolvePhones } from './import-service';
import { canonicalFamilyId } from './queries';
import { assertImporter, boundedBody, commitStage, conflict, done, importUser, invalid, jobAuth } from '../imports/common';
import { fakeChat, fakeClassifier, FAKE_CHAT_COUNT, OLD_CHAT_BATCH_LIMIT } from '../imports/old-chat-fixtures';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Only local generated ranges are accepted. No arbitrary text, external AI, remote import or messaging.
function local(env:{APP_ENV:string}){if(env.APP_ENV!=='local')throw new ApiError('forbidden','synthetic old chats are local only');}
const activeStaff="SELECT 1 FROM users WHERE id=?1 AND role<>'teacher' AND active=1 AND deleted_at IS NULL";
interface ChatRow { id:string; external_id:string; batch_id:string; family_id:string|null; job_id:string|null; phone_e164:string|null; parent_name:string|null; raw_text:string|null; ai_category:string|null; priority:string|null; status:string; updated_at:string; created_by:string|null; assignee_id:string }
const rowSql='SELECT r.*,b.assignee_id FROM old_chats r JOIN old_chat_batches b ON b.id=r.batch_id WHERE r.id=?1 AND r.deleted_at IS NULL AND b.deleted_at IS NULL';
async function readRow(db:D1Database,id:string){return db.prepare(rowSql).bind(id).first<ChatRow>();}
function guard(tx:HandlerTx,r:ChatRow){tx.expect('old_chats',r.id,r.updated_at);tx.assert('SELECT 1 FROM old_chats WHERE id=?1 AND status=?2 AND family_id IS ?3 AND deleted_at IS NULL',[r.id,r.status,r.family_id]);}
function failRow(tx:HandlerTx,id:string,at:string,reason:'importer_inactive'|'invalid_fixture'|'job_failed'){
  tx.run("UPDATE old_chats SET status='failed',reason_key=?2,raw_text=NULL,parent_name=NULL,phone_e164=NULL,updated_at=?3 WHERE id=?1 AND status='pending'",[id,reason,at],{entity:'old_chats',entityId:id,action:'classify_failed',after:{reason_key:reason}});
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
export const stageOldChats:RouteHandler=async c=>{
  local(c.env);const user=importUser(c.var.auth),body=await boundedBody(c),{start,count}=body;
  if(Object.keys(body).some(k=>!['start','count','assignee_id'].includes(k))||typeof start!=='number'||typeof count!=='number'||!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||start<0||count<1||count>OLD_CHAT_BATCH_LIMIT||start+count>FAKE_CHAT_COUNT)throw invalid();
  const db=c.env.DB,tx=c.var.tx,actor='user:'+user,at=new Date().toISOString();
  const existing=await db.prepare('SELECT id,created_by,assignee_id FROM old_chat_batches WHERE start_index=?1 AND row_count=?2 AND deleted_at IS NULL').bind(start,count).first<{id:string;created_by:string;assignee_id:string}>();
  if(existing){if(existing.created_by!==actor||existing.assignee_id!==body.assignee_id)throw conflict();return c.json(await batchResult(db,existing.id),200);}
  const owner=await assignee(db,c.var.auth!,body.assignee_id),id=ulid(),fixtures=Array.from({length:count},(_,i)=>fakeChat(start+i));
  assertImporter(tx,user);tx.assert(activeStaff,[owner]);
  const ids=JSON.stringify(fixtures.map(r=>r.external_id)),overlap='SELECT 1 FROM old_chats WHERE external_id IN (SELECT value FROM json_each(?1))';
  if(await db.prepare(overlap).bind(ids).first())throw conflict();
  tx.assert('SELECT 1 WHERE NOT EXISTS ('+overlap+')',[ids]);
  tx.run('INSERT INTO old_chat_batches(id,start_index,row_count,assignee_id,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?5)',[id,start,count,owner,at,actor],{entity:'old_chat_batches',entityId:id,action:'stage_fake_batch'});
  for(const fixture of fixtures){
    const rowId=ulid(),normalized=phone(fixture.phone),match=await resolvePhones(db,tx,[normalized]);if(match.ambiguous)throw conflict();if(match.family)await assertLiveContact(db,tx,normalized);
    const jobId=tx.enqueueJob('imports.oldChatClassify',{rowId});
    tx.run('INSERT INTO old_chats(id,batch_id,external_id,job_id,family_id,phone_e164,parent_name,raw_text,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?9)',[rowId,id,fixture.external_id,jobId,match.family?.id??null,normalized,fixture.parent_name,fixture.raw_text,at,actor],{entity:'old_chats',entityId:rowId,action:'stage_fake_chat'});
  }
  await commitStage(tx);return c.json(await batchResult(db,id),202);
};
export const classifyOldChat:JobRunner=async(job,ctx)=>{
  local(ctx.env);const {env:{DB:db},tx,now}=ctx,at=now.toISOString(),id=(job.payload as {rowId?:unknown}|null)?.rowId;
  if(typeof id!=='string')throw new Error('invalid old chat job');
  const r=await readRow(db,id);if(!r||r.status!=='pending'||r.job_id!==job.id)return done(0);
  guard(tx,r);const auth=await jobAuth(db,r.created_by);
  if(!auth||auth.principal.kind!=='user'){failRow(tx,id,at,'importer_inactive');return done();}
  assertImporter(tx,auth.principal.userId);
  const fixture=fixtureFor(r);if(!fixture){failRow(tx,id,at,'invalid_fixture');return done();}
  const result=await fakeClassifier.classify(fixture.raw_text);
  tx.run("UPDATE old_chats SET status='classified',ai_category=?2,priority=?3,updated_at=?4 WHERE id=?1 AND status='pending'",[id,result.category,result.priority,at],{entity:'old_chats',entityId:id,action:'classify_fake_chat',after:{ai_category:result.category,priority:result.priority}});
  return done();
};
export const convertOldChat:RouteHandler=async c=>{
  local(c.env);const user=importUser(c.var.auth),body=await boundedBody(c);if(Object.keys(body).length)throw invalid();
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const id=c.req.param('id');if(!id)throw new ApiError('not_found','old chat not found');
  const db=c.env.DB,tx=c.var.tx,now=new Date(),r=await readRow(db,id);
  if(!r||r.created_by!=='user:'+user)throw new ApiError('not_found','old chat not found');
  if(r.status==='converted'&&r.family_id)return c.json({id:r.id,family_id:r.family_id,status:'converted'});
  // Explicit staff review only; no inferred qualification, opt-out override or automatic CRM priority changes.
  if(r.status!=='classified'||!['schedule_interest','price_question'].includes(r.ai_category??'')||!r.phone_e164||!r.parent_name)throw conflict();
  const fixture=fixtureFor(r);if(!fixture)throw conflict();
  const expected=await fakeClassifier.classify(fixture.raw_text);if(expected.category!==r.ai_category||expected.priority!==r.priority)throw conflict();
  assertImporter(tx,user);guard(tx,r);
  const normalized=phone(r.phone_e164),match=await resolvePhones(db,tx,[normalized]);
  if(match.ambiguous||(r.family_id&&(!match.family||await canonicalFamilyId(db,r.family_id)!==match.family.id)))throw conflict();
  let familyId:string;
  if(match.family){await assertLiveContact(db,tx,normalized);const f=match.family;if(!f.source_key||!f.next_step||!f.next_step_at||!f.assignee_id||f.contact_opt_out)throw conflict();tx.expect('families',f.id,f.updated_at);tx.assert(activeStaff,[f.assignee_id]);familyId=f.id;}
  else{tx.assert(activeStaff,[r.assignee_id]);familyId=await queueFamily({db,tx,auth:c.var.auth!,now},{contacts:[{phone:normalized}],source_key:'old_chat',next_step:'Review historical conversation',next_step_at:now.toISOString(),assignee_id:r.assignee_id,parent_name:r.parent_name});}
  tx.run("UPDATE old_chats SET status='converted',family_id=?2,updated_at=?3 WHERE id=?1 AND status='classified'",[r.id,familyId,now.toISOString()],{entity:'old_chats',entityId:r.id,action:'convert_fake_chat',after:{family_id:familyId}});
  await commitStage(tx);return c.json({id:r.id,family_id:familyId,status:'converted'});
};
export const oldChatStatus:RouteHandler=async c=>{
  local(c.env);const user=importUser(c.var.auth),row=await c.env.DB.prepare('SELECT id,external_id,status,ai_category,priority,family_id,reason_key FROM old_chats WHERE id=?1 AND created_by=?2 AND deleted_at IS NULL').bind(c.req.param('id'),'user:'+user).first();
  if(!row)throw new ApiError('not_found','old chat not found');return c.json(row);
};
export const oldChatCleanup:PeriodicHook=async({env,tx,now})=>{
  if(env.APP_ENV!=='local')return;
  const rows=(await env.DB.prepare("SELECT r.id,r.updated_at FROM old_chats r JOIN jobs j ON j.id=r.job_id WHERE r.status='pending' AND j.status='failed' AND r.deleted_at IS NULL ORDER BY r.created_at,r.id LIMIT 10").all<{id:string;updated_at:string}>()).results;
  for(const r of rows){tx.expect('old_chats',r.id,r.updated_at);tx.assert("SELECT 1 FROM old_chats r JOIN jobs j ON j.id=r.job_id WHERE r.id=?1 AND r.status='pending' AND j.status='failed'",[r.id]);failRow(tx,r.id,now.toISOString(),'job_failed');}
};
