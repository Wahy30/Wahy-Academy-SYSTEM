import { STAGE_KEYS,type StageKey } from '../../../contracts/types';
import { api,HttpError,type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { seePhones } from '../../families/ui/client';
import { BOARD_PAGE_SIZE,type Board,type BoardCard,type Column } from './client';
// Read-only projection of the existing board contract; nullable fields remain unavailable.
export type FunnelCard=Pick<BoardCard,'id'>&{parent_name:string|null;priority:string|null;stage_key:StageKey|null;cache_pending:boolean|null;next_step:string|null;next_step_at:string|null;assignee_id:string|null;stage_since:string|null;contact_opt_out:boolean|null;out_of_market:boolean|null};
export type FunnelColumn=Pick<Column,'stage_key'>&{label:string|null;count:number|null;cards:FunnelCard[];next_cursor:string|null;cursorKnown:boolean;scopeMismatch:boolean};
export type FunnelBoard={columns:FunnelColumn[]};
export type FunnelPage={stage:StageKey;cursor:string};
export type FunnelGaps={conversionRate:null;averageStageDuration:null;firstPayment:null};
export const funnelGaps:FunnelGaps={conversionRate:null,averageStageDuration:null,firstPayment:null};
export const canReadFunnel=(me:Me)=>{const scope=permissionScope(me,'families.read');return scope==='all'||scope==='own';};
export const canReadStep=(me:Me)=>canReadFunnel(me)&&seePhones(me);
const record=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
const str=(v:unknown):string|null=>typeof v==='string'&&v.trim()?v:null;
const id=(v:unknown):string|null=>typeof v==='string'&&/^[A-Za-z0-9:_-]{1,128}$/.test(v)?v:null;
const bool=(v:unknown):boolean|null=>typeof v==='boolean'?v:null;
const stage=(v:unknown):v is StageKey=>typeof v==='string'&&(STAGE_KEYS as readonly string[]).includes(v);
const count=(v:unknown):number|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?(v===0?0:v):null;
const bad=()=>new HttpError(500,'internal');
export async function loadFunnelBoard(me:Me,signal:AbortSignal,page?:FunnelPage):Promise<FunnelBoard>{
  if(!canReadFunnel(me))throw new HttpError(403,'forbidden');
  const q=new URLSearchParams({limit:String(BOARD_PAGE_SIZE)});if(page){if(!stage(page.stage)||!page.cursor)throw new HttpError(400,'validation');q.set('stage',page.stage);q.set('cursor',page.cursor);}
  const raw=record(await api<Board>('GET','/pipeline/board?'+q,undefined,signal)),columns=raw?.columns;
  if(!Array.isArray(columns)||columns.length>STAGE_KEYS.length)throw bad();
  const seen=new Set<StageKey>(),own=permissionScope(me,'families.read')==='own',showStep=canReadStep(me);
  const projected=columns.map((input:unknown):FunnelColumn=>{
    const c=record(input),key=c?.stage_key;
    if(!c||!stage(key)||seen.has(key)||(page&&key!==page.stage)||!Array.isArray(c.cards)||c.cards.length>BOARD_PAGE_SIZE)throw bad();
    seen.add(key);const cards:FunnelCard[]=[],ids=new Set<string>();let mismatch=false;
    for(const inputCard of c.cards){const a=record(inputCard);if(!a)throw bad();const assignee=id(a.assignee_id);
      if(own&&assignee!==me.user.id){mismatch=true;continue;}
      const keyId=id(a.id);if(!keyId||ids.has(keyId))throw bad();ids.add(keyId);
      cards.push({id:keyId,parent_name:str(a.parent_name),priority:str(a.priority),stage_key:stage(a.stage_key)?a.stage_key:null,cache_pending:bool(a.cache_pending),next_step:showStep?str(a.next_step):null,next_step_at:str(a.next_step_at),assignee_id:assignee,stage_since:str(a.stage_since),contact_opt_out:bool(a.contact_opt_out),out_of_market:bool(a.out_of_market)});
    }
    const cursor=str(c.next_cursor),cursorKnown=c.next_cursor===null||cursor!==null;
    return {stage_key:key,label:str(c.label),count:mismatch?null:count(c.count),cards,next_cursor:mismatch?null:cursor,cursorKnown:!mismatch&&cursorKnown,scopeMismatch:mismatch};
  });
  if(page&&projected.length!==1)throw bad();
  return {columns:projected};
}
export type FunnelState={columns:FunnelColumn[];cards:FunnelCard[]};
export function mergeFunnelPage(state:FunnelState,board:FunnelBoard):FunnelState{
  const columns=new Map(state.columns.map(c=>[c.stage_key,c])),cards=new Map(state.cards.map(c=>[c.id,c]));
  for(const col of board.columns){const old=columns.get(col.stage_key),scopeMismatch=col.scopeMismatch||old?.scopeMismatch===true;
    columns.set(col.stage_key,{...col,cards:[],scopeMismatch,count:scopeMismatch?null:col.count,next_cursor:scopeMismatch?null:col.next_cursor,cursorKnown:!scopeMismatch&&col.cursorKnown});
    for(const card of col.cards)cards.set(card.id,card);
  }
  return {columns:STAGE_KEYS.flatMap(k=>{const c=columns.get(k);return c?[c]:[];}),cards:[...cards.values()]};
}
