import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me } from '../../../../web/api';
import { cardsForStage, initialBoard } from '../board-state';
import { getBoard, moveBody, moveCard, type Board, type BoardCard, type MoveAck } from '../client';

const self='fictional-staff', stamp='2026-01-01T12:00:00.000Z';
const sales:Me={user:{id:self,name:'موظف تجريبي',username:'fictional',role:'sales',totp_enabled:true,mfa_required:false},permissions:Object.keys(ROLE_GRANTS.sales)};
const card=(patch:Partial<BoardCard>={}):BoardCard=>({id:'fictional-family',parent_name:'أسرة تجريبية',priority:null,stage_key:'new_conversation',cache_pending:false,next_step:'متابعة تجريبية',next_step_at:stamp,assignee_id:self,out_of_market:false,contact_opt_out:false,stage_since:stamp,expected_last_history_id:null,...patch});
const ack=(patch:Partial<MoveAck>={}):MoveAck=>({family_id:card().id,stage_key:'qualified',expected_last_history_id:'fictional-history',history_id:'fictional-history',stage_since:stamp,...patch});
const board=(cards:BoardCard[]):Board=>({columns:[{stage_key:'new_conversation',label:'مرحلة تجريبية',count:cards.length,cards,next_cursor:null}]});
const signal=()=>new AbortController().signal;
function transport(data:unknown){
  const fetchMock=vi.fn(async (_url:string,_init?:RequestInit)=>new Response(JSON.stringify(data),{status:200}));
  vi.stubGlobal('fetch',fetchMock);return fetchMock;
}
afterEach(()=>vi.unstubAllGlobals());
describe('pipeline surviving guard coverage',()=>{
  it('rejects_move_note_over_1000_trimmed_characters',()=>{
    const max='x'.repeat(1000);
    expect(moveBody(card(),'qualified','','  '+max+'  ')?.note).toBe(max);
    expect(moveBody(card(),'qualified','',' '+max+'x ')).toBeNull();
    expect(moveBody(card(),'qualified','','  ')?.note).toBeUndefined();
  });
  it('rejects_move_ack_for_a_different_family',async()=>{
    const fetchMock=transport(ack({family_id:'fictional-other-family'}));
    const body=moveBody(card(),'qualified','','')!;
    await expect(moveCard(sales,card(),body,signal())).rejects.toMatchObject({status:500,code:'internal'});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/pipeline/families/fictional-family/move');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
  });
  it('rejects_move_ack_for_a_different_stage',async()=>{
    const fetchMock=transport(ack({stage_key:'trial_booked'}));
    const body=moveBody(card(),'qualified','','')!;
    await expect(moveCard(sales,card(),body,signal())).rejects.toMatchObject({status:500,code:'internal'});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)).toEqual(body);
  });
  it('filters_out_other_assignees_from_sales_board_response',async()=>{
    const own=card(),outside=card({id:'fictional-outside',assignee_id:'fictional-other-staff'});
    const fetchMock=transport(board([outside,own]));
    const result=await getBoard(sales,signal());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.columns[0]?.cards.map(c=>c.id)).toEqual([own.id]);
    expect(initialBoard(result).cards.map(c=>c.id)).toEqual([own.id]);
  });
  it('orders_stage_cards_by_next_step_then_id',()=>{
    const earlier='2026-01-01T10:00:00.000Z',later='2026-01-02T10:00:00.000Z';
    const state=initialBoard(board([
      card({id:'fictional-a-later',next_step_at:later}),
      card({id:'fictional-z-early',next_step_at:earlier}),
      card({id:'fictional-b-early',next_step_at:earlier}),
      card({id:'fictional-other-stage',stage_key:'qualified',next_step_at:earlier}),
    ]));
    expect(cardsForStage(state,'new_conversation').map(c=>c.id)).toEqual(['fictional-b-early','fictional-z-early','fictional-a-later']);
    expect(cardsForStage(state,'qualified').map(c=>c.id)).toEqual(['fictional-other-stage']);
  });
});
