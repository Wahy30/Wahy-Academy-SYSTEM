import { afterEach, describe, expect, it, vi } from 'vitest';
import { permissionScope } from '../../../../web/access';
import type { Me, Role } from '../../../../web/api';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Teacher } from '../../../teachers/ui/client';
import { bookingFamily, canAct, canRebook, changeTrial, getTrial, listTrials, type Action, type BookingFamily, type Trial } from '../client';
import { actionBody, defaultList, reportBody, type ListQuery } from '../validation';
vi.mock('../../../../web/access',async importOriginal=>{
  const actual=await importOriginal<typeof import('../../../../web/access')>();
  return {...actual,permissionScope:vi.fn(actual.permissionScope)};
});
const stamp='2026-11-25T10:00:00.000Z',next='2026-11-25T11:00:00.000Z',now=new Date('2026-11-25T14:00:00.000Z'),sig=new AbortController().signal;
const me=(role:Role):Me=>({user:{id:'fictional-user',name:'موظف تجريبي',username:'fictional',role,totp_enabled:true,mfa_required:false},permissions:Object.keys(ROLE_GRANTS[role])});
const own:Teacher={id:'fictional-teacher',user_id:'fictional-user',name:'مدرس تجريبي',gender:'male',subjects:[],languages:[],max_weekly_minutes:600,active:true,updated_at:stamp};
const side={tz:'Africa/Cairo',date:'2026-11-25',weekday:3,start:'14:00',end:'14:30',end_date:'2026-11-25'};
const trial=(patch:Partial<Trial>={}):Trial=>({id:'fictional-trial',family_id:'fictional-family',child_id:'fictional-child',teacher_id:own.id,status:'booked',starts_at:'2026-11-25T12:00:00.000Z',ends_at:'2026-11-25T12:30:00.000Z',duration_min:30,cairo:side,client:null,rescheduled_from_id:null,waiting_group_link:true,group_stage:'link_pending',group_link_deadline_at:next,group_link_sent_at:null,group_joined_at:null,report:null,offer_sent_at:null,created_at:stamp,updated_at:stamp,...patch});
const attended=(patch:Partial<Trial>={}):Trial=>trial({status:'attended',waiting_group_link:false,group_stage:null,group_link_deadline_at:null,...patch});
const family:BookingFamily={id:'fictional-family',assignee_id:'fictional-other-user',parent_name:'أسرة تجريبية',timezone:null,stage_key:'qualified',deleted_at:null,merged_into_id:null,anonymized_at:null,contact_opt_out:false,children:[{id:'fictional-child',name:'طفل تجريبي'}]};
const report={level_key:'beginner',plan:'خطة تجريبية',lessons_per_week:3,submitted_at:next};
const reportAction:Action={kind:'report',level_key:'beginner',plan:'خطة تجريبية',lessons_per_week:3};
const q=(patch:Partial<ListQuery>={}):ListQuery=>({...defaultList(now),...patch});
const transport=(data:unknown)=>{const f=vi.fn(async (_url:string,_init?:RequestInit):Promise<Response>=>new Response(JSON.stringify(data),{status:200}));vi.stubGlobal('fetch',f);return f;};
const bodyOf=(f:ReturnType<typeof transport>)=>JSON.parse(String(f.mock.calls[0]?.[1]?.body)) as Record<string,unknown>;
const forbidden={status:403,code:'forbidden'},invalid={status:400,code:'validation'},missing={status:404,code:'not_found'},malformed={status:500,code:'internal'};
afterEach(()=>vi.unstubAllGlobals());
describe('trial query and scope guards',()=>{
  it('does_not_fetch_trials_without_read_permission',async()=>{const actor=me('owner');actor.permissions=actor.permissions.filter(p=>p!=='trials.read');const f=transport({trials:[]});await expect(listTrials(actor,q(),null,sig)).rejects.toMatchObject(forbidden);await expect(getTrial(actor,trial().id,null,sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('requires_verified_own_teacher_before_trial_list_fetch',async()=>{const f=transport({trials:[]});for(const t of [null,{...own,user_id:'fictional-other-user'}])await expect(listTrials(me('teacher'),q(),t,sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('requires_verified_own_teacher_before_trial_detail_fetch',async()=>{const f=transport({trial:trial()});for(const t of [null,{...own,user_id:'fictional-other-user'}])await expect(getTrial(me('teacher'),trial().id,t,sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('rejects_trial_list_filter_for_another_teacher_before_fetch',async()=>{const f=transport({trials:[]});await expect(listTrials(me('teacher'),q({teacher_id:'fictional-other-teacher'}),own,sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('filters_other_teacher_trials_from_own_scope',async()=>{const a=trial(),b=trial({id:'fictional-other',teacher_id:'fictional-other-teacher'});transport({trials:[b,a]});expect(await listTrials(me('teacher'),q(),own,sig)).toEqual([a]);});
  it('rejects_trial_detail_outside_teacher_scope',async()=>{const t=trial({teacher_id:'fictional-other-teacher'}),f=transport({trial:t});await expect(getTrial(me('teacher'),t.id,own,sig)).rejects.toMatchObject(missing);expect(f).toHaveBeenCalledTimes(1);});
  it('rejects_trial_detail_with_wrong_id',async()=>{const f=transport({trial:trial()});await expect(getTrial(me('owner'),'fictional-other-trial',null,sig)).rejects.toMatchObject(missing);expect(f).toHaveBeenCalledTimes(1);});
  it('rejects_empty_trial_detail_id_before_fetch',async()=>{const f=transport({trial:trial()});for(const id of ['','  '])await expect(getTrial(me('owner'),id,null,sig)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('does_not_filter_sales_all_trials_by_family_assignee',async()=>{const a=trial(),b=trial({id:'fictional-b',family_id:'fictional-unassigned-family'});const f=transport({trials:[a,b]});expect(await listTrials(me('sales'),q(),null,sig)).toEqual([b,a]);expect(f).toHaveBeenCalledTimes(1);});
  it('orders_trials_by_start_then_id',async()=>{const a=trial({id:'fictional-a'}),b=trial({id:'fictional-b'}),c=trial({id:'fictional-c',starts_at:'2026-11-25T13:00:00.000Z',ends_at:'2026-11-25T13:30:00.000Z'});transport({trials:[c,b,a]});expect(await listTrials(me('owner'),q(),null,sig)).toEqual([a,b,c]);});
  it('rejects_duplicate_trial_ids_in_list_response',async()=>{const a=trial(),f=transport({trials:[a,{...a,teacher_id:'fictional-other-teacher'}]});await expect(listTrials(me('owner'),q(),null,sig)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);});
  async function invalidQuery(patch:Partial<ListQuery>){const f=transport({trials:[]});await expect(listTrials(me('owner'),q(patch),null,sig)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();}
  it('rejects_trial_list_limit_over_200',async()=>invalidQuery({limit:201}));
  it('rejects_trial_list_limit_below_one',async()=>invalidQuery({limit:0}));
  it('rejects_fractional_trial_list_limit',async()=>invalidQuery({limit:1.5}));
  it('rejects_unknown_trial_status_filter',async()=>invalidQuery({status:'unknown'}));
  it('rejects_invalid_trial_list_from_date',async()=>invalidQuery({from:'2026-11-00'}));
  it('rejects_invalid_trial_list_to_date',async()=>invalidQuery({to:'2026-13-01'}));
  it('rejects_reversed_or_equal_trial_list_dates',async()=>{await invalidQuery({to:'2026-11-24'});await invalidQuery({to:'2026-11-25'});});
  it('rejects_invalid_waiting_group_filter',async()=>invalidQuery({waiting_group_link:'false'}));
  it('rejects_whitespace_teacher_filter',async()=>invalidQuery({teacher_id:'  '}));
  it('rejects_whitespace_family_filter',async()=>invalidQuery({family_id:'  '}));
  it('sends_valid_trial_list_filters_without_invented_values',async()=>{const f=transport({trials:[]});await listTrials(me('owner'),q({status:'booked',teacher_id:own.id,family_id:family.id,waiting_group_link:'true',limit:200}),null,sig);const u=new URL(f.mock.calls[0]![0],'https://fictional.test');expect(Object.fromEntries(u.searchParams)).toEqual({from:'2026-11-25',to:'2026-12-02',limit:'200',status:'booked',teacher_id:own.id,family_id:family.id,waiting_group_link:'true'});});
  it('filters_mismatched_teacher_rows_from_trial_list',async()=>{const a=trial(),b=trial({id:'fictional-other',teacher_id:'fictional-other-teacher'});transport({trials:[a,b]});expect(await listTrials(me('owner'),q({teacher_id:own.id}),null,sig)).toEqual([a]);});
  it('filters_mismatched_status_rows_from_trial_list',async()=>{const a=trial(),b=attended({id:'fictional-other'});transport({trials:[a,b]});expect(await listTrials(me('owner'),q({status:'booked'}),null,sig)).toEqual([a]);});
  it('filters_non_waiting_rows_from_trial_list',async()=>{const a=trial(),b=trial({id:'fictional-other',waiting_group_link:false,group_stage:'joined'});transport({trials:[a,b]});expect(await listTrials(me('owner'),q({waiting_group_link:'true'}),null,sig)).toEqual([a]);});
  it('filters_rows_outside_cairo_list_date_range',async()=>{const a=trial(),b=trial({id:'fictional-before',cairo:{...side,date:'2026-11-24',end_date:'2026-11-24'}}),c=trial({id:'fictional-end',cairo:{...side,date:'2026-12-02',end_date:'2026-12-02'}});transport({trials:[a,b,c]});expect(await listTrials(me('owner'),q(),null,sig)).toEqual([a]);});
  it('uses_cairo_today_for_unconfirmed_seven_day_default',()=>{const d=defaultList(new Date('2026-11-25T22:30:00.000Z'));expect(d.from).toBe('2026-11-26');expect(d.to).toBe('2026-12-03');});
  it('does_not_load_family_details_for_teacher',async()=>{const f=transport({});await expect(bookingFamily(me('teacher'),family.id,sig)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  it('does_not_resolve_family_names_outside_sales_read_scope',async()=>{const f=transport({family:{...family,stage_key:'qualified'},children:[]});await expect(bookingFamily(me('sales'),family.id,sig)).rejects.toMatchObject(missing);expect(f).toHaveBeenCalledTimes(1);});
  it('marketing_client_discards_report_free_text_and_details',async()=>{const t=attended({report});transport({trial:t});const result=await getTrial(me('marketing'),t.id,null,sig);expect(result.report).toEqual({level_key:null,plan:null,lessons_per_week:null,submitted_at:next});expect(JSON.stringify(result)).not.toContain(report.plan);});
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it('sales accepts an explicitly hidden report plan without dropping the trial',async()=>{const t=attended({report:{...report,plan:null}});transport({trial:t});expect((await getTrial(me('sales'),t.id,null,sig)).report).toEqual(t.report);});
  it('does_not_display_or_submit_redacted_report_plan',async()=>{const t=attended({report:{...report,plan:'[REDACTED]'}});const f=transport({trial:t});const r=await getTrial(me('owner'),t.id,null,sig);expect(r.report?.plan).toBeNull();expect(reportBody('beginner','[REDACTED]',3)).toBeNull();f.mockClear();await expect(changeTrial(me('owner'),r,null,reportAction,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
});
describe('action authorization and required fields',()=>{
  async function blocked(actor:Me,t:Trial,a:Action,teacher:Teacher|null=null){const f=transport({trial:t});await expect(changeTrial(actor,t,teacher,a,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();}
  it('blocks_trial_writes_for_marketing',async()=>blocked(me('marketing'),trial(),{kind:'cancel'}));
  it('blocks_attendance_for_teacher_even_with_report_permission',async()=>blocked(me('teacher'),trial(),{kind:'attendance',status:'attended'},own));
  it('blocks_attendance_before_trial_start',async()=>blocked(me('sales'),trial({starts_at:'2026-11-26T12:00:00.000Z'}),{kind:'attendance',status:'attended'}));
  it('blocks_attendance_for_non_booked_trial',async()=>blocked(me('owner'),attended(),{kind:'attendance',status:'no_show'}));
  it('blocks_group_update_for_non_booked_trial',async()=>blocked(me('owner'),attended(),{kind:'group',group_joined:true}));
  it('blocks_cancel_for_non_booked_trial',async()=>blocked(me('owner'),attended(),{kind:'cancel'}));
  it('blocks_offer_before_attendance',async()=>blocked(me('sales'),trial(),{kind:'offer'}));
  it('blocks_duplicate_offer_when_offer_sent_at_exists',async()=>blocked(me('sales'),attended({offer_sent_at:next}),{kind:'offer'}));
  it('blocks_report_without_trials_report_permission',async()=>blocked(me('sales'),attended(),reportAction));
  it('blocks_report_for_non_attended_trial',async()=>blocked(me('teacher'),trial(),reportAction,own));
  it('blocks_report_for_inactive_own_teacher',async()=>blocked(me('teacher'),attended(),reportAction,{...own,active:false}));
  it('blocks_teacher_report_after_offer_sent',async()=>blocked(me('teacher'),attended({offer_sent_at:next}),reportAction,own));
  it('blocks_report_for_foreign_teacher_before_any_request',async()=>blocked(me('teacher'),attended({teacher_id:'fictional-other-teacher'}),reportAction,own));
  it('allows_admin_report_edit_after_offer_sent',async()=>{const old=attended({offer_sent_at:next}),ack={...old,report,updated_at:next};const f=transport({trial:ack});expect(await changeTrial(me('admin'),old,null,reportAction,sig,now)).toEqual(ack);expect(f).toHaveBeenCalledTimes(1);});
  it('allows_sales_trial_action_without_readable_family',async()=>{const old=trial(),ack=trial({status:'cancelled',updated_at:next}),f=transport({trial:ack});expect(await changeTrial(me('sales'),old,null,{kind:'cancel'},sig,now)).toEqual(ack);expect(f.mock.calls.map(c=>c[0])).toEqual(['/api/trials/'+old.id+'/cancel']);});
  it('blocks_rebook_for_attended_cancelled_or_rescheduled_trial',()=>{for(const status of ['attended','cancelled','rescheduled'] as const)expect(canRebook(me('owner'),trial({status}),null,[])).toBe(false);expect(canRebook(me('owner'),trial({status:'no_show'}),null,[])).toBe(true);});
  it('blocks_rebook_when_replacement_is_already_known',()=>{const old=trial();expect(canRebook(me('owner'),old,null,[trial({id:'fictional-new',rescheduled_from_id:old.id})])).toBe(false);});
  it('blocks_rebook_for_known_closed_family',()=>{const old=trial();expect(canRebook(me('owner'),old,null,[],{...family,anonymized_at:stamp})).toBe(false);expect(canRebook(me('sales'),old,null,[],null)).toBe(true);});
  it('rejects_unknown_report_level_key',()=>expect(reportBody('unknown','خطة تجريبية',3)).toBeNull());
  it('rejects_empty_trimmed_report_plan',()=>{expect(reportBody('beginner','خطة تجريبية',3)).not.toBeNull();for(const p of ['',' \n\t '])expect(reportBody('beginner',p,3)).toBeNull();});
  it('rejects_report_plan_over_2000_trimmed_characters',()=>{expect(reportBody('beginner',' '+'x'.repeat(2000)+' ',3)?.plan.length).toBe(2000);expect(reportBody('beginner',' '+'x'.repeat(2001)+' ',3)).toBeNull();});
  it('rejects_invalid_report_lessons_per_week',()=>{for(const n of [0,8,1.5,NaN])expect(reportBody('beginner','خطة تجريبية',n)).toBeNull();for(const n of [1,7])expect(reportBody('beginner','خطة تجريبية',n)).not.toBeNull();});
  it('rejects_group_action_without_any_true_flag',async()=>{const f=transport({trial:trial()});await expect(changeTrial(me('owner'),trial(),null,{kind:'group',group_link_sent:false,group_joined:false},sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('rejects_invalid_attendance_status_before_fetch',async()=>{const f=transport({trial:trial()});await expect(changeTrial(me('owner'),trial(),null,{kind:'attendance',status:'booked'} as unknown as Action,sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
  it('rejects_missing_or_invalid_trial_write_version',async()=>{const f=transport({trial:trial()});for(const v of ['','not-a-version'])await expect(changeTrial(me('owner'),trial({updated_at:v}),null,{kind:'cancel'},sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
});
describe('action request versions and semantic acknowledgements',()=>{
  async function successful(old:Trial,a:Action,ack:Trial,body:Record<string,unknown>){const f=transport({trial:ack});expect(await changeTrial(me('owner'),old,null,a,sig,now)).toEqual(ack);expect(f).toHaveBeenCalledTimes(1);expect(f.mock.calls[0]?.[0]).toBe('/api/trials/'+old.id+'/'+a.kind);expect(f.mock.calls[0]?.[1]?.method).toBe('POST');expect(bodyOf(f)).toEqual({expected_updated_at:old.updated_at,...body});}
  it('sends_current_version_on_attendance',async()=>successful(trial(),{kind:'attendance',status:'attended'},attended({updated_at:next}),{status:'attended'}));
  it('sends_current_version_on_group_link',async()=>successful(trial(),{kind:'group',group_link_sent:true},trial({group_link_sent_at:next,group_stage:'join_pending',updated_at:next}),{group_link_sent:true}));
  it('sends_current_version_on_group_join',async()=>successful(trial(),{kind:'group',group_joined:true},trial({group_link_sent_at:next,group_joined_at:next,waiting_group_link:false,group_stage:'joined',updated_at:next}),{group_joined:true}));
  it('sends_current_version_on_cancel',async()=>successful(trial(),{kind:'cancel'},trial({status:'cancelled',updated_at:next}),{}));
  it('sends_current_version_on_offer',async()=>successful(attended(),{kind:'offer'},attended({offer_sent_at:next,updated_at:next}),{}));
  it('sends_current_version_and_trimmed_plan_on_report',async()=>successful(attended(),{...reportAction,kind:'report',level_key:'beginner',plan:' خطة تجريبية ',lessons_per_week:3},attended({report,updated_at:next}),{level_key:'beginner',plan:'خطة تجريبية',lessons_per_week:3}));
  it('sends_both_true_group_flags_without_unrelated_fields',()=>expect(actionBody(trial(),{kind:'group',group_joined:true,group_link_sent:true})).toEqual({expected_updated_at:stamp,group_joined:true,group_link_sent:true}));
  async function badAck(old:Trial,a:Action,ack:Trial){const f=transport({trial:ack});await expect(changeTrial(me('owner'),old,null,a,sig,now)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);}
  const cancel:Action={kind:'cancel'},cancelled=trial({status:'cancelled',updated_at:next});
  it('rejects_trial_action_ack_for_different_trial_id',async()=>badAck(trial(),cancel,{...cancelled,id:'fictional-other'}));
  it('rejects_trial_action_ack_for_different_child',async()=>badAck(trial(),cancel,{...cancelled,child_id:'fictional-other'}));
  it('rejects_trial_action_ack_for_different_family',async()=>badAck(trial(),cancel,{...cancelled,family_id:'fictional-other'}));
  it('rejects_trial_action_ack_for_different_teacher',async()=>badAck(trial(),cancel,{...cancelled,teacher_id:'fictional-other'}));
  it('rejects_trial_action_ack_for_different_start',async()=>badAck(trial(),cancel,{...cancelled,starts_at:'2026-11-25T13:00:00.000Z',ends_at:'2026-11-25T13:30:00.000Z'}));
  it('rejects_trial_action_ack_for_different_duration',async()=>badAck(trial(),cancel,{...cancelled,duration_min:45,ends_at:'2026-11-25T12:45:00.000Z'}));
  it('rejects_attendance_ack_with_wrong_status',async()=>badAck(trial(),{kind:'attendance',status:'attended'},trial({status:'no_show'})));
  it('rejects_group_ack_without_requested_timestamp',async()=>badAck(trial(),{kind:'group',group_link_sent:true},trial()));
  it('rejects_group_ack_without_join_timestamp',async()=>badAck(trial(),{kind:'group',group_joined:true},trial({group_link_sent_at:next})));
  it('rejects_group_join_ack_without_link_sent_timestamp',async()=>badAck(trial(),{kind:'group',group_joined:true},trial({group_joined_at:next})));
  it('rejects_cancel_ack_without_cancelled_status',async()=>badAck(trial(),cancel,trial()));
  it('rejects_offer_ack_without_offer_sent_at',async()=>badAck(attended(),{kind:'offer'},attended()));
  it('rejects_report_ack_without_report',async()=>badAck(attended(),reportAction,attended()));
  it('rejects_report_ack_with_different_report_values',async()=>badAck(attended(),reportAction,attended({report:{...report,plan:'خطة أخرى'}})));
  it('rejects_report_ack_with_different_level',async()=>badAck(attended(),reportAction,attended({report:{...report,level_key:'advanced'}})));
  it('rejects_report_ack_with_different_lessons_per_week',async()=>badAck(attended(),reportAction,attended({report:{...report,lessons_per_week:4}})));
  it('rejects_trial_mutation_ack_without_valid_version',async()=>badAck(trial(),cancel,{...cancelled,updated_at:''}));
  it('rejects_offer_ack_with_unexpected_status_change',async()=>badAck(attended(),{kind:'offer'},trial({status:'cancelled',offer_sent_at:next})));
  it('sends_latest_acknowledged_trial_version_on_next_action',async()=>{const first=trial({group_link_sent_at:next,updated_at:next}),second=trial({group_link_sent_at:next,group_joined_at:next,updated_at:next}),f=transport({trial:first});const ack=await changeTrial(me('owner'),trial(),null,{kind:'group',group_link_sent:true},sig,now);f.mockResolvedValueOnce(new Response(JSON.stringify({trial:second}),{status:200}));await changeTrial(me('owner'),ack,null,{kind:'group',group_joined:true},sig,now);expect(JSON.parse(String(f.mock.calls[1]?.[1]?.body))).toEqual({expected_updated_at:next,group_joined:true});});
});

describe('required response fields and isolated report permissions',()=>{
  async function badProfile(patch:Partial<Trial>){const f=transport({trial:trial(patch)});await expect(getTrial(me('owner'),trial().id,null,sig)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);}
  it('rejects_trial_response_with_empty_id',async()=>badProfile({id:''}));
  it('rejects_trial_response_with_empty_child_id',async()=>badProfile({child_id:''}));
  it('rejects_trial_response_with_empty_family_id',async()=>badProfile({family_id:'  '}));
  it('rejects_trial_response_with_empty_teacher_id',async()=>badProfile({teacher_id:''}));
  it('rejects_trial_response_with_inconsistent_end_and_duration',async()=>badProfile({ends_at:'2026-11-25T12:31:00.000Z'}));
  it('rejects_trial_response_with_non_cairo_cairo_zone',async()=>badProfile({cairo:{...side,tz:'America/New_York'}}));
  it('rejects_trial_response_with_unknown_status',async()=>badProfile({status:'unknown' as Trial['status']}));
  it('rejects_empty_report_level',()=>expect(reportBody('','خطة تجريبية',3)).toBeNull());
  it('blocks_trial_action_without_trial_read_permission',async()=>{const actor=me('owner');actor.permissions=actor.permissions.filter(p=>p!=='trials.read');const f=transport({trial:trial({status:'cancelled'})});await expect(changeTrial(actor,trial(),null,{kind:'cancel'},sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();});
  async function simulatedOwnReport(t:Teacher|null){
    const actor=me('teacher'),old=attended(),f=transport({trial:attended({report})}),actual=await vi.importActual<typeof import('../../../../web/access')>('../../../../web/access');
    await vi.mocked(permissionScope).withImplementation((m,p)=>m===actor&&p==='trials.read'?'all':actual.permissionScope(m,p),async()=>{
      await expect(changeTrial(actor,old,t,reportAction,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();
    });
  }
  it('requires_own_profile_for_own_report_even_with_all_read_scope',async()=>simulatedOwnReport(null));
  it('blocks_report_with_foreign_profile_user_even_with_all_read_scope',async()=>simulatedOwnReport({...own,user_id:'fictional-other-user'}));
  it('blocks_report_with_foreign_teacher_id_even_with_all_read_scope',async()=>simulatedOwnReport({...own,id:'fictional-other-teacher'}));
  it('blocks_marketing_report_even_with_simulated_report_grant',async()=>{
    const actor=me('marketing'),old=attended(),f=transport({trial:attended({report})}),actual=await vi.importActual<typeof import('../../../../web/access')>('../../../../web/access');
    await vi.mocked(permissionScope).withImplementation((m,p)=>m===actor&&p==='trials.report'?'all':actual.permissionScope(m,p),async()=>{
      await expect(changeTrial(actor,old,null,reportAction,sig,now)).rejects.toMatchObject(forbidden);expect(f).not.toHaveBeenCalled();
    });
  });
});

it('rejects_non_string_report_plan_and_non_numeric_lessons',()=>{expect(reportBody('beginner',null,3)).toBeNull();expect(reportBody('beginner','خطة تجريبية','3')).toBeNull();});
it('rejects_trial_action_with_empty_trial_id_before_fetch',async()=>{const f=transport({trial:trial({status:'cancelled'})});await expect(changeTrial(me('owner'),trial({id:''}),null,{kind:'cancel'},sig,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();});
it('rejects_trial_action_ack_that_changes_reschedule_origin',async()=>{const f=transport({trial:trial({status:'cancelled',rescheduled_from_id:'fictional-other-origin'})});await expect(changeTrial(me('owner'),trial(),null,{kind:'cancel'},sig,now)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);});
