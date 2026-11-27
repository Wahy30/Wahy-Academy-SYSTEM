// Local synthetic service seams only. No routes, events, external model, recipients or send path.
import { ulid } from '../../shared/ulid';
import { draftKeys,exactFields,renderDraft,ENGINE_KEY,type DraftKeys } from './draft-engine';
import { REVISION_MAX } from './draft-settings';
import { draftActor,draftId,revision,invalid,conflict,forbidden,notFound,rateLimited,type DraftCtx,type DraftEnv,type DraftActor } from './draft-validation';
import { draftSnapshot,guardDraftWrite,rowKeys,sameKeys,type DraftSnapshot,type DraftRow,type DraftAction,type DraftStatus } from './draft-queries';
function keys(v:Record<string,unknown>):DraftKeys{return draftKeys({signal:v.signal,language:v.language,style:v.style});}
function visible(r:DraftRow|null,at:string):DraftRow{if(!r||r.assistant_expires_at<=at)return notFound();return r;}
function dto(r:DraftRow){
 if(r.assistant_engine_key!==ENGINE_KEY)return conflict();
 return {draft_id:r.assistant_draft_id,revision:r.assistant_revision,version:r.assistant_version,status:r.assistant_status,expires_at:r.assistant_expires_at,...renderDraft(rowKeys(r))};
}
function exactVersion(r:DraftRow,v:Record<string,unknown>){if(r.assistant_revision!==revision(v.expected_revision)||r.assistant_version!==revision(v.expected_version))return conflict();}
function assertQuota(s:DraftSnapshot){if(s.used>=s.config.limit)return rateLimited();}
async function append(ctx:DraftCtx,actor:DraftActor,s:DraftSnapshot,id:string,k:DraftKeys,action:DraftAction){
 const p=s.latest,at=ctx.now.toISOString(),consume=action==='proposed'||action==='edited',nextRevision=(p?.assistant_revision??0)+1,nextVersion=(p?.assistant_version??0)+(consume?1:0);
 if(nextRevision>REVISION_MAX||action==='edited'&&nextRevision===REVISION_MAX)return conflict();
 if(consume){if(!s.config.languages.includes(k.language))return forbidden();assertQuota(s);}
 const status:DraftStatus=consume?'pending':action as 'approved'|'rejected',expires=p?.assistant_expires_at??new Date(ctx.now.getTime()+s.config.retention*86400000).toISOString(),eventId=ulid(),creator=p?.assistant_creator_id??actor.userId;
 const r:DraftRow={id:eventId,assistant_draft_id:id,assistant_revision:nextRevision,assistant_version:nextVersion,assistant_action:action,assistant_status:status,assistant_engine_key:ENGINE_KEY,assistant_signal_key:k.signal,assistant_language_key:k.language,assistant_style_key:k.style,assistant_creator_id:creator,assistant_actor_id:actor.userId,assistant_expires_at:expires,created_at:at};
 guardDraftWrite(ctx,actor,id,s,consume);
 ctx.tx.run('INSERT INTO assistant_draft_history(id,assistant_draft_id,assistant_revision,assistant_version,assistant_action,assistant_status,assistant_engine_key,assistant_signal_key,assistant_language_key,assistant_style_key,assistant_creator_id,assistant_actor_id,assistant_actor_role,assistant_day,assistant_expires_at,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?16)',
  [eventId,id,nextRevision,nextVersion,action,status,ENGINE_KEY,k.signal,k.language,k.style,creator,actor.userId,actor.role,s.day,expires,at,ctx.tx.actor],
  {entity:'assistant_draft_history',entityId:eventId,action,after:{assistant_draft_id:id,assistant_revision:nextRevision,assistant_version:nextVersion,assistant_status:status,assistant_signal_key:k.signal,assistant_language_key:k.language,assistant_style_key:k.style}});
 await ctx.tx.commit();return dto(r);
}
export async function proposeDraft(env:DraftEnv,ctx:DraftCtx,input:unknown){
 const actor=draftActor(env,ctx,true),v=exactFields(input,['draft_id','signal','language','style']),id=draftId(v.draft_id),k=keys(v),s=await draftSnapshot(ctx,actor,id);
 if(s.latest){const first=s.first;if(!first||first.assistant_creator_id!==actor.userId||!sameKeys(rowKeys(first),k))return conflict();return dto(visible(s.latest,ctx.now.toISOString()));}
 return append(ctx,actor,s,id,k,'proposed');
}
export async function getDraft(env:DraftEnv,ctx:DraftCtx,input:unknown){
 const actor=draftActor(env,ctx,false),id=draftId(exactFields(input,['draft_id']).draft_id),s=await draftSnapshot(ctx,actor,id);
 return dto(visible(s.latest,ctx.now.toISOString()));
}
export async function editDraft(env:DraftEnv,ctx:DraftCtx,input:unknown){
 const actor=draftActor(env,ctx,true),v=exactFields(input,['draft_id','expected_revision','expected_version','signal','language','style']),id=draftId(v.draft_id),k=keys(v),s=await draftSnapshot(ctx,actor,id),r=visible(s.latest,ctx.now.toISOString());
 exactVersion(r,v);if(sameKeys(rowKeys(r),k))return conflict();
 return append(ctx,actor,s,id,k,'edited');
}
export async function reviewDraft(env:DraftEnv,ctx:DraftCtx,input:unknown){
 const actor=draftActor(env,ctx,true);
 if(!actor.all)return forbidden();
 const v=exactFields(input,['draft_id','expected_revision','expected_version','decision']),id=draftId(v.draft_id),decision=v.decision;
 if(decision!=='approved'&&decision!=='rejected')return invalid();
 const s=await draftSnapshot(ctx,actor,id);
 if(!s.config.reviewers.includes(actor.role))return forbidden();
 const r=visible(s.latest,ctx.now.toISOString());exactVersion(r,v);
 if(r.assistant_status!=='pending')return conflict();
 if(decision==='approved'&&!s.config.languages.includes(r.assistant_language_key))return forbidden();
 return append(ctx,actor,s,id,rowKeys(r),decision);
}
