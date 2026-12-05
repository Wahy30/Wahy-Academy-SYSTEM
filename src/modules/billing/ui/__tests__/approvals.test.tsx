// شاشة «الموافقات» (قرار 3 و4): بتعرض السجل من GET /billing/approvals — القرار والمعتمد والسبب ومكافئ الجنيه.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me, Role } from '../../../../web/api';
import { Approvals } from '../Approvals';
const me=(role:Role):Me=>({user:{id:'u_owner',name:'مالك تجريبي',username:'fictional',role,totp_enabled:true,mfa_required:false},permissions:Object.keys(ROLE_GRANTS[role])});
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const rows=[{request_id:'01M93AAAAAAAAAAAAAAAAAAAAA',operation_type:'payroll',operation_id:'01M93BBBBBBBBBBBBBBBBBBBB0',operation_version:2,currency:'USD',amount_minor:1000,amount_egp_minor:50000,limit_egp_minor:500000,required_role:'admin',prepared_by:'user:u_admin',created_at:'2026-01-15T12:00:00.000Z',requested_by:'user:u_accountant',summary_json:JSON.stringify({draft_version:2,first_version:false,facts:{amount:1200},changes:[{field:'amount',before:1000,after:1200}]}),approval_id:'01M93CCCCCCCCCCCCCCCCCCCCC',decision:'approved',reason_code:null,reason_text:'مرتب شهر يناير — المالك مسافر',decided_by:'user:u_owner',decided_at:'2026-01-15T12:00:01.000Z'},
  {request_id:'01M93DDDDDDDDDDDDDDDDDDDDD',operation_type:'credit_note',operation_id:'01M93EEEEEEEEEEEEEEEEEEEE0',operation_version:1,currency:'USD',amount_minor:856,amount_egp_minor:42800,limit_egp_minor:100,required_role:'owner',prepared_by:'user:u_owner',created_at:'2026-01-15T13:00:00.000Z',requested_by:null,summary_json:null,approval_id:null,decision:null,reason_code:null,reason_text:null,decided_by:null,decided_at:null}];
describe('approvals screen',()=>{
  let root:Root,host:HTMLDivElement,transport:ReturnType<typeof vi.fn>;
  beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);
    transport=vi.fn(async (url:string)=>{
      const u=new URL(url,'https://example.invalid');
      if(u.pathname==='/api/billing/approvals')return response({rows});
      return response({error:{code:'not_found',message:'x'}},404);
    });vi.stubGlobal('fetch',transport);
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
  const settle=async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,0));});};
  it('يعرض القرار والمعتمد والسبب ومكافئ الجنيه وحد المالك',async()=>{
    await act(async()=>root.render(<Approvals me={me('owner')}/>));await settle();
    const text=host.textContent??'';
    expect(text).toContain('الموافقات');
    expect(text).toContain('مرتبة');expect(text).toContain('إشعار دائن');
    expect(text).toContain('معتمد');expect(text).toContain('في انتظار المالك');
    expect(text).toContain('مرتب شهر يناير — المالك مسافر');
    expect(text).toContain('500.00 EGP');expect(text).toContain('5,000.00 EGP');
    expect(text).toContain('المبلغ: 1000 ← 1200');expect(text).toContain('u_accountant');
    expect(text).toContain('u_admin');expect(text).toContain('u_owner');
  });
  it('يرفض العرض لحساب من غير قراءة الحسابات',async()=>{
    await act(async()=>root.render(<Approvals me={me('sales')}/>));await settle();
    expect(host.textContent??'').toContain('الصفحة مش متاحة لحسابك.');
  });
});
