import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { readFamilies, inFamilyScope, writeFamilies } from '../../families/ui/client';
import { STAGE_KEYS, type StageKey } from '../../../contracts/types';
import { EVENT_ONLY_STAGES, FUNNEL_STAGES, REASONS_BY_STAGE } from '../keys';

// TODO(owner): Unconfirmed, owner to confirm — 20 cards per column.
export const BOARD_PAGE_SIZE=20;
export interface BoardCard { id:string; parent_name:string|null; priority:string|null; stage_key:StageKey; cache_pending:boolean; next_step:string; next_step_at:string; assignee_id:string; out_of_market:boolean; contact_opt_out:boolean; stage_since:string; expected_last_history_id:string|null }
export interface Column { stage_key:StageKey;label:string;count:number;cards:BoardCard[];next_cursor:string|null }
export interface Board { columns:Column[] }
export interface MoveBody { to_stage_key:StageKey;expected_last_history_id:string|null;reason_key?:string;note?:string }
export interface MoveAck {family_id:string;stage_key:StageKey;expected_last_history_id:string;stage_since:string;history_id:string}
export interface HistoryRow {id:string;from_stage_key:StageKey;to_stage_key:StageKey;reason_key:string|null;at:string;by_name?:string|null;note:string|null;merged_from_family_id:string|null}
export interface History {family_id:string;current:{stage_key:StageKey;last_history_id:string|null;since:string|null};history:HistoryRow[]}
const isStage=(s:unknown):s is StageKey=>typeof s==='string'&&(STAGE_KEYS as readonly string[]).includes(s);
export const canMoveCard=(me:Me,c:BoardCard)=>writeFamilies(me)&&inFamilyScope(me,c)&&(permissionScope(me,'families.write')==='all'||c.assignee_id===me.user.id);
// قايمة النقل بتتفرّع من ترتيب القمع الواحد (FUNNEL_STAGES) + مرحلتي الإغلاق؛ paid/active بالأحداث بس.
const MOVE_TARGETS:readonly StageKey[]=[...FUNNEL_STAGES,'lost','disqualified'];
export const moveTargets=(current:StageKey)=>MOVE_TARGETS.filter(k=>k!==current&&!EVENT_ONLY_STAGES.includes(k));
export function moveBody(card:BoardCard,target:string,reason:string,note:string):MoveBody|null {
  if(!isStage(target)||!moveTargets(card.stage_key).includes(target))return null;
  if(card.expected_last_history_id!==null&&(typeof card.expected_last_history_id!=='string'||!card.expected_last_history_id))return null;
  const allowed=REASONS_BY_STAGE[target];
  if(allowed?!allowed.includes(reason):!!reason)return null;
  if(note.trim().length>1000)return null;
  return {to_stage_key:target,expected_last_history_id:card.expected_last_history_id,...(allowed?{reason_key:reason}:{}),...(note.trim()?{note:note.trim()}:{})};
}
export async function getBoard(me:Me,signal:AbortSignal,page?:{stage:StageKey;cursor:string}):Promise<Board>{
  if(!readFamilies(me))throw new HttpError(403,'forbidden');
  const q=new URLSearchParams({limit:String(BOARD_PAGE_SIZE)});if(page){q.set('stage',page.stage);q.set('cursor',page.cursor);}
  const data=await api<Board>('GET','/pipeline/board?'+q,undefined,signal);
  return {columns:data.columns.map(c=>({...c,cards:c.cards.filter(card=>inFamilyScope(me,card))}))};
}
export async function getHistory(me:Me,id:string,signal:AbortSignal):Promise<History>{
  if(!readFamilies(me))throw new HttpError(403,'forbidden');
  return api<History>('GET','/pipeline/families/'+encodeURIComponent(id)+'/history',undefined,signal);
}
export async function moveCard(me:Me,card:BoardCard,body:MoveBody,signal:AbortSignal):Promise<MoveAck>{
  if(!canMoveCard(me,card))throw new HttpError(403,'forbidden');
  const validated=moveBody(card,body.to_stage_key,body.reason_key??'',body.note??'');
  if(!validated||body.expected_last_history_id!==card.expected_last_history_id)throw new HttpError(400,'validation');
  const ack=await api<MoveAck>('POST','/pipeline/families/'+encodeURIComponent(card.id)+'/move',body,signal);
  if(ack.family_id!==card.id||ack.stage_key!==body.to_stage_key||!ack.expected_last_history_id||ack.history_id!==ack.expected_last_history_id||!ack.stage_since)throw new HttpError(500,'internal');
  return ack;
}
