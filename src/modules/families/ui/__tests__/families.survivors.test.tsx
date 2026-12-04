import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me, Role } from '../../../../web/api';
import { canLoadStaff, changeFamily, editFamily, seePhones, staffList, writeFamilies, type Change, type Family } from '../client';

const self='fictional-staff',stamp='2026-01-01T12:00:00.000Z';
const me=(role:Role):Me=>({user:{id:self,name:'موظف تجريبي',username:'fictional',role,totp_enabled:true,mfa_required:false},permissions:Object.keys(ROLE_GRANTS[role])});
const family=(patch:Partial<Family>={}):Family=>({id:'fictional-family',parent_name:'أسرة تجريبية',source_key:'website',stage_key:'new_conversation',priority:null,next_step:'متابعة تجريبية',next_step_at:stamp,assignee_id:self,out_of_market:false,contact_opt_out:false,ads_opt_out:false,timezone:null,updated_at:stamp,email:null,country:null,state_city:null,language:null,notes:null,timezone_source:'auto',anonymized_at:null,merged_into_id:null,deleted_at:null,...patch});
const signal=()=>new AbortController().signal;
function transport(data:unknown){
  const fetchMock=vi.fn(async (_url:string,_init?:RequestInit)=>new Response(JSON.stringify(data),{status:200}));
  vi.stubGlobal('fetch',fetchMock);return fetchMock;
}
afterEach(()=>vi.unstubAllGlobals());
describe('families surviving guard coverage',()=>{
  it('blocks_edit_and_request_for_deleted_family',async()=>{
    const owner=me('owner'),row=family({deleted_at:stamp}),fetchMock=transport({family:row});
    expect(editFamily(owner,family())).toBe(true);
    expect(editFamily(owner,row)).toBe(false);
    await expect(changeFamily(owner,row,{method:'PATCH',suffix:'',body:{expected_updated_at:stamp}},signal())).rejects.toMatchObject({status:403,code:'forbidden'});
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('blocks_edit_and_request_for_merged_family',async()=>{
    const owner=me('owner'),row=family({merged_into_id:'fictional-canonical-family'}),fetchMock=transport({family:row});
    // Keep deleted_at null to exercise the merge guard independently.
    expect(editFamily(owner,family())).toBe(true);
    expect(editFamily(owner,row)).toBe(false);
    await expect(changeFamily(owner,row,{method:'PATCH',suffix:'',body:{expected_updated_at:stamp}},signal())).rejects.toMatchObject({status:403,code:'forbidden'});
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('refuses_staff_directory_for_admin_with_injected_users_manage',async()=>{
    const admin=me('admin');admin.permissions.push('users.manage');
    const fetchMock=transport({users:[]});
    expect(writeFamilies(admin)).toBe(true);expect(admin.permissions).toContain('users.manage');
    expect(canLoadStaff(me('owner'))).toBe(true);
    expect(canLoadStaff(admin)).toBe(false);
    await expect(staffList(admin,signal())).rejects.toMatchObject({status:403,code:'forbidden'});
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('refuses_all_contact_writes_without_phone_read_permission',async()=>{
    const sales=me('sales');sales.permissions=sales.permissions.filter(p=>p!=='families.phones.read');
    const row=family(),fetchMock=transport({family:row,contacts:[],children:[],qualification_answers:[],objections:[]});
    expect(editFamily(sales,row)).toBe(true);expect(seePhones(sales)).toBe(false);
    const changes:Change[]=[
      {method:'POST',suffix:'/contacts',body:{phone:'+12025550101',relation:'other'}},
      {method:'PATCH',suffix:'/contacts/fictional-contact',body:{expected_updated_at:stamp,relation:'father'}},
      {method:'DELETE',suffix:'/contacts/fictional-contact',body:{expected_updated_at:stamp}},
    ];
    for(const change of changes)await expect(changeFamily(sales,row,change,signal())).rejects.toMatchObject({status:403,code:'forbidden'});
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(changeFamily(sales,row,{method:'PATCH',suffix:'',body:{expected_updated_at:stamp,priority:'warm'}},signal())).resolves.toMatchObject({family:row});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
