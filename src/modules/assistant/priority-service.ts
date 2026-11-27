// Local fictional suggestions only. No family reads/writes, events, tasks, send path or model.
import { ulid } from '../../shared/ulid';
import { exactFields } from './draft-engine';
import { priorityFixture } from './priority-fixtures';
import { evaluatePriority,PRIORITY_ENGINE } from './priority-engine';
import { PRIORITY_REVISION_MAX } from './priority-settings';
import { priorityActor,priorityRevision,priorityForbidden,priorityInvalid,priorityConflict,priorityNotFound,priorityRateLimited,type PriorityActor,type PriorityCtx,type PriorityEnv } from './priority-validation';
import { prioritySnapshot,guardPriorityWrite,verifiedResult,type Fixture,type PriorityRow,type PrioritySnapshot,type PriorityAction,type PriorityStatus } from './priority-queries';
const DAY_MS=86400000;
function retained(r:PriorityRow|null,at:string):PriorityRow{if(!r||r.priority_retain_until<=at)return priorityNotFound();return r;}
function visible(s:PrioritySnapshot,at:string):PriorityRow{
 const r=retained(s.latest,at);
 if(r.priority_valid_until<=at)return priorityNotFound();
 if(r.priority_outcome!=='blocked'&&r.priority_policy_json!==s.config.policyJson)return priorityConflict();
 return r;
}
function dto(f:Fixture,r:PriorityRow){
 const result=verifiedResult(f,r);
 return {fixture_key:f.key,engine:PRIORITY_ENGINE,revision:r.priority_revision,version:r.priority_version,status:r.priority_status,valid_until:r.priority_valid_until,retain_until:r.priority_retain_until,...result,signals:result.outcome==='blocked'?[]:[...f.signals]};
}
function exactVersion(r:PriorityRow,v:Record<string,unknown>){if(r.priority_revision!==priorityRevision(v.expected_revision)||r.priority_version!==priorityRevision(v.expected_version))return priorityConflict();}
async function append(ctx:PriorityCtx,actor:PriorityActor,f:Fixture,s:PrioritySnapshot,action:PriorityAction){
 const p=s.latest,at=ctx.now.toISOString(),consume=action==='proposed'||action==='regenerated',nextRevision=(p?.priority_revision??0)+1,nextVersion=(p?.priority_version??0)+(consume?1:0);
 if(nextRevision>PRIORITY_REVISION_MAX||(consume&&nextRevision===PRIORITY_REVISION_MAX))return priorityConflict();
 if(consume&&s.used>=s.config.limit)return priorityRateLimited();
 if(!consume&&!p)return priorityConflict();
 const result=consume?evaluatePriority({signals:f.signals},s.config.policy):verifiedResult(f,p!);
 const policyJson=consume?s.config.policyJson:p!.priority_policy_json,creator=p?.priority_creator_id??actor.userId;
 const retain=p?.priority_retain_until??new Date(ctx.now.getTime()+s.config.retention*DAY_MS).toISOString();
 const valid=consume?new Date(Math.min(ctx.now.getTime()+s.config.validity*DAY_MS,Date.parse(retain))).toISOString():p!.priority_valid_until;
 const status:PriorityStatus=consume?(result.outcome==='blocked'?'blocked':'pending'):action as 'approved'|'rejected'|'reviewed',eventId=ulid();
 const row:PriorityRow={id:eventId,priority_fixture_key:f.key,priority_revision:nextRevision,priority_version:nextVersion,priority_engine_key:PRIORITY_ENGINE,priority_policy_json:policyJson,priority_outcome:result.outcome,priority_reason_key:result.reason,priority_score:result.score,priority_value:result.priority,priority_action:action,priority_status:status,priority_creator_id:creator,priority_valid_until:valid,priority_retain_until:retain,created_at:at};
 guardPriorityWrite(ctx,actor,f,s,consume);
 ctx.tx.run('INSERT INTO assistant_priority_history(id,priority_fixture_key,priority_revision,priority_version,priority_engine_key,priority_policy_json,priority_outcome,priority_reason_key,priority_score,priority_value,priority_action,priority_status,priority_creator_id,priority_actor_id,priority_actor_role,priority_day,priority_valid_until,priority_retain_until,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?19)',[eventId,f.key,nextRevision,nextVersion,PRIORITY_ENGINE,policyJson,result.outcome,result.reason,result.score,result.priority,action,status,creator,actor.userId,actor.role,s.day,valid,retain,at,ctx.tx.actor],{entity:'assistant_priority_history',entityId:eventId,action,after:{priority_fixture_key:f.key,priority_revision:nextRevision,priority_version:nextVersion,priority_outcome:result.outcome,priority_reason_key:result.reason,priority_status:status}});
 await ctx.tx.commit();return dto(f,row);
}
export async function proposePriority(env:PriorityEnv,ctx:PriorityCtx,input:unknown){
 const actor=priorityActor(env,ctx,true),f=priorityFixture(exactFields(input,['fixture_key']).fixture_key),s=await prioritySnapshot(ctx,actor,f);
 if(s.latest){if(s.latest.priority_creator_id!==actor.userId)return priorityConflict();return dto(f,visible(s,ctx.now.toISOString()));}
 return append(ctx,actor,f,s,'proposed');
}
export async function getPriority(env:PriorityEnv,ctx:PriorityCtx,input:unknown){
 const actor=priorityActor(env,ctx,false),f=priorityFixture(exactFields(input,['fixture_key']).fixture_key),s=await prioritySnapshot(ctx,actor,f);
 return dto(f,visible(s,ctx.now.toISOString()));
}
export async function regeneratePriority(env:PriorityEnv,ctx:PriorityCtx,input:unknown){
 const actor=priorityActor(env,ctx,true),v=exactFields(input,['fixture_key','expected_revision','expected_version']),f=priorityFixture(v.fixture_key),s=await prioritySnapshot(ctx,actor,f),at=ctx.now.toISOString(),r=retained(s.latest,at);
 exactVersion(r,v);
 if(r.priority_outcome==='blocked'||(r.priority_policy_json===s.config.policyJson&&r.priority_valid_until>at))return priorityConflict();
 return append(ctx,actor,f,s,'regenerated');
}
export async function reviewPriority(env:PriorityEnv,ctx:PriorityCtx,input:unknown){
 const actor=priorityActor(env,ctx,true),v=exactFields(input,['fixture_key','expected_revision','expected_version','decision']),f=priorityFixture(v.fixture_key),decision=v.decision;
 if(decision!=='approved'&&decision!=='rejected'&&decision!=='reviewed')return priorityInvalid();
 const s=await prioritySnapshot(ctx,actor,f);
 if(!s.config.reviewers.includes(actor.role))return priorityForbidden();
 const r=visible(s,ctx.now.toISOString());exactVersion(r,v);
 if(r.priority_status!=='pending'||r.priority_outcome==='blocked'||(decision==='approved'&&r.priority_outcome!=='suggested')||(decision==='reviewed'&&r.priority_outcome!=='manual_review'))return priorityConflict();
 return append(ctx,actor,f,s,decision);
}
