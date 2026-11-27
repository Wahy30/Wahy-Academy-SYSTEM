// Synthetic local service only; no routes, events, model, recipients, tasks or send path.
import { ulid } from '../../shared/ulid';
import { exactFields,type Language } from './draft-engine';
import { WEEKLY_CATALOG,weeklyFixture } from './weekly-summary-fixtures';
import { COUNT_KEYS,type WeeklyCounts } from './weekly-summary-policy';
import { WEEKLY_ENGINE,renderWeeklySummary } from './weekly-summary-engine';
import { WEEKLY_REVISION_MAX } from './weekly-summary-settings';
import { weeklyActor,weeklyLanguage,weeklyRevision,weeklyForbidden,weeklyConflict,weeklyInvalid,weeklyNotFound,weeklyRateLimited,type WeeklyCtx,type WeeklyEnv,type WeeklyActor } from './weekly-summary-validation';
import { weeklySnapshot,guardWeeklyWrite,type WeekFixture,type WeeklySnapshot,type WeeklyRow,type WeeklyAction,type WeeklyStatus } from './weekly-summary-queries';
function visible(r:WeeklyRow|null,at:string):WeeklyRow{if(!r||r.weekly_expires_at<=at)return weeklyNotFound();return r;}
function dto(f:WeekFixture,r:WeeklyRow,counts:WeeklyCounts){
 return {week_start:f.start,week_end_exclusive:f.end,source:WEEKLY_CATALOG,engine:WEEKLY_ENGINE,revision:r.weekly_revision,version:r.weekly_version,language:r.weekly_language,status:r.weekly_status,expires_at:r.weekly_expires_at,counts,summary:renderWeeklySummary(counts,r.weekly_language)};
}
function exactVersion(r:WeeklyRow,v:Record<string,unknown>){if(r.weekly_revision!==weeklyRevision(v.expected_revision)||r.weekly_version!==weeklyRevision(v.expected_version))return weeklyConflict();}
async function append(ctx:WeeklyCtx,actor:WeeklyActor,f:WeekFixture,s:WeeklySnapshot,language:Language,action:WeeklyAction){
 const p=s.latest,at=ctx.now.toISOString(),consume=action==='proposed'||action==='regenerated',nextRevision=(p?.weekly_revision??0)+1,nextVersion=(p?.weekly_version??0)+(consume?1:0);
 if(nextRevision>WEEKLY_REVISION_MAX||(consume&&nextRevision===WEEKLY_REVISION_MAX))return weeklyConflict();
 if(consume){if(!s.config.languages.includes(language))return weeklyForbidden();if(s.used>=s.config.limit)return weeklyRateLimited();}
 if(action==='proposed'&&f.weekday!==s.config.weekStart)return weeklyInvalid();
 const status:WeeklyStatus=consume?'pending':action as 'approved'|'rejected',expires=p?.weekly_expires_at??new Date(ctx.now.getTime()+s.config.retention*86400000).toISOString(),eventId=ulid(),creator=p?.weekly_creator_id??actor.userId;
 const row:WeeklyRow={id:eventId,weekly_start:f.start,weekly_revision:nextRevision,weekly_version:nextVersion,weekly_language:language,weekly_action:action,weekly_status:status,weekly_creator_id:creator,weekly_expires_at:expires,created_at:at};
 guardWeeklyWrite(ctx,actor,f,s,consume);
 if(action==='proposed'){
  const fid=ulid(),rid=ulid();
  ctx.tx.run('INSERT INTO assistant_weekly_fixtures(id,weekly_start,weekly_end,weekly_catalog_key,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?5)',[fid,f.start,f.end,WEEKLY_CATALOG,at,ctx.tx.actor],{entity:'assistant_weekly_fixtures',entityId:fid,action:'create',after:{weekly_start:f.start,weekly_catalog_key:WEEKLY_CATALOG}});
  ctx.tx.run('INSERT INTO assistant_weekly_release_ledger(id,weekly_start,weekly_floor,'+COUNT_KEYS.join(',')+',created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?10)',[rid,f.start,s.config.floor,...COUNT_KEYS.map(k=>s.counts[k]),at,ctx.tx.actor],{entity:'assistant_weekly_release_ledger',entityId:rid,action:'release',after:{weekly_start:f.start,weekly_floor:s.config.floor,weekly_catalog_key:WEEKLY_CATALOG}});
 }
 ctx.tx.run('INSERT INTO assistant_weekly_summary_history(id,weekly_start,weekly_revision,weekly_version,weekly_language,weekly_action,weekly_status,weekly_creator_id,weekly_actor_id,weekly_actor_role,weekly_day,weekly_expires_at,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?13)',[eventId,f.start,nextRevision,nextVersion,language,action,status,creator,actor.userId,actor.role,s.day,expires,at,ctx.tx.actor],{entity:'assistant_weekly_summary_history',entityId:eventId,action,after:{weekly_start:f.start,weekly_revision:nextRevision,weekly_version:nextVersion,weekly_language:language,weekly_status:status}});
 await ctx.tx.commit();return dto(f,row,s.counts);
}
export async function proposeWeeklySummary(env:WeeklyEnv,ctx:WeeklyCtx,input:unknown){
 const actor=weeklyActor(env,ctx,true),v=exactFields(input,['week_start','language']),f=weeklyFixture(v.week_start),language=weeklyLanguage(v.language),s=await weeklySnapshot(ctx,actor,f);
 if(s.latest){if(!s.first||s.first.weekly_creator_id!==actor.userId||s.first.weekly_language!==language)return weeklyConflict();return dto(f,visible(s.latest,ctx.now.toISOString()),s.counts);}
 return append(ctx,actor,f,s,language,'proposed');
}
export async function getWeeklySummary(env:WeeklyEnv,ctx:WeeklyCtx,input:unknown){
 const actor=weeklyActor(env,ctx,false),f=weeklyFixture(exactFields(input,['week_start']).week_start),s=await weeklySnapshot(ctx,actor,f);
 return dto(f,visible(s.latest,ctx.now.toISOString()),s.counts);
}
export async function regenerateWeeklySummary(env:WeeklyEnv,ctx:WeeklyCtx,input:unknown){
 const actor=weeklyActor(env,ctx,true),v=exactFields(input,['week_start','language','expected_revision','expected_version']),f=weeklyFixture(v.week_start),language=weeklyLanguage(v.language),s=await weeklySnapshot(ctx,actor,f),r=visible(s.latest,ctx.now.toISOString());
 exactVersion(r,v);if(language===r.weekly_language)return weeklyConflict();
 return append(ctx,actor,f,s,language,'regenerated');
}
export async function reviewWeeklySummary(env:WeeklyEnv,ctx:WeeklyCtx,input:unknown){
 const actor=weeklyActor(env,ctx,true),v=exactFields(input,['week_start','expected_revision','expected_version','decision']),f=weeklyFixture(v.week_start),decision=v.decision;
 if(decision!=='approved'&&decision!=='rejected')return weeklyInvalid();
 const s=await weeklySnapshot(ctx,actor,f);if(!s.config.reviewers.includes(actor.role))return weeklyForbidden();
 const r=visible(s.latest,ctx.now.toISOString());exactVersion(r,v);if(r.weekly_status!=='pending')return weeklyConflict();
 if(decision==='approved'&&!s.config.languages.includes(r.weekly_language))return weeklyForbidden();
 return append(ctx,actor,f,s,r.weekly_language,decision);
}
