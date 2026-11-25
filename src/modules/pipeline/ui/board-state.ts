import { STAGE_KEYS, type StageKey } from '../../../contracts/types';
import type { Board, BoardCard, Column, MoveAck } from './client';
export interface BoardState { columns:Column[]; cards:BoardCard[]; moved:ReadonlySet<string> }
export function initialBoard(board:Board):BoardState {
  return mergeBoardPage({columns:[],cards:[],moved:new Set()},board);
}
/** Keep POST acknowledgements authoritative over late or cache-based page reads. */
export function mergeBoardPage(state:BoardState,page:Board):BoardState{
  const columns=new Map(state.columns.map(c=>[c.stage_key,c]));
  const cards=new Map(state.cards.map(c=>[c.id,c]));
  for(const column of page.columns){
    columns.set(column.stage_key,{...column,cards:[]});
    for(const card of column.cards){if(!state.moved.has(card.id))cards.set(card.id,card);}
  }
  return {...state,columns:STAGE_KEYS.flatMap(k=>{const c=columns.get(k);return c?[c]:[];}),cards:[...cards.values()]};
}
export function applyMove(state:BoardState,ack:MoveAck):BoardState{
  const moved=new Set(state.moved);moved.add(ack.family_id);
  return {...state,moved,cards:state.cards.map(c=>c.id===ack.family_id?{...c,stage_key:ack.stage_key,expected_last_history_id:ack.expected_last_history_id,stage_since:ack.stage_since,cache_pending:true}:c)};
}
/** Card placement follows history, not the column used by the cached query. */
export function cardsForStage(state:BoardState,stage:StageKey):BoardCard[]{
  return state.cards.filter(c=>c.stage_key===stage).sort((a,b)=>a.next_step_at.localeCompare(b.next_step_at)||a.id.localeCompare(b.id));
}
