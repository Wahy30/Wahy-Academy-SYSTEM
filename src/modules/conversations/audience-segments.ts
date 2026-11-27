import type { Ctx } from '../families/service';
import { scopeFor } from '../../contracts/permissions';
import { ulid } from '../../shared/ulid';
import { fields,filter,ref,forbidden,missing,conflict,type Filter } from './audience-validation';
export const AUDIENCE_ACTOR_SQL='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
export async function segmentActor(ctx:Ctx,mode:'draft'|'preview'|'export'){
 const p=ctx.auth.principal,perm=mode==='export'?'broadcasts.approve':'broadcasts.draft';
 if(p.kind!=='user'||!(mode==='draft'?['owner','admin','marketing','sales']:mode==='preview'?['owner','admin','marketing']:['owner','admin']).includes(p.role)||ctx.auth.permission!==perm||ctx.auth.scope!=='all'||scopeFor(p.role,perm)!=='all'||ctx.tx.actor!=='user:'+p.userId)return forbidden();
 if(mode==='export'&&scopeFor(p.role,'export.full')!=='all'||mode==='preview'&&scopeFor(p.role,'export.aggregate')!=='all')return forbidden();
 if(!await ctx.db.prepare(AUDIENCE_ACTOR_SQL).bind(p.userId,p.role).first())return forbidden();
 if(mode!=='preview'){if(ctx.tx.pending!==0)return conflict('fresh audience transaction required');ctx.tx.assert(AUDIENCE_ACTOR_SQL,[p.userId,p.role]);}return p;
}
export interface SegmentRow extends Filter{id:string;audience_segment_key:'global'|'own';audience_revision:number;created_by:string}
export async function segmentRow(ctx:Ctx,id:unknown){
 const key=ref(id),row=await ctx.db.prepare('SELECT id,audience_segment_key,audience_filter_key,audience_filter_value,audience_revision,created_by FROM segments WHERE id=?1 AND deleted_at IS NULL').bind(key).first<SegmentRow>();
 if(!row||row.audience_segment_key!=='global')return missing();filter(row.audience_filter_key,row.audience_filter_value);return row;
}
export async function createAudienceSegment(ctx:Ctx,input:unknown){
 const p=await segmentActor(ctx,'draft'),v=fields(input,['filter_key','filter_value']),f=filter(v.filter_key,v.filter_value),id=ulid(),at=ctx.now.toISOString(),kind=p.role==='sales'?'own':'global';
 ctx.tx.run('INSERT INTO segments(id,audience_segment_key,audience_filter_key,audience_filter_value,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?5)',[id,kind,f.audience_filter_key,f.audience_filter_value,at,ctx.tx.actor],{entity:'segments',entityId:id,action:'draft',after:{count:1}});
 await ctx.tx.commit();return {id,audience_segment_key:kind,...f,audience_revision:1};
}
