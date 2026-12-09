import { afterEach, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import { permissionScope } from '../../../../web/access';
import type { Me, Role } from '../../../../web/api';
import { getTeacherProfile, inTeacherScope, listTeachers, saveTeacher, writeTeachers } from '../client';
import { teacherBody, teacherDraft, type Profile, type Slot, type Staff, type Teacher } from '../validation';

// Preserve real RBAC except during the single explicit scope fault-injection test.
vi.mock('../../../../web/access',async importOriginal=>{
  const actual=await importOriginal<typeof import('../../../../web/access')>();
  return {...actual,permissionScope:vi.fn(actual.permissionScope)};
});
const stamp='2026-11-25T12:00:00.000Z',signal=new AbortController().signal;
const me=(role:Role):Me=>({user:{id:'fictional-user',name:'موظف تجريبي',username:'fictional',role,totp_enabled:true,mfa_required:false},permissions:Object.keys(ROLE_GRANTS[role])});
const teacher:Teacher={id:'fictional-teacher',user_id:null,name:'مدرس تجريبي',gender:'male',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,active:true,updated_at:stamp};
const account:Staff={id:'fictional-account',name:'حساب تجريبي',role:'teacher',active:true};
const slot:Slot={id:'fictional-slot',weekday:0,start_local:'10:00',end_local:'11:00',tz:'Africa/Cairo',updated_at:stamp,span_id:null,ids:['fictional-slot'],broken:false};
const profile=(t:Teacher=teacher,availability:Slot[]=[]):Profile=>({teacher:t,availability});
const transport=(data:unknown)=>{const f=vi.fn(async (_url:string,_init?:RequestInit):Promise<Response>=>new Response(JSON.stringify(data),{status:200}));vi.stubGlobal('fetch',f);return f;};
const bodyOf=(f:ReturnType<typeof transport>)=>JSON.parse(String(f.mock.calls[0]?.[1]?.body)) as Record<string,unknown>;
afterEach(()=>vi.unstubAllGlobals());

it('rejects_empty_and_whitespace_only_teacher_name',()=>{
  const draft=teacherDraft(teacher);
  expect(teacherBody(draft,teacher,[],true)).not.toBeNull();
  for(const name of ['',' \t\n '])expect(teacherBody({...draft,name},teacher,[],true)).toBeNull();
});
it('rejects_linking_inactive_teacher_account_even_when_listed',()=>{
  const draft={...teacherDraft(teacher),user_id:account.id};
  expect(teacherBody(draft,teacher,[account],true)).toMatchObject({user_id:account.id});
  expect(teacherBody(draft,teacher,[{...account,active:false}],true)).toBeNull();
});
it('rejects_linking_active_non_teacher_account_even_when_listed',()=>{
  const draft={...teacherDraft(teacher),user_id:account.id};
  expect(teacherBody(draft,teacher,[account],true)).toMatchObject({user_id:account.id});
  expect(teacherBody(draft,teacher,[{...account,role:'sales'}],true)).toBeNull();
});
it('sends_original_teacher_version_on_profile_update',async()=>{
  const ack={...teacher,name:'مدرس تجريبي محدث',updated_at:'2026-11-25T12:01:00.000Z'};
  const draft={...teacherDraft(teacher),name:ack.name},f=transport(profile(ack));
  expect(await saveTeacher(me('owner'),draft,[],signal,teacher)).toEqual(profile(ack));
  expect(f).toHaveBeenCalledTimes(1);
  expect(f.mock.calls[0]?.[0]).toBe('/api/teachers/'+teacher.id);
  expect(f.mock.calls[0]?.[1]?.method).toBe('PATCH');
  expect(bodyOf(f)).toMatchObject({name:ack.name,expected_updated_at:teacher.updated_at});
});
it('omits_expected_updated_at_on_teacher_create',async()=>{
  const draft=teacherDraft(teacher),f=transport(profile());
  expect(await saveTeacher(me('owner'),draft,[],signal)).toEqual(profile());
  expect(f).toHaveBeenCalledTimes(1);
  expect(f.mock.calls[0]?.[0]).toBe('/api/teachers');
  expect(f.mock.calls[0]?.[1]?.method).toBe('POST');
  expect(bodyOf(f)).toMatchObject({name:teacher.name});
  expect(bodyOf(f)).not.toHaveProperty('expected_updated_at');
});
it('rejects_invalid_teacher_active_filter_before_fetch',async()=>{
  const f=transport({teachers:[]}),actor=me('owner');
  for(const active of ['maybe','TRUE','1',' true '])await expect(listTeachers(actor,active,signal)).rejects.toMatchObject({status:400,code:'validation'});
  expect(f).not.toHaveBeenCalled();
  for(const active of ['','true','false'])expect(await listTeachers(actor,active,signal)).toEqual([]);
  expect(f.mock.calls.map(c=>c[0])).toEqual(['/api/teachers','/api/teachers?active=true','/api/teachers?active=false']);
});
it('denies_teacher_profile_write_under_current_rbac_even_with_injected_permission',async()=>{
  const actor=me('teacher'),foreign={...teacher,user_id:'fictional-other-user'},f=transport(profile(foreign));
  actor.permissions.push('teachers.write');
  expect(writeTeachers(actor)).toBe(false);
  await expect(saveTeacher(actor,teacherDraft(foreign),[],signal,foreign)).rejects.toMatchObject({status:403,code:'forbidden'});
  expect(f).not.toHaveBeenCalled();
});
it('denies_foreign_teacher_update_with_simulated_write_grant_before_fetch',async()=>{
  const actor=me('teacher'),foreign={...teacher,user_id:'fictional-other-user'},own={...teacher,user_id:actor.user.id},f=transport(profile(own));
  actor.permissions.push('teachers.write');
  const actual=await vi.importActual<typeof import('../../../../web/access')>('../../../../web/access');
  // Fault injection: retain own read scope but simulate all write scope to reach the second denial clause.
  await vi.mocked(permissionScope).withImplementation((m,p)=>m===actor&&p==='teachers.write'?'all':actual.permissionScope(m,p),async()=>{
    expect(writeTeachers(actor)).toBe(true);
    expect(inTeacherScope(actor,foreign)).toBe(false);
    expect(teacherBody(teacherDraft(foreign),foreign,[],false)).not.toBeNull();
    await expect(saveTeacher(actor,teacherDraft(foreign),[],signal,foreign)).rejects.toMatchObject({status:403,code:'forbidden'});
    expect(f).not.toHaveBeenCalled();
    expect(await saveTeacher(actor,teacherDraft(own),[],signal,own)).toEqual(profile(own));
    expect(f).toHaveBeenCalledTimes(1);
  });
});
it('rejects_duplicate_availability_slot_ids_as_malformed_profile',async()=>{
  const later={...slot,start_local:'12:00',end_local:'13:00'},actor=me('owner');
  const good=profile(teacher,[slot,{...later,id:'fictional-slot-2',ids:['fictional-slot-2']}]),f=transport(good);
  expect(await getTeacherProfile(actor,teacher.id,signal)).toEqual(good);
  f.mockResolvedValueOnce(new Response(JSON.stringify(profile(teacher,[slot,later])),{status:200}));
  await expect(getTeacherProfile(actor,teacher.id,signal)).rejects.toMatchObject({status:500,code:'internal'});
  expect(f).toHaveBeenCalledTimes(2);
});
