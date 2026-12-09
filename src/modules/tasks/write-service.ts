// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { ApiError, type Authorization } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { Tx } from '../../contracts/module';
import { effectiveScope } from '../../contracts/effective-grants';
import { TASK_SCOPES, TASK_TYPE_KEYS, type Role, type TaskScope, type TaskTypeKey } from '../../contracts/types';
import { sha256Hex } from '../../shared/crypto';
import { isUlid, ulid } from '../../shared/ulid';
import { ACTIVE_USER_WITH_ROLE_SQL, getUserRef } from '../core/queries';
import { effectiveGrants, readOverrides } from '../core/role-permissions';
import { canReceiveTasks } from '../../contracts/task-assignee';
import { CONTACT_TASK_TYPES } from './keys';
import { CONTACTABLE_FAMILY_SQL, OPEN_FAMILY_SQL, NO_OPEN_FAMILY_FOLLOWUP_SQL, createTask, completeOpenTasks } from './service';
import { getTaskRow, taskWriteFence, OPERATIONAL_TYPES, type TaskReadRow } from './queries';

export interface WriteCtx { db:D1Database; tx:Tx; auth:Authorization; now:Date }
type Input=Record<string,unknown>;
type Receipt={task_id:string;request_hash:string;created_by:string};
type Ack={task_id:string};
type Operation='create'|'assign'|'complete'|'reschedule';
type RequestIdentity={key:string;hash:string};

const invalid=():never=>{throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format');};
const denied=():never=>{throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');};
const conflict=():never=>{throw new ApiError('conflict','task changed or request conflicts', 'record_changed');};
const missing=():never=>{throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NO_RECEIPT='SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM task_write_requests WHERE key_hash=?1)';

const keys=(v:Input,allowed:readonly string[])=>{
  if(Object.keys(v).length!==allowed.length||Object.keys(v).some(k=>!allowed.includes(k)))return invalid();
};
function taskId(v:unknown):string{if(!isUlid(v))return invalid();return v;}
function userId(v:unknown):string{if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v))return invalid();return v;}
function instant(v:unknown):string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v||v<'1001-01-01'||v>'9998-12-31T23:59:59.999Z')return invalid();
  return v;
}
function version(v:unknown):number{
  if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1)return invalid();return v;
}
function knownType(v:string):v is TaskTypeKey{return (TASK_TYPE_KEYS as readonly string[]).includes(v);}

type Actor={userId:string;role:Role};
type Guard=()=>Promise<Actor>;
/** المالك/الإدارة بصلاحية كتابة كاملة على المهام — نفس شرط requireWrite من غير قراءة الحساب (بتتكرر في الإغلاق). */
function fullWriter(ctx:WriteCtx):Actor|null{
  const p=ctx.auth.principal;
  if(p.kind!=='user'||!['owner','admin'].includes(p.role)||ctx.auth.scope!=='all'||effectiveScope(p,'tasks.write')!=='all'||effectiveScope(p,'tasks.read')!=='all'||ctx.tx.actor!=='user:'+p.userId)return null;
  return {userId:p.userId,role:p.role};
}
async function requireWrite(ctx:WriteCtx):Promise<Actor>{
  if(ctx.auth.permission!=='tasks.write')return denied();
  const actor=fullWriter(ctx);
  if(!actor)return denied();
  const live=await getUserRef(ctx.db,actor.userId);
  if(!live?.active||live.role!==actor.role)return denied();
  return actor;
}
/**
 * إغلاق المهمة (٩ ديسمبر ٢٠٢٦): المسؤول عن المهمة هو اللي يقفلها. المالك/الإدارة ببوابة الكتابة الكاملة زي ما هي،
 * وأي دور تاني (مبيعات/تنسيق) يقفل المهمة المسندة له هو بس — من غير ما ياخد إنشاء أو توزيع أو إعادة جدولة.
 * مسار complete بقى على قراءة المهام في الراوتر، والقيد الحقيقي هنا: المسؤول عن الصف نفسه.
 */
async function requireComplete(ctx:WriteCtx):Promise<Actor>{
  const p=ctx.auth.principal;
  if(p.kind!=='user'||ctx.tx.actor!=='user:'+p.userId)return denied();
  const admin=['owner','admin'].includes(p.role);
  if(admin&&!fullWriter(ctx))return denied();
  if(!admin&&ctx.auth.permission!=='tasks.read')return denied();
  const live=await getUserRef(ctx.db,p.userId);
  if(!live?.active||live.role!==p.role)return denied();
  if(!admin&&!canReceiveTasks(p.role,effectiveGrants(p.role,await readOverrides(ctx.db))))return denied();
  return {userId:p.userId,role:p.role};
}
async function identity(op:Operation,input:Input,facts:readonly unknown[]):Promise<RequestIdentity>{
  const raw=input.idempotency_key;
  if(typeof raw!=='string'||!UUID.test(raw))return invalid();
  return {key:await sha256Hex('tasks.write:'+raw.toLowerCase()),hash:await sha256Hex(JSON.stringify([op,...facts]))};
}
async function visibleTask(ctx:WriteCtx,id:string):Promise<TaskReadRow>{
  const row=await getTaskRow(ctx.db,ctx.auth,id);if(!row)return missing();return row;
}
async function replay(ctx:WriteCtx,id:RequestIdentity,guard:Guard):Promise<Ack|null>{
  const old=await ctx.db.prepare('SELECT task_id,request_hash,created_by FROM task_write_requests WHERE key_hash=?1').bind(id.key).first<Receipt>();
  if(!old)return null;
  if(old.request_hash!==id.hash||old.created_by!==ctx.tx.actor)return conflict();
  await guard();
  await visibleTask(ctx,old.task_id);
  return {task_id:old.task_id};
}
async function execute(ctx:WriteCtx,id:RequestIdentity,stage:()=>Promise<string>,guard:Guard=()=>requireWrite(ctx)):Promise<Ack>{
  const p=await guard(),old=await replay(ctx,id,guard);if(old)return old;
  ctx.tx.assert(ACTIVE_USER_WITH_ROLE_SQL,[p.userId,p.role]);
  ctx.tx.assert(NO_RECEIPT,[id.key]);
  let task:string;
  try{task=await stage();}
  catch(e){
    if(e instanceof ApiError&&e.code==='conflict'&&ctx.tx.pending===0){
      const winner=await replay(ctx,id,guard);if(winner)return winner;
    }
    throw e;
  }
  ctx.tx.run('INSERT INTO task_write_requests(key_hash,request_hash,task_id,created_by,created_at) VALUES(?1,?2,?3,?4,?5)',
    [id.key,id.hash,task,ctx.tx.actor,ctx.now.toISOString()],{entity:'task_write_requests',entityId:task,action:'create',after:{task_id:task}});
  try{await ctx.tx.commit();}
  catch(e){
    if(!(e instanceof ApiError)||e.code!=='conflict')throw e;
    const winner=await replay(ctx,id,guard);if(winner)return winner;
    throw e;
  }
  return {task_id:task};
}
async function openTask(ctx:WriteCtx,id:string,expected:number):Promise<TaskReadRow>{
  const row=await visibleTask(ctx,id);
  if(row.status!=='open'||row.version!==expected||!knownType(row.type_key))return conflict();
  const fence=taskWriteFence(ctx.auth,id,expected);
  ctx.tx.assert(fence.sql,fence.params);
  return row;
}

// No assignment can widen the target account's existing task visibility.
async function assertAssignee(ctx:WriteCtx,id:string,scope:TaskScope,type:string,family:string|null){
  const user=await getUserRef(ctx.db,id);
  if(!user?.active)return invalid();
  if(user.role==='sales'||user.role==='coordinator'){
    if(!(OPERATIONAL_TYPES as readonly string[]).includes(type)||scope==='system')return invalid();
    if(user.role==='sales'){
      if(scope!=='family'||!family)return invalid();
      const sql=OPEN_FAMILY_SQL+' AND assignee_id=?2';
      if(!await ctx.db.prepare(sql).bind(family,id).first())return invalid();
      ctx.tx.assert(sql,[family,id]);
    }
  }else if(user.role!=='owner'&&user.role!=='admin')return invalid();
  // H-02: the assignee's role must still hold tasks.read in the owner-edited matrix (fresh read, not the default matrix).
  if(!canReceiveTasks(user.role,effectiveGrants(user.role,await readOverrides(ctx.db))))return invalid();
  ctx.tx.assert(ACTIVE_USER_WITH_ROLE_SQL,[id,user.role]);
}

// Manual creation: generic work only; generated business tasks stay in their existing handlers.
export async function createManualTask(ctx:WriteCtx,input:Input):Promise<Ack>{
  await requireWrite(ctx);
  keys(input,['idempotency_key','scope','type_key','family_id','teacher_id','assignee_id','due_at']);
  const scope=input.scope;
  if(typeof scope!=='string'||!(TASK_SCOPES as readonly string[]).includes(scope))return invalid();
  const s=scope as TaskScope,type=input.type_key;
  if(type!=='next_step'&&!(type==='followup'&&s==='family'))return invalid();
  const family=s==='family'?taskId(input.family_id):null,teacher=s==='teacher'?taskId(input.teacher_id):null;
  if(s!=='family'&&input.family_id!==null||s!=='teacher'&&input.teacher_id!==null)return invalid();
  const assignee=userId(input.assignee_id),due=instant(input.due_at);
  const request=await identity('create',input,[s,type,family,teacher,assignee,due]);
  return execute(ctx,request,async()=>{
    const contact=(CONTACT_TASK_TYPES as readonly string[]).includes(type);
    if(family){
      const sql=contact?CONTACTABLE_FAMILY_SQL:OPEN_FAMILY_SQL;
      if(!await ctx.db.prepare(sql).bind(family).first())return conflict();
      ctx.tx.assert(sql,[family]);
      if(type==='followup'){
        if(!await ctx.db.prepare(NO_OPEN_FAMILY_FOLLOWUP_SQL).bind(family).first())return conflict();
        ctx.tx.assert(NO_OPEN_FAMILY_FOLLOWUP_SQL,[family]);
      }
    }
    if(teacher){
      const sql='SELECT 1 FROM teachers WHERE id=?1 AND deleted_at IS NULL';
      if(!await ctx.db.prepare(sql).bind(teacher).first())return invalid();
      ctx.tx.assert(sql,[teacher]);
    }
    await assertAssignee(ctx,assignee,s,type,family);
    const id=ulid();
    if(!await createTask(ctx.db,ctx.tx,{scope:s,familyId:family,teacherId:teacher,typeKey:type,dueAt:due,assigneeId:assignee,dedupeKey:'manual:'+request.key,contact},ctx.now,id))return conflict();
    return id;
  });
}
export async function assignTask(ctx:WriteCtx,rawId:string,input:Input):Promise<Ack>{
  await requireWrite(ctx);
  keys(input,['idempotency_key','expected_version','assignee_id']);
  const id=taskId(rawId),expected=version(input.expected_version),assignee=userId(input.assignee_id);
  const request=await identity('assign',input,[id,expected,assignee]);
  return execute(ctx,request,async()=>{
    const row=await openTask(ctx,id,expected);
    await assertAssignee(ctx,assignee,row.scope,row.type_key,row.family_id);
    if(row.assignee_id===assignee)return conflict();
    ctx.tx.run("UPDATE tasks SET assignee_id=?2,updated_at=?3 WHERE id=?1 AND status='open' AND deleted_at IS NULL AND version=?4",
      [id,assignee,ctx.now.toISOString(),expected],{entity:'tasks',entityId:id,action:'assign',before:{assignee_id:row.assignee_id},after:{assignee_id:assignee}});
    return id;
  });
}
export async function rescheduleTask(ctx:WriteCtx,rawId:string,input:Input):Promise<Ack>{
  await requireWrite(ctx);
  keys(input,['idempotency_key','expected_version','due_at']);
  const id=taskId(rawId),expected=version(input.expected_version),due=instant(input.due_at);
  const request=await identity('reschedule',input,[id,expected,due]);
  return execute(ctx,request,async()=>{
    const row=await openTask(ctx,id,expected);
    if(row.due_at===due)return conflict();
    ctx.tx.run("UPDATE tasks SET due_at=?2,updated_at=?3 WHERE id=?1 AND status='open' AND deleted_at IS NULL AND version=?4",
      [id,due,ctx.now.toISOString(),expected],{entity:'tasks',entityId:id,action:'reschedule',before:{due_at:row.due_at},after:{due_at:due}});
    return id;
  });
}
export async function completeTask(ctx:WriteCtx,rawId:string,input:Input):Promise<Ack>{
  keys(input,['idempotency_key','expected_version']);
  const id=taskId(rawId),expected=version(input.expected_version);
  const request=await identity('complete',input,[id,expected]);
  return execute(ctx,request,async()=>{
    const row=await openTask(ctx,id,expected);
    // المالك/الإدارة زي ما هم؛ وغيرهم يقفل المهمة المسندة له هو بس (الصف نفسه هو الشرط، مش الدور).
    const p=ctx.auth.principal;
    if(p.kind!=='user')return denied();
    if(!['owner','admin'].includes(p.role)&&row.assignee_id!==p.userId)return denied();
    await completeOpenTasks(ctx.db, ctx.tx, [], 'manual_completion', ctx.now, id);
    return id;
  },()=>requireComplete(ctx));
}
