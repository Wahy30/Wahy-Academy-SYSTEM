// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// B4 slice 1: Q17 UNCONFIRMED owner matrix, read-only. TODO(owner): approve history and configurable labels before exposure.
import { ApiError, type Authorization } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { effectiveScope } from '../../contracts/effective-grants';
import { TASK_SCOPES, TASK_TYPE_KEYS, type TaskTypeKey } from '../../contracts/types';
import { parseLimit } from '../../shared/limit';
import { CAIRO_TZ, isIsoDate, zonedToUtc } from '../../shared/time';
import { isUlid } from '../../shared/ulid';
import { getUserRef } from '../core/queries';
import { TASK_TYPE_LABELS, FALLBACK_ASSIGNEE } from './keys';
import { DEFAULT_SYSTEM_ALERT_ASSIGNEE } from '../../worker/alerts';
import { countOverdueTaskRows, countTaskRows, getTaskRow, listTaskRows, type TaskReadFilters, type TaskReadRow } from './queries';

export interface Ctx { db: D1Database; auth: Authorization }
const fail=():never=>{throw new ApiError('validation', REASON_TEXT.query_invalid, 'query_invalid');};
async function requireRead({db,auth}:Ctx){
  const p=auth.principal;
  if(auth.permission!=='tasks.read'||p.kind!=='user'||effectiveScope(p,'tasks.read')!==auth.scope||
    !((p.role==='sales'&&auth.scope==='own')||(['owner','admin','coordinator'].includes(p.role)&&auth.scope==='all'))||
    effectiveScope(p,'families.read')!==auth.scope||effectiveScope(p,'teachers.read')!=='all'||effectiveScope(p,'subscriptions.read')!=='all')
    throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const live=await getUserRef(db,p.userId);
  if(!live?.active||live.role!==p.role)throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
}
const knownType=(v:string):v is TaskTypeKey=>(TASK_TYPE_KEYS as readonly string[]).includes(v);
function exactParams(q:URLSearchParams,allowed:readonly string[]){
  q.forEach((value,key)=>{if(!allowed.includes(key)||q.getAll(key).length!==1||!value)fail();});
}
const canonicalInstant=(v:string)=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
function dateBound(v:string|null):string|undefined{
  if(v===null)return undefined;
  if(!isIsoDate(v)||v<'1001-01-01'||v>'9998-12-31')return fail();
  return zonedToUtc(v,'00:00',CAIRO_TZ).toISOString();
}
function filtersOf(q:URLSearchParams):{filters:TaskReadFilters;limit:number}{
  exactParams(q,['status','scope','type_key','assignee_id','from','to','limit','cursor']);
  const status=q.get('status')??'open',scope=q.get('scope'),typeKey=q.get('type_key'),assignee=q.get('assignee_id');
  if(!['open','done','cancelled','all'].includes(status)||(scope!==null&&!(TASK_SCOPES as readonly string[]).includes(scope))||(typeKey!==null&&!knownType(typeKey)))return fail();
  if(assignee!==null&&assignee!==FALLBACK_ASSIGNEE&&assignee!==DEFAULT_SYSTEM_ALERT_ASSIGNEE&&!/^[A-Za-z0-9_-]{1,128}$/.test(assignee))return fail();
  const from=dateBound(q.get('from')),to=dateBound(q.get('to'));
  if(from&&to&&from>=to)return fail();
  const raw=q.get('cursor');
  let cursor:TaskReadFilters['cursor'];
  if(raw!==null){
    const [dueAt,id,...rest]=raw.split('|');
    if(rest.length||!dueAt||!canonicalInstant(dueAt)||!isUlid(id))return fail();
    cursor={dueAt,id};
  }
  return {filters:{status:status==='all'?undefined:status,scope:scope??undefined,typeKey:typeKey??undefined,assignee:assignee??undefined,from,to,cursor},limit:parseLimit(q.get('limit')??undefined,30,100)};
}
// Use fixed catalog labels, never arbitrary stored title or customized free text. Unknown legacy keys are masked.
function view(row:TaskReadRow){
  const type_key=knownType(row.type_key)?row.type_key:null;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  return {id:row.id,scope:row.scope,family_id:row.family_id,teacher_id:row.teacher_id,subscription_id:row.subscription_id,type_key,
    label:type_key?TASK_TYPE_LABELS[type_key]:'مهمة غير مصنفة',due_at:row.due_at,assignee_id:row.assignee_id,assignee_name:row.assignee_name??null,family_name:row.family_name??null,status:row.status,version:row.version};
}
export async function list(ctx:Ctx,q:URLSearchParams){
  await requireRead(ctx);
  const {filters,limit}=filtersOf(q), rows=await listTaskRows(ctx.db,ctx.auth,filters,limit+1), total=await countTaskRows(ctx.db,ctx.auth,filters), page=rows.slice(0,limit), last=page[page.length-1];
  // عدّاد المتأخرات على كل المهام المطابقة للفلتر، مش على الصفحة — نفس شرط الشيب في الواجهة (open و due_at فات).
  const overdue=await countOverdueTaskRows(ctx.db,ctx.auth,filters,new Date().toISOString());
  return {rows:page.map(view),total,overdue,next_cursor:rows.length>limit&&last?`${last.due_at}|${last.id}`:null};
}
export async function detail(ctx:Ctx,id:string,q:URLSearchParams){
  await requireRead(ctx);
  exactParams(q,[]);
  if(!isUlid(id))return fail();
  const row=await getTaskRow(ctx.db,ctx.auth,id);
  if(!row)throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return {task:view(row)};
}
