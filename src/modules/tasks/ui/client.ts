import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { seePhones } from '../../families/ui/client';
export type FollowUpReason='next_step_overdue'|'assignee_inactive';
export type FollowUpRow={id:string;name:string|null;stage:string|null;source:string|null;reason:FollowUpReason|null;due:string|null;assignee:string|null;nextStep:string|null};
export type FollowUpGaps={taskList:null;completed:null;cancelled:null;taskActions:null;teacherTasks:null;systemTasks:null;moreResults:null};
export const followUpGaps:FollowUpGaps={taskList:null,completed:null,cancelled:null,taskActions:null,teacherTasks:null,systemTasks:null,moreResults:null};
export const FOLLOWUP_LIMIT=200;
export const canReadFollowUp=(me:Me)=>{const scope=permissionScope(me,'families.read');return scope==='all'||scope==='own';};
export const canSeeStep=(me:Me)=>canReadFollowUp(me)&&seePhones(me);
const object=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
const text=(v:unknown):string|null=>typeof v==='string'&&v.trim()?v:null;
const identity=(v:unknown):string|null=>typeof v==='string'&&/^[A-Za-z0-9:_-]{1,128}$/.test(v)?v:null;
const bad=()=>new HttpError(500,'internal');
export async function loadFollowUps(me:Me,signal:AbortSignal):Promise<FollowUpRow[]>{
  if(!canReadFollowUp(me))throw new HttpError(403,'forbidden');
  const result=object(await api<unknown>('GET','/families/lost',undefined,signal)),rows=result?.families;
  if(!Array.isArray(rows)||rows.length>FOLLOWUP_LIMIT)throw bad();
  const out:FollowUpRow[]=[],seen=new Set<string>(),own=permissionScope(me,'families.read')==='own';
  for(const item of rows){const row=object(item);if(!row)throw bad();
    // Check ownership before projecting any personal fields. The server still enforces the scope.
    const assignee=identity(row.assignee_id);if(own&&assignee!==me.user.id)continue;
    const id=identity(row.id);if(!id||seen.has(id))throw bad();seen.add(id);
    const reason=row.lost_reason==='next_step_overdue'||row.lost_reason==='assignee_inactive'?row.lost_reason:null;
    out.push({id,name:text(row.parent_name),stage:text(row.stage_key),source:text(row.source_key),reason,due:text(row.next_step_at),assignee,nextStep:canSeeStep(me)?text(row.next_step):null});
  }
  return out;
}
