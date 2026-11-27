import { cairoToday } from '../../shared/time';
import { DRAFT_SETTINGS,DAILY_MAX,draftConfig,type DraftRaw } from './draft-settings';
import { ACTOR_SQL,forbidden,type DraftActor,type DraftCtx } from './draft-validation';
import type { DraftKeys } from './draft-engine';
export type DraftAction='proposed'|'edited'|'approved'|'rejected';
export type DraftStatus='pending'|'approved'|'rejected';
export interface DraftRow{
 id:string;assistant_draft_id:string;assistant_revision:number;assistant_version:number;assistant_action:DraftAction;assistant_status:DraftStatus;
 assistant_engine_key:'offline_v1';assistant_signal_key:DraftKeys['signal'];assistant_language_key:DraftKeys['language'];assistant_style_key:DraftKeys['style'];
 assistant_creator_id:string;assistant_actor_id:string;assistant_expires_at:string;created_at:string;
}
const TABLE='assistant_draft_history';
const COLS='id,assistant_draft_id,assistant_revision,assistant_version,assistant_action,assistant_status,assistant_engine_key,assistant_signal_key,assistant_language_key,assistant_style_key,assistant_creator_id,assistant_actor_id,assistant_expires_at,created_at';
const settingSql='SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL';
const scoped=' WHERE assistant_draft_id=?1 AND (assistant_creator_id=?2 OR ?3=1)';
const countSql="SELECT COUNT(*) FROM (SELECT 1 FROM assistant_draft_history WHERE assistant_day=?1 AND assistant_action IN ('proposed','edited') LIMIT "+(DAILY_MAX+1)+")";
export const rowKeys=(r:DraftRow):DraftKeys=>({signal:r.assistant_signal_key,language:r.assistant_language_key,style:r.assistant_style_key});
export const sameKeys=(a:DraftKeys,b:DraftKeys)=>a.signal===b.signal&&a.language===b.language&&a.style===b.style;
export async function draftSnapshot(ctx:DraftCtx,actor:DraftActor,id:string){
 const day=cairoToday(ctx.now),args=[id,actor.userId,actor.all?1:0];
 const [live,settings,latest,first,usage]=await ctx.db.batch([
  ctx.db.prepare(ACTOR_SQL).bind(actor.userId,actor.role),
  ctx.db.prepare("SELECT "+Object.keys(DRAFT_SETTINGS).map((k,i)=>"(SELECT value_json FROM settings WHERE key=?"+(i+1)+" AND deleted_at IS NULL) AS raw_"+k).join(',')).bind(...Object.values(DRAFT_SETTINGS)),
  ctx.db.prepare('SELECT '+COLS+' FROM '+TABLE+scoped+' ORDER BY assistant_revision DESC LIMIT 1').bind(...args),
  ctx.db.prepare('SELECT '+COLS+' FROM '+TABLE+scoped+' AND assistant_revision=1').bind(...args),
  ctx.db.prepare('SELECT ('+countSql+') AS used').bind(day),
 ]);
 if(!live?.results?.length)return forbidden();
 const raw=settings?.results?.[0] as unknown as DraftRaw|undefined;
 if(!raw)throw new Error('assistant settings query returned no row');
 const used=(usage?.results?.[0] as {used?:number}|undefined)?.used;
 if(typeof used!=='number'||!Number.isSafeInteger(used)||used<0)throw new Error('assistant quota query returned invalid count');
 return {day,raw,config:draftConfig(raw),latest:(latest?.results?.[0]??null) as unknown as DraftRow|null,first:(first?.results?.[0]??null) as unknown as DraftRow|null,used};
}
export type DraftSnapshot=Awaited<ReturnType<typeof draftSnapshot>>;
export function guardDraftWrite(ctx:DraftCtx,actor:DraftActor,id:string,s:DraftSnapshot,consume:boolean){
 ctx.tx.assert(ACTOR_SQL,[actor.userId,actor.role]);
 for(const k of Object.keys(DRAFT_SETTINGS) as (keyof typeof DRAFT_SETTINGS)[])ctx.tx.assert('SELECT 1 WHERE ('+settingSql+') IS ?2',[DRAFT_SETTINGS[k],s.raw['raw_'+k as keyof DraftRaw]]);
 if(s.latest)ctx.tx.assert('SELECT 1 FROM '+TABLE+' WHERE id=?1 AND assistant_draft_id=?2 AND assistant_revision=?3 AND NOT EXISTS(SELECT 1 FROM '+TABLE+' WHERE assistant_draft_id=?2 AND assistant_revision>?3)',[s.latest.id,id,s.latest.assistant_revision]);
 else ctx.tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM '+TABLE+' WHERE assistant_draft_id=?1)',[id]);
 if(consume)ctx.tx.assert('SELECT 1 WHERE ('+countSql+')<?2',[s.day,s.config.limit]);
}
