import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import { permissionScope } from '../../../../web/access';
import type { Me, Role } from '../../../../web/api';
import { inTeacherScope, type Teacher } from '../../../teachers/ui/client';
import { inFamilyScope } from '../../../families/ui/client';
import { bookingFamilies, bookingFamily, bookTrial, changeTrial, getSlots, rebookTrial, writeTrials, inTrialScope, type BookingFamily, type Trial } from '../client';
import { bookingBody, placement, type Selection, type SlotQuery, type SlotResult, type Window } from '../validation';
// Preserve real permissions except in the narrowly scoped defense-in-depth tests below.
vi.mock('../../../../web/access',async importOriginal=>{
  const actual=await importOriginal<typeof import('../../../../web/access')>();
  return {...actual,permissionScope:vi.fn(actual.permissionScope)};
});
const stamp='2026-11-25T09:00:00.000Z',next='2026-11-25T10:00:00.000Z',now=new Date(next),start='2026-11-25T12:00:00.000Z',end='2026-11-25T12:30:00.000Z',sig=new AbortController().signal;
const me=(role:Role):Me=>({user:{id:'fictional-user',name:'موظف تجريبي',username:'fictional',role,totp_enabled:true,mfa_required:false},permissions:Object.keys(ROLE_GRANTS[role])});
const teacher:Teacher={id:'fictional-teacher',user_id:'fictional-teacher-account',name:'مدرس تجريبي',gender:'male',subjects:[],languages:[],max_weekly_minutes:600,active:true,updated_at:stamp};
const family:BookingFamily={id:'fictional-family',assignee_id:'fictional-user',parent_name:'أسرة تجريبية',timezone:null,stage_key:'qualified',deleted_at:null,merged_into_id:null,anonymized_at:null,contact_opt_out:false,children:[{id:'fictional-child',name:'طفل تجريبي'}]};
const child=family.children[0]!.id,side={tz:'Africa/Cairo',date:'2026-11-25',weekday:3,start:'14:00',end:'14:30',end_date:'2026-11-25'};
const window:Window={starts_at:start,ends_at:'2026-11-25T13:00:00.000Z',cairo:{...side,end:'15:00'},client:null};
const query:SlotQuery={teacher_id:teacher.id,from:'2026-11-25',days:7,duration_min:30,family_id:family.id};
const result:SlotResult={teacher_id:teacher.id,duration_min:30,bookable:true,client_tz:null,slots:[window]};
const selection:Selection={query,result,starts_at:start};
const trial=(patch:Partial<Trial>={}):Trial=>({id:'fictional-new-trial',child_id:child,family_id:family.id,teacher_id:teacher.id,status:'booked',starts_at:start,ends_at:end,duration_min:30,cairo:side,client:null,rescheduled_from_id:null,waiting_group_link:true,group_stage:'link_pending',group_link_deadline_at:next,group_link_sent_at:null,group_joined_at:null,report:null,offer_sent_at:null,created_at:stamp,updated_at:next,...patch});
const transport=(data:unknown)=>{const f=vi.fn(async (_url:string,_init?:RequestInit):Promise<Response>=>new Response(JSON.stringify(data),{status:200}));vi.stubGlobal('fetch',f);return f;};
const bodyOf=(f:ReturnType<typeof transport>)=>JSON.parse(String(f.mock.calls[0]?.[1]?.body)) as Record<string,unknown>;
const invalid={status:400,code:'validation'},forbidden={status:403,code:'forbidden'},malformed={status:500,code:'internal'};
afterEach(()=>vi.unstubAllGlobals());
describe('new booking family and teacher eligibility',()=>{
  it('filters_family_picker_to_sales_own_scope',async()=>{const other={...family,id:'fictional-other-family',assignee_id:'fictional-other-user',parent_name:'أسرة تانية'};const f=transport({families:[other,family],next_cursor:null});const p=await bookingFamilies(me('sales'),undefined,sig);expect(p.families).toEqual([{id:family.id,assignee_id:family.assignee_id,parent_name:family.parent_name}]);expect(f.mock.calls[0]?.[0]).toBe('/api/families?limit=25');});
  it('rejects_duplicate_family_ids_in_picker_response',async()=>{const f=transport({families:[family,{...family,parent_name:'اسم مختلف'}],next_cursor:null});await expect(bookingFamilies(me('owner'),undefined,sig)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);});
  it('rejects_duplicate_child_ids_in_booking_family_response',async()=>{const f=transport({family,children:[family.children[0],{...family.children[0],name:'اسم مختلف'}]});await expect(bookingFamily(me('owner'),family.id,sig)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);});
  it('uses_authoritative_pipeline_stage_for_booking_family',async()=>{const f=transport({family,children:family.children});f.mockResolvedValueOnce(new Response(JSON.stringify({family,children:family.children}),{status:200})).mockResolvedValueOnce(new Response(JSON.stringify({family_id:family.id,current:{stage_key:'disqualified'},history:[]}),{status:200}));const data=await bookingFamily(me('owner'),family.id,sig);expect(data.stage_key).toBe('disqualified');expect(f).toHaveBeenCalledTimes(2);expect(bookingBody(data,child,selection,now)).toBeNull();});
  it('rejects_pipeline_history_for_different_family',async()=>{const f=transport({family,children:family.children});f.mockResolvedValueOnce(new Response(JSON.stringify({family,children:family.children}),{status:200})).mockResolvedValueOnce(new Response(JSON.stringify({family_id:'fictional-other',current:{stage_key:'qualified'},history:[]}),{status:200}));await expect(bookingFamily(me('owner'),family.id,sig)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(2);});
  it('blocks_new_booking_for_family_outside_sales_read_scope_before_fetch',async()=>{const f=transport({trial:trial()});await expect(bookTrial(me('sales'),{...family,assignee_id:'fictional-other'},child,selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('blocks_new_booking_without_families_read_permission',async()=>{const actor=me('owner');actor.permissions=actor.permissions.filter(p=>p!=='families.read');const f=transport({trial:trial()});await expect(bookTrial(actor,family,child,selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('blocks_new_booking_without_trials_write_permission',async()=>{const f=transport({trial:trial()});await expect(bookTrial(me('marketing'),family,child,selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('rejects_empty_child_id_even_when_in_family_payload',()=>{for(const id of ['','  '])expect(bookingBody({...family,children:[{id,name:'طفل تجريبي'}]},id,selection,now)).toBeNull();});
  it('rejects_child_not_in_selected_family',async()=>{const f=transport({trial:trial()});await expect(bookTrial(me('owner'),family,'fictional-other-child',selection,teacher,sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('rejects_selection_for_different_family',async()=>{const f=transport({trial:trial()});await expect(bookTrial(me('owner'),family,child,{...selection,query:{...query,family_id:'fictional-other-family'}},teacher,sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  async function blockedFamily(patch:Partial<BookingFamily>){const f=transport({trial:trial()});await expect(bookTrial(me('owner'),{...family,...patch},child,selection,teacher,sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();}
  it('blocks_booking_for_deleted_family',async()=>blockedFamily({deleted_at:stamp}));
  it('blocks_booking_for_merged_family',async()=>blockedFamily({merged_into_id:'fictional-final'}));
  it('blocks_booking_for_anonymized_family',async()=>blockedFamily({anonymized_at:stamp}));
  it('blocks_booking_for_disqualified_family',async()=>blockedFamily({stage_key:'disqualified'}));
  it('does_not_block_booking_only_because_family_is_lost',async()=>{const f=transport({trial:trial()});expect(await bookTrial(me('owner'),{...family,stage_key:'lost'},child,selection,teacher,sig,now)).toEqual(trial());expect(f).toHaveBeenCalledTimes(1);});
  it('blocks_booking_for_inactive_teacher_even_with_bookable_slots',async()=>{const f=transport({trial:trial()});await expect(bookTrial(me('owner'),family,child,selection,{...teacher,active:false},sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('blocks_booking_for_teacher_without_linked_account_even_with_bookable_slots',async()=>{const f=transport({trial:trial()});await expect(bookTrial(me('owner'),family,child,selection,{...teacher,user_id:null},sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('blocks_booking_for_teacher_different_from_selected_slots',async()=>{const f=transport({trial:trial()});await expect(bookTrial(me('owner'),family,child,selection,{...teacher,id:'fictional-other'},sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('blocks_booking_for_non_bookable_teacher',async()=>{const f=transport({trial:trial()});await expect(bookTrial(me('owner'),family,child,{...selection,result:{...result,bookable:false}},teacher,sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
});
describe('slot queries and placement validation',()=>{
  async function invalidQuery(patch:Partial<SlotQuery>){const f=transport(result);await expect(getSlots(me('owner'),{...query,...patch},null,family,sig)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();}
  it('rejects_empty_teacher_id_in_slot_query_before_fetch',async()=>{await invalidQuery({teacher_id:''});await invalidQuery({teacher_id:'  '});});
  it('rejects_invalid_slot_search_date',async()=>invalidQuery({from:'2026-02-30'}));
  it('rejects_duration_below_contract_minimum',async()=>invalidQuery({duration_min:14}));
  it('rejects_duration_above_contract_maximum',async()=>invalidQuery({duration_min:121}));
  it('rejects_fractional_trial_duration',async()=>invalidQuery({duration_min:30.5}));
  it('rejects_empty_slot_search_duration',async()=>invalidQuery({duration_min:0}));
  it('rejects_slot_search_over_14_days',async()=>invalidQuery({days:15}));
  it('rejects_slot_search_below_one_day',async()=>invalidQuery({days:0}));
  it('rejects_fractional_slot_search_days',async()=>invalidQuery({days:1.5}));
  it('rejects_empty_family_id_in_slot_query',async()=>invalidQuery({family_id:'  '}));
  it('rejects_invalid_client_timezone_in_slot_query',async()=>invalidQuery({family_id:undefined,client_tz:'fictional-zone'}));
  it('never_sends_family_id_and_client_tz_together',async()=>{await invalidQuery({client_tz:'America/New_York'});const f=transport(result);expect(await getSlots(me('owner'),query,null,family,sig)).toEqual(result);const p=new URL(f.mock.calls[0]![0],'https://fictional.test').searchParams;expect(p.get('family_id')).toBe(family.id);expect(p.has('client_tz')).toBe(false);});
  it('blocks_family_slot_search_outside_sales_read_scope_before_fetch',async()=>{const f=transport(result);await expect(getSlots(me('sales'),query,null,{...family,assignee_id:'fictional-other'},sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('blocks_family_slot_search_without_matching_family_proof',async()=>{const f=transport(result);await expect(getSlots(me('owner'),query,null,{...family,id:'fictional-other'},sig)).rejects.toMatchObject(forbidden);await expect(getSlots(me('owner'),query,null,null,sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('blocks_foreign_teacher_slot_search_before_fetch',async()=>{const f=transport(result),own={...teacher,id:'fictional-own-teacher',user_id:'fictional-user'};await expect(getSlots(me('teacher'),{...query,family_id:undefined},own,null,sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('rejects_slot_response_for_different_teacher',async()=>{const f=transport({...result,teacher_id:'fictional-other'});await expect(getSlots(me('owner'),query,null,family,sig)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);});
  it('rejects_slot_response_for_different_duration',async()=>{const f=transport({...result,duration_min:45});await expect(getSlots(me('owner'),query,null,family,sig)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);});
  it('accepts_non_bookable_response_without_duration',async()=>{transport({teacher_id:teacher.id,bookable:false,client_tz:null,slots:[]});expect(await getSlots(me('owner'),query,null,family,sig)).toEqual({...result,bookable:false,duration_min:null,slots:[]});});
  it('rejects_non_bookable_response_containing_windows',async()=>{transport({...result,bookable:false});await expect(getSlots(me('owner'),query,null,family,sig)).rejects.toMatchObject(malformed);});
  it('rejects_slot_response_for_different_explicit_client_zone',async()=>{transport(result);await expect(getSlots(me('owner'),{...query,family_id:undefined,client_tz:'America/New_York'},null,null,sig)).rejects.toMatchObject(malformed);});
  it('rejects_duplicate_free_windows_in_slot_response',async()=>{transport({...result,slots:[window,window]});await expect(getSlots(me('owner'),query,null,family,sig)).rejects.toMatchObject(malformed);});
  it('rejects_free_window_shorter_than_requested_duration',async()=>{transport({...result,slots:[{...window,ends_at:'2026-11-25T12:29:00.000Z'}]});await expect(getSlots(me('owner'),query,null,family,sig)).rejects.toMatchObject(malformed);});
  it('rejects_window_client_zone_inconsistent_with_slot_response',async()=>{transport({...result,slots:[{...window,client:{...side,tz:'America/New_York'}}]});await expect(getSlots(me('owner'),query,null,family,sig)).rejects.toMatchObject(malformed);});
  it('orders_free_windows_by_start_then_end',async()=>{const a=window,b={...window,ends_at:'2026-11-25T13:30:00.000Z'},c={...window,starts_at:'2026-11-25T15:00:00.000Z',ends_at:'2026-11-25T16:00:00.000Z'};transport({...result,slots:[c,b,a]});expect((await getSlots(me('owner'),query,null,family,sig)).slots).toEqual([a,b,c]);});
  it('rejects_selected_slot_result_for_different_teacher',()=>expect(placement({...selection,result:{...result,teacher_id:'fictional-other'}},now)).toBeNull());
  it('rejects_selected_slot_result_for_different_duration',()=>expect(placement({...selection,result:{...result,duration_min:45}},now)).toBeNull());
  it('rejects_trial_start_outside_selected_window',()=>expect(placement({...selection,starts_at:'2026-11-25T11:59:00.000Z'},now)).toBeNull());
  it('rejects_trial_end_outside_selected_window',()=>{expect(placement({...selection,starts_at:'2026-11-25T12:31:00.000Z'},now)).toBeNull();expect(placement({...selection,starts_at:'2026-11-25T12:30:00.000Z'},now)).not.toBeNull();});
  it('rejects_trial_start_at_or_before_now',()=>{const prior={...window,starts_at:'2026-11-25T09:00:00.000Z'},s={...selection,result:{...result,slots:[prior]}};expect(placement({...s,starts_at:next},now)).toBeNull();expect(placement({...s,starts_at:'2026-11-25T09:59:00.000Z'},now)).toBeNull();});
  it('rejects_trial_start_with_seconds_or_milliseconds',()=>{for(const v of ['2026-11-25T12:00:01.000Z','2026-11-25T12:00:00.001Z'])expect(placement({...selection,starts_at:v},now)).toBeNull();});
  it('rejects_trial_start_without_explicit_utc',()=>{for(const v of ['2026-11-25T14:00:00.000+02:00','2026-11-25T12:00',''])expect(placement({...selection,starts_at:v},now)).toBeNull();});
});
describe('booking and rebooking acknowledgements',()=>{
  it('omits_expected_updated_at_and_family_id_on_new_booking',async()=>{const f=transport({trial:trial()});expect(await bookTrial(me('owner'),family,child,selection,teacher,sig,now)).toEqual(trial());expect(f.mock.calls[0]?.[0]).toBe('/api/trials');expect(f.mock.calls[0]?.[1]?.method).toBe('POST');expect(bodyOf(f)).toEqual({child_id:child,teacher_id:teacher.id,starts_at:start,duration_min:30});});
  async function badBook(patch:Partial<Trial>){const f=transport({trial:trial(patch)});await expect(bookTrial(me('owner'),family,child,selection,teacher,sig,now)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);}
  it('rejects_booking_ack_for_different_child',async()=>badBook({child_id:'fictional-other'}));
  it('rejects_booking_ack_for_different_family',async()=>badBook({family_id:'fictional-other'}));
  it('rejects_booking_ack_for_different_teacher',async()=>badBook({teacher_id:'fictional-other'}));
  it('rejects_booking_ack_for_different_start',async()=>badBook({starts_at:'2026-11-25T12:01:00.000Z',ends_at:'2026-11-25T12:31:00.000Z'}));
  it('rejects_booking_ack_for_different_duration',async()=>badBook({duration_min:45,ends_at:'2026-11-25T12:45:00.000Z'}));
  it('rejects_booking_ack_without_booked_status',async()=>badBook({status:'attended'}));
  it('rejects_new_booking_ack_with_rescheduled_from_id',async()=>badBook({rescheduled_from_id:'fictional-old'}));
  it('rejects_booking_ack_without_valid_version',async()=>badBook({updated_at:''}));
  const old=trial({id:'fictional-original',status:'no_show',updated_at:stamp}),replacement=trial({rescheduled_from_id:old.id}),s={...selection,query:{...query,family_id:undefined}};
  it('sends_original_version_on_rebook_without_unrelated_child_or_family_fields',async()=>{const f=transport({trial:replacement});expect(await rebookTrial(me('sales'),old,null,[],null,s,teacher,sig,now)).toEqual(replacement);expect(f.mock.calls[0]?.[0]).toBe('/api/trials/'+old.id+'/rebook');expect(f.mock.calls[0]?.[1]?.method).toBe('POST');expect(bodyOf(f)).toEqual({teacher_id:teacher.id,starts_at:start,duration_min:30,expected_updated_at:stamp});});
  it('rejects_rebook_with_missing_version_before_fetch',async()=>{const f=transport({trial:replacement});await expect(rebookTrial(me('sales'),{...old,updated_at:''},null,[],null,s,teacher,sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('rejects_rebook_with_inactive_teacher_before_fetch',async()=>{const f=transport({trial:replacement});await expect(rebookTrial(me('sales'),old,null,[],null,s,{...teacher,active:false},sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('rejects_rebook_with_unlinked_teacher_before_fetch',async()=>{const f=transport({trial:replacement});await expect(rebookTrial(me('sales'),old,null,[],null,s,{...teacher,user_id:null},sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('rejects_rebook_with_mismatched_selected_teacher_before_fetch',async()=>{const f=transport({trial:replacement});await expect(rebookTrial(me('sales'),old,null,[],null,s,{...teacher,id:'fictional-other'},sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('rejects_rebook_family_slot_query_outside_family_read_scope',async()=>{const f=transport({trial:replacement});await expect(rebookTrial(me('sales'),old,null,[],{...family,assignee_id:'fictional-other'},selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('rejects_rebook_using_unverified_family_slot_query',async()=>{const f=transport({trial:replacement});await expect(rebookTrial(me('sales'),old,null,[],null,selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('rejects_rebook_outside_free_window_before_fetch',async()=>{const f=transport({trial:replacement});await expect(rebookTrial(me('sales'),old,null,[],null,{...s,starts_at:'2026-11-25T12:31:00.000Z'},teacher,sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  async function badRebook(patch:Partial<Trial>){const f=transport({trial:{...replacement,...patch}});await expect(rebookTrial(me('sales'),old,null,[],null,s,teacher,sig,now)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);}
  it('rejects_rebook_ack_reusing_original_trial_id',async()=>badRebook({id:old.id}));
  it('rejects_rebook_ack_with_wrong_rescheduled_from_id',async()=>badRebook({rescheduled_from_id:'fictional-other'}));
  it('rejects_rebook_ack_for_different_child',async()=>badRebook({child_id:'fictional-other'}));
  it('rejects_rebook_ack_for_different_family',async()=>badRebook({family_id:'fictional-other'}));
  it('rejects_rebook_ack_for_different_teacher',async()=>badRebook({teacher_id:'fictional-other'}));
  it('rejects_rebook_ack_for_different_start',async()=>badRebook({starts_at:'2026-11-25T12:01:00.000Z',ends_at:'2026-11-25T12:31:00.000Z'}));
  it('rejects_rebook_ack_for_different_duration',async()=>badRebook({duration_min:45,ends_at:'2026-11-25T12:45:00.000Z'}));
  it('rejects_rebook_ack_without_booked_status',async()=>badRebook({status:'no_show'}));
  it('rejects_rebook_ack_without_valid_version',async()=>badRebook({updated_at:''}));
});

describe('isolated redundant authorization and required-input guards',()=>{
  it('denies_foreign_trial_action_with_simulated_write_grant_before_fetch',async()=>{
    const actor=me('teacher'),own={...teacher,id:'fictional-own-teacher',user_id:actor.user.id},old=trial(),f=transport({trial:{...old,status:'cancelled'}});
    actor.permissions.push('trials.write');
    const actual=await vi.importActual<typeof import('../../../../web/access')>('../../../../web/access');
    await vi.mocked(permissionScope).withImplementation((m,p)=>m===actor&&p==='trials.write'?'all':actual.permissionScope(m,p),async()=>{
      expect(writeTrials(actor)).toBe(true);expect(inTrialScope(actor,old,own)).toBe(false);
      await expect(changeTrial(actor,old,own,{kind:'cancel'},sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();
    });
  });
  it('denies_foreign_trial_rebook_with_simulated_write_grant_before_fetch',async()=>{
    const actor=me('teacher'),own={...teacher,id:'fictional-own-teacher',user_id:actor.user.id},old=trial({id:'fictional-original'}),f=transport({trial:{...trial(),teacher_id:own.id,rescheduled_from_id:old.id}});
    const s={...selection,query:{...query,teacher_id:own.id,family_id:undefined},result:{...result,teacher_id:own.id}};
    actor.permissions.push('trials.write');
    const actual=await vi.importActual<typeof import('../../../../web/access')>('../../../../web/access');
    await vi.mocked(permissionScope).withImplementation((m,p)=>m===actor&&p==='trials.write'?'all':actual.permissionScope(m,p),async()=>{
      expect(writeTrials(actor)).toBe(true);expect(inTrialScope(actor,old,own)).toBe(false);
      await expect(rebookTrial(actor,old,own,[],null,s,own,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();
    });
  });
  it('blocks_booking_family_loader_without_teachers_read_permission',async()=>{const actor=me('owner');actor.permissions=actor.permissions.filter(p=>p!=='teachers.read');const f=transport({families:[family],next_cursor:null});await expect(bookingFamilies(actor,undefined,sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('rejects_booking_for_teacher_outside_simulated_own_read_scope',async()=>{
    const actor=me('owner'),f=transport({trial:trial()}),actual=await vi.importActual<typeof import('../../../../web/access')>('../../../../web/access');
    await vi.mocked(permissionScope).withImplementation((m,p)=>m===actor&&p==='teachers.read'?'own':actual.permissionScope(m,p),async()=>{
      await expect(bookTrial(actor,family,child,selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();
    });
  });
  it('rejects_rebook_for_teacher_outside_simulated_own_read_scope',async()=>{
    const actor=me('owner'),old=trial({id:'fictional-original'}),f=transport({trial:{...trial(),rescheduled_from_id:old.id}}),s={...selection,query:{...query,family_id:undefined}},actual=await vi.importActual<typeof import('../../../../web/access')>('../../../../web/access');
    await vi.mocked(permissionScope).withImplementation((m,p)=>m===actor&&p==='teachers.read'?'own':actual.permissionScope(m,p),async()=>{
      await expect(rebookTrial(actor,old,null,[],null,s,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();
    });
  });
  it('rejects_placement_with_invalid_slot_query_even_when_windows_fit',()=>expect(placement({...selection,query:{...query,days:15}},now)).toBeNull());
  it('blocks_rebook_for_invalid_status_before_fetch',async()=>{const old=trial({id:'fictional-original',status:'attended'}),f=transport({trial:{...trial(),rescheduled_from_id:old.id}});await expect(rebookTrial(me('owner'),old,null,[],family,selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('blocks_rebook_for_known_replacement_before_fetch',async()=>{const old=trial({id:'fictional-original',status:'no_show'}),replacement=trial({rescheduled_from_id:old.id}),f=transport({trial:replacement});await expect(rebookTrial(me('owner'),old,null,[replacement],family,selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('blocks_rebook_for_known_closed_family_before_fetch',async()=>{const old=trial({id:'fictional-original'}),f=transport({trial:{...trial(),rescheduled_from_id:old.id}});await expect(rebookTrial(me('owner'),old,null,[],{...family,stage_key:'disqualified'},selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('blocks_rebook_without_trials_write_permission_before_fetch',async()=>{const old=trial({id:'fictional-original'}),f=transport({trial:{...trial(),rescheduled_from_id:old.id}});await expect(rebookTrial(me('marketing'),old,null,[],family,selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
});

it('rejects_rebook_with_empty_original_trial_id_before_fetch',async()=>{const old=trial({id:'',status:'booked'}),f=transport({trial:trial()}),s={...selection,query:{...query,family_id:undefined}};await expect(rebookTrial(me('owner'),old,null,[],null,s,teacher,sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
it('rejects_noncanonical_utc_date_even_when_normalized_instant_fits',()=>{const w={...window,starts_at:'2026-12-01T12:00:00.000Z',ends_at:'2026-12-01T13:00:00.000Z'},s={...selection,query:{...query,from:'2026-12-01'},result:{...result,slots:[w]},starts_at:'2026-11-31T12:00:00.000Z'};expect(placement(s,now)).toBeNull();});

describe('isolated trial permissions at request boundary',()=>{
  it('rejects_slot_search_without_trials_read_before_fetch',async()=>{
    const actor=me('owner'),q={...query,family_id:undefined},f=transport(result);
    actor.permissions=actor.permissions.filter(p=>p!=='trials.read');
    // Equivalent guard: inTrialScope itself requires the same trials.read scope.
    expect(permissionScope(actor,'trials.read')).toBeNull();expect(inTrialScope(actor,q,null)).toBe(false);
    await expect(getSlots(actor,q,null,null,sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();
    actor.permissions.push('trials.read');
    expect(inTrialScope(actor,q,null)).toBe(true);expect(await getSlots(actor,q,null,null,sig)).toEqual(result);expect(f).toHaveBeenCalledTimes(1);
  });
  it('blocks_booking_without_trials_write_even_when_family_and_teacher_scopes_allow',async()=>{
    const actor=me('sales'),f=transport({trial:trial()});
    actor.permissions=actor.permissions.filter(p=>p!=='trials.write');
    expect(permissionScope(actor,'trials.write')).toBeNull();expect(permissionScope(actor,'trials.read')).toBe('all');
    expect(inFamilyScope(actor,family)).toBe(true);expect(inTeacherScope(actor,teacher)).toBe(true);
    expect(bookingBody(family,child,selection,now)).not.toBeNull();
    await expect(bookTrial(actor,family,child,selection,teacher,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();
    actor.permissions.push('trials.write');
    expect(await bookTrial(actor,family,child,selection,teacher,sig,now)).toEqual(trial());expect(f).toHaveBeenCalledTimes(1);
  });
});
