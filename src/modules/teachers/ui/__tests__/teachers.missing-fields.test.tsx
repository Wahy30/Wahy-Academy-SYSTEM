import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me } from '../../../../web/api';
import { TeacherForm } from '../TeacherForm';
import { PanelHost } from '../../../../web/shell/ControlPanel';
import { NavGuardProvider, useNavGuard } from '../../../../web/nav-guard';
import type { RecordSaveResult } from '../../../../web/form';
import type { TeacherLabels } from '../client';
const me:Me={user:{id:'fictional-owner',name:'موظف تجريبي',username:'fictional',role:'owner',totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS.owner)};
const labels={teacher_genders:[{key:'male',label:'ذكر'},{key:'female',label:'أنثى'}],teacher_subjects:[{key:'tajweed',label:'تجويد'}],teacher_languages:[{key:'ar',label:'عربي'}]} as unknown as TeacherLabels;
// ٩ ديسمبر ٢٠٢٦: الشاشة بقت على عقد الحقول الإجبارية (`useValidatedForm`) — الرسالة من كتالوج
// `web/form/messages.ts`، والملخص فوق الخانات، والفوكس من العقد مش من `getElementById` في الشاشة.
describe('teacher form missing fields (B8-16)',()=>{
  let host:HTMLDivElement,root:Root,saved:unknown[];
  beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);saved=[];
    (Element.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = vi.fn();
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({users:[]}),{status:200,headers:{'content-type':'application/json'}})));
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const button=(name:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===name)!;
  async function click(name:string){await act(async()=>button(name).click());}
  async function set(id:string,value:string){const el=host.querySelector<HTMLInputElement|HTMLSelectElement>('#'+id)!;await act(async()=>{const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});}
  const summary=()=>host.querySelector<HTMLElement>('[data-wahy-form-error-summary]');
  const summaryLines=()=>[...(summary()?.querySelectorAll('a')??[])].map(a=>a.textContent);
  // `TextField` بيرسم `.wahy-form-field-error`، و`LabelSelect` بيرسم `.field-error` — الاتنين رسالة الخانة.
  const inlineErrors=()=>[...host.querySelectorAll('.wahy-form-field-error, .field-error')].map(n=>n.textContent);
  it('names only what is still missing, marks each field, and focuses the first one',async()=>{
    await act(async()=>root.render(<TeacherForm me={me} labels={labels} busy={false} onSave={d=>{saved.push(d);}} onCancel={()=>{}}/>));
    expect(button('حفظ').disabled).toBe(false);
    // قبل أي محاولة حفظ مفيش أخطاء معروضة (القواعد المعلّمة live بس هي اللي بتظهر وهي بتتكتب).
    expect(summary()).toBeNull();
    await click('حفظ');
    expect(summary()!.textContent).toContain('فيه خانات لازم تتملى قبل الحفظ');
    expect(summaryLines()).toEqual(['اسم المدرس: اكتب اسم المدرس.','النوع: اختار النوع.','الحد الأسبوعي بالدقائق: اكتب الحد الأسبوعي بالدقائق.']);
    expect(inlineErrors()).toEqual(['اكتب اسم المدرس.','اختار النوع.','اكتب الحد الأسبوعي بالدقائق.']);
    expect(document.activeElement).toBe(host.querySelector('#teacher-name'));
    await set('teacher-name','مدرس تجريبي');await click('حفظ');
    expect(summaryLines()).toEqual(['النوع: اختار النوع.','الحد الأسبوعي بالدقائق: اكتب الحد الأسبوعي بالدقائق.']);
    expect(document.activeElement).toBe(host.querySelector('#teacher-gender'));
    await set('teacher-gender','female');await click('حفظ');
    expect(summaryLines()).toEqual(['الحد الأسبوعي بالدقائق: اكتب الحد الأسبوعي بالدقائق.']);
    expect(document.activeElement).toBe(host.querySelector('#teacher-max_weekly_minutes'));
    await set('teacher-max_weekly_minutes','600');await click('حفظ');
    expect(saved).toHaveLength(1);expect(host.querySelector('.field-error')).toBeNull();expect(summary()).toBeNull();
  });
  it('عدد الدقايق برّه النطاق بياخد رسالة النطاق من الكتالوج',async()=>{
    await act(async()=>root.render(<TeacherForm me={me} labels={labels} busy={false} onSave={d=>{saved.push(d);}} onCancel={()=>{}}/>));
    await set('teacher-name','مدرس تجريبي');await set('teacher-gender','female');await set('teacher-max_weekly_minutes','0');
    await click('حفظ');
    expect(summaryLines()).toEqual(['الحد الأسبوعي بالدقائق: اكتب الحد الأسبوعي بالدقائق من ١ إلى ١٠٠٨٠.']);
    expect(saved).toHaveLength(0);
  });
  it('uses the Odoo status slot as the only submit owner, validates and discards without writing',async()=>{
    const discard=vi.fn(), save=vi.fn();
    await act(async()=>root.render(<PanelHost page="teachers" args={{}} familyId="new" onNavigate={()=>{}}><TeacherForm controlPanel me={me} labels={labels} busy={false} onSave={save} onCancel={discard}/></PanelHost>));
    await vi.waitFor(()=>expect(host.querySelector('.control-panel-fallback')).toBeNull());
    const slot=host.querySelector('.o_control_panel_breadcrumbs_actions .o_form_status_indicator')!;
    expect(slot).not.toBeNull();
    const saveButton=button('حفظ');
    expect(slot.contains(saveButton)).toBe(true);
    expect(saveButton.form).toBe(host.querySelector('form.coordination-form'));
    expect(host.querySelectorAll('button[type="submit"]')).toHaveLength(1);
    await click('حفظ');
    expect(summary()).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector('#teacher-name'));
    expect(save).not.toHaveBeenCalled();
    await set('teacher-name','مدرس تجريبي');
    await click('إلغاء');
    expect(discard).toHaveBeenCalledTimes(1);
    expect((host.querySelector('#teacher-name') as HTMLInputElement).value).toBe('');
    expect(summary()).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });
  it('keeps one save in flight and does not discard while saving',async()=>{
    let finish!:()=>void;
    const pending=new Promise<void>(resolve=>{finish=resolve;});
    const save=vi.fn(()=>pending), discard=vi.fn();
    await act(async()=>root.render(<PanelHost page="teachers" args={{}} familyId="new" onNavigate={()=>{}}><TeacherForm controlPanel me={me} labels={labels} busy={false} onSave={save} onCancel={discard}/></PanelHost>));
    await vi.waitFor(()=>expect(host.querySelector('.control-panel-fallback')).toBeNull());
    await set('teacher-name','مدرس تجريبي');await set('teacher-gender','female');await set('teacher-max_weekly_minutes','600');
    await act(async()=>{
      button('حفظ').click();
      host.querySelector('form.coordination-form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(button('حفظ').disabled).toBe(true);
    expect(button('إلغاء').disabled).toBe(true);
    await click('إلغاء');
    expect(discard).not.toHaveBeenCalled();
    await act(async()=>finish());
    expect(button('حفظ').disabled).toBe(false);
    expect((host.querySelector('#teacher-name') as HTMLInputElement).value).toBe('مدرس تجريبي');
    await click('إلغاء');
    expect(discard).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('protects a new teacher draft and follows the requested destination only on acknowledged save',async()=>{
    const go=vi.fn(), ordinary=vi.fn();
    let receipt:RecordSaveResult={saved:false};
    const save=vi.fn(async()=>receipt);
    function Fixture(){
      const nav=useNavGuard();
      return <PanelHost page="teachers" args={{}} familyId="new" onNavigate={()=>{}}>
        <TeacherForm controlPanel me={me} labels={labels} busy={false} onSave={save} onCancel={()=>nav.ask(go)}/>
        <button type="button" onClick={()=>nav.ask(go)}>انتقل</button>
      </PanelHost>;
    }
    await act(async()=>root.render(<NavGuardProvider><Fixture/></NavGuardProvider>));
    await vi.waitFor(()=>expect(host.querySelector('.control-panel-fallback')).toBeNull());
    await set('teacher-name','مدرس تجريبي');
    await click('انتقل');
    expect(save).not.toHaveBeenCalled(); // new records do not auto-create
    expect(go).not.toHaveBeenCalled();
    await click('حفظ وانتقال');
    expect(save).not.toHaveBeenCalled(); // missing fields
    expect(go).not.toHaveBeenCalled();
    await click('فضل هنا');
    await set('teacher-gender','female');await set('teacher-max_weekly_minutes','600');
    await click('انتقل');await click('حفظ وانتقال');
    expect(save).toHaveBeenCalledTimes(1);
    expect(go).not.toHaveBeenCalled();
    expect((host.querySelector('#teacher-name') as HTMLInputElement).value).toBe('مدرس تجريبي');
    receipt={saved:true,afterSave:ordinary};
    await click('حفظ وانتقال');
    expect(save).toHaveBeenCalledTimes(2);
    expect(go).toHaveBeenCalledTimes(1);
    expect(ordinary).not.toHaveBeenCalled();
    expect(host.querySelector('.unsaved-prompt')).toBeNull();
  });

  it('manual acknowledged save releases the guard before opening the saved record',async()=>{
    const go=vi.fn();
    function Fixture(){
      const nav=useNavGuard();
      return <PanelHost page="teachers" args={{}} familyId="new" onNavigate={()=>{}}>
        <TeacherForm controlPanel me={me} labels={labels} busy={false}
          onSave={async()=>({saved:true as const,afterSave:()=>nav.ask(go)})} onCancel={()=>{}}/>
      </PanelHost>;
    }
    await act(async()=>root.render(<NavGuardProvider><Fixture/></NavGuardProvider>));
    await vi.waitFor(()=>expect(host.querySelector('.control-panel-fallback')).toBeNull());
    await set('teacher-name','مدرس تجريبي');await set('teacher-gender','female');await set('teacher-max_weekly_minutes','600');
    await click('حفظ');
    await vi.waitFor(()=>expect(go).toHaveBeenCalledTimes(1));
    expect(host.querySelector('.unsaved-prompt')).toBeNull();
  });

  it('existing ordinary record auto-saves on leaving only after an acknowledgement',async()=>{
    const go=vi.fn();let finish!:(r:RecordSaveResult)=>void;
    const save=vi.fn(()=>new Promise<RecordSaveResult>(resolve=>{finish=resolve;}));
    const original={id:'T1',user_id:null,name:'مدرس تجريبي',gender:'male',subjects:[],languages:[],active:true,max_weekly_minutes:600,updated_at:'2026-12-01T00:00:00Z'};
    function Fixture(){
      const nav=useNavGuard();
      return <><TeacherForm guardOnLeave me={me} labels={labels} original={original} busy={false} onSave={save} onCancel={()=>{}}/>
        <button type="button" onClick={()=>nav.ask(go)}>انتقل</button></>;
    }
    await act(async()=>root.render(<NavGuardProvider><Fixture/></NavGuardProvider>));
    await set('teacher-name','اسم جديد');await click('انتقل');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]).toBeDefined();
    expect(go).not.toHaveBeenCalled();
    await act(async()=>finish({saved:true}));
    expect(go).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.unsaved-prompt')).toBeNull();
  });

  it('existing sensitive change never auto-saves or offers bypass of its manual confirmation',async()=>{
    const go=vi.fn(),save=vi.fn();
    const original={id:'T1',user_id:null,name:'مدرس تجريبي',gender:'male',subjects:[],languages:[],active:true,max_weekly_minutes:600,updated_at:'2026-12-01T00:00:00Z'};
    function Fixture(){
      const nav=useNavGuard();
      return <><TeacherForm guardOnLeave me={me} labels={labels} original={original} busy={false} onSave={save} onCancel={()=>{}}/>
        <button type="button" onClick={()=>nav.ask(go)}>انتقل</button></>;
    }
    await act(async()=>root.render(<NavGuardProvider><Fixture/></NavGuardProvider>));
    const active=host.querySelector<HTMLInputElement>('input[aria-label="نشط"]')!;
    expect(active).not.toBeNull();await act(async()=>active.click());
    await click('انتقل');
    expect(save).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(host.querySelector('.unsaved-prompt')).not.toBeNull();
    expect([...host.querySelectorAll('button')].some(b=>b.textContent==='حفظ وانتقال')).toBe(false);
    await click('فضل هنا');expect(active.checked).toBe(false);
  });
});
