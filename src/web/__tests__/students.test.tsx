import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { App } from '../App';
import { canOpenPage } from '../access';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me,Role } from '../api';
import { Students } from '../../modules/subscriptions/ui/students/Students';
import { emptyFilter,loadStudents,loadStudentNames } from '../../modules/subscriptions/ui/students/client';
const actor=(role:Role):Me=>({user:{id:'fake-'+role,name:'تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const row={id:'fake-sub-one',child_id:'fake-child-one',family_id:'fake-family-one',teacher_id:'fake-teacher-one',status:'active',start_date:'2026-11-20',package:{id:'fake-package',key:'m30_w2',lesson_minutes:30,lessons_per_week:2},agreed_amount:9876543,currency:'USD',pause_note:'FICTIONAL_PRIVATE_NOTE'};
const second={...row,id:'fake-sub-two',child_id:'fake-child-two',family_id:'fake-family-two',teacher_id:'fake-teacher-two'};
const duplicate={...row,id:'fake-sub-three',package:{key:'m45_w3',lesson_minutes:45,lessons_per_week:3}};
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
function family(familyId:string,assignee:string){const one=familyId===row.family_id;return {family:{id:familyId,assignee_id:assignee,parent_name:one?'أسرة تجريبية أولى':'أسرة تجريبية ثانية',deleted_at:null,anonymized_at:null,merged_into_id:null,email:'FICTIONAL_PRIVATE_EMAIL',notes:'FICTIONAL_PRIVATE_NOTE'},children:[{id:one?row.child_id:second.child_id,name:one?'طالب تجريبي أول':'طالب تجريبي ثان',level_key:'beginner',goal_key:'tajweed',notes:'FICTIONAL_PRIVATE_CHILD'},{id:'fake-sibling',name:'FICTIONAL_PRIVATE_SIBLING'}],contacts:[{phone_e164:'FICTIONAL_PRIVATE_PHONE'}]};}
function backend(url:string,me:Me,rows:unknown[]=[row,second,duplicate]){
  const u=new URL(url,'https://fictional.invalid');
  if(u.pathname==='/api/auth/me')return response(me);
  if(u.pathname==='/api/teachers/me')return response({teacher:{id:row.teacher_id,user_id:me.user.id,active:true},availability:[]});
  if(u.pathname==='/api/subscriptions')return response({subscriptions:rows});
  if(u.pathname==='/api/families/'+row.family_id)return response(family(row.family_id,me.user.id));
  if(u.pathname==='/api/families/'+second.family_id)return response(family(second.family_id,'fake-other'));
  if(u.pathname.startsWith('/api/settings/labels/'))return response({labels:[]});
  return response({error:{code:'not_found'}},404);
}
describe('read-only students list',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const click=async(b:HTMLButtonElement|null|undefined)=>{expect(b).toBeTruthy();await act(async()=>b!.click());};
  it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('enforces %s navigation, independent scopes and safe fields',async role=>{
    const me=actor(role),fetch=vi.fn(async(url:string,init?:RequestInit)=>backend(url,me));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<App/>));const nav=Array.from(host.querySelectorAll<HTMLButtonElement>('nav button')).find(b=>b.textContent==='الطلاب');
    expect(canOpenPage(me,'students')).toBe(role!=='marketing');expect(Boolean(nav)).toBe(role!=='marketing');
    if(role==='marketing'){await act(async()=>root.render(<Students me={me}/>));expect(host.textContent).toContain('الصفحة مش متاحة');await expect(loadStudents(me,emptyFilter,new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch.mock.calls.map(c=>c[0])).toEqual(['/api/auth/me']);return;}
    expect(nav?.closest('details')?.querySelector('summary')?.textContent).toBe('التشغيل');
    await click(nav);expect(host.querySelector('.students-desktop table')).not.toBeNull();expect(host.querySelectorAll('.students-mobile .students-card')).toHaveLength(role==='teacher'?1:2);
    expect(host.textContent?.includes('طالب تجريبي أول')).toBe(role!=='teacher');expect(host.textContent?.includes('طالب تجريبي ثان')).toBe(role!=='teacher'&&role!=='sales');
    expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(host.textContent).not.toContain('9876543');expect(host.textContent).not.toContain('USD');expect(host.textContent).toContain('غير متاح');
    expect(host.querySelector('.students-card details')?.hasAttribute('open')).toBe(false);
    const calls=fetch.mock.calls.map(c=>new URL(c[0],'https://fictional.invalid'));const sub=calls.find(u=>u.pathname==='/api/subscriptions');expect(sub?.searchParams.get('status')).toBe('active');expect(sub?.searchParams.get('limit')).toBe('200');
    if(role==='teacher'){expect(sub?.searchParams.get('teacher_id')).toBe(row.teacher_id);expect(calls.some(u=>u.pathname==='/api/teachers/me')).toBe(true);expect(calls.some(u=>u.pathname.startsWith('/api/families/'))).toBe(false);expect(host.textContent).not.toContain(second.child_id);}
    else expect(calls.filter(u=>u.pathname==='/api/families/'+row.family_id)).toHaveLength(1);
    expect(fetch.mock.calls.every(([url,init])=>init?.method==='GET'&&(/^\/api\/(auth\/me|teachers\/me|families\/[^/]+|settings\/labels\/[^/]+)$/.test(url)||url.startsWith('/api/subscriptions?')))).toBe(true);
  });
  it('rejects forged permission, mismatched teacher profile and cross-teacher filter before subscriptions',async()=>{
    const signal=new AbortController().signal,me=actor('teacher'),fetch=vi.fn(async(url:string)=>url==='/api/teachers/me'?response({teacher:{id:row.teacher_id,user_id:'fake-other',active:true}}):backend(url,me));vi.stubGlobal('fetch',fetch);
    for(const a of [{...actor('marketing'),permissions:['subscriptions.read']},{...actor('owner'),permissions:[]}]){expect(canOpenPage(a,'students')).toBe(false);await expect(loadStudents(a,emptyFilter,signal)).rejects.toMatchObject({status:403});}expect(fetch).not.toHaveBeenCalled();
    await expect(loadStudents(me,emptyFilter,signal)).rejects.toMatchObject({status:403});expect(fetch.mock.calls.map(c=>c[0])).toEqual(['/api/teachers/me']);
    const valid=vi.fn(async(url:string)=>backend(url,me));vi.stubGlobal('fetch',valid);await expect(loadStudents(me,{...emptyFilter,teacher_id:second.teacher_id},signal)).rejects.toMatchObject({status:403});expect(valid.mock.calls.map(c=>c[0])).toEqual(['/api/teachers/me']);await expect(loadStudentNames(me,[],signal)).rejects.toMatchObject({status:403});
  });
  it('applies own subscription scope to a synthetic non-teacher grant without widening rows',async()=>{
    // Test-only hypothetical grant; the production matrix and server scope policy remain unchanged.
    const original=ROLE_GRANTS.sales['subscriptions.read'];ROLE_GRANTS.sales['subscriptions.read']='own';
    try{
      const me=actor('sales'),signal=new AbortController().signal,fetch=vi.fn(async(url:string)=>backend(url,me));vi.stubGlobal('fetch',fetch);
      expect(canOpenPage(me,'students')).toBe(true);
      const data=await loadStudents(me,emptyFilter,signal);expect(data.students.map(s=>s.id)).toEqual([row.child_id]);expect(data.scopeMismatch).toBe(true);
      const sub=fetch.mock.calls.find(c=>c[0].startsWith('/api/subscriptions?'));expect(new URL(sub![0],'https://fictional.invalid').searchParams.get('teacher_id')).toBe(row.teacher_id);
      await expect(loadStudents(me,{...emptyFilter,teacher_id:second.teacher_id},signal)).rejects.toMatchObject({status:403});
      await act(async()=>root.render(<Students me={me}/>));expect(host.querySelectorAll('.students-card')).toHaveLength(1);expect(host.textContent).not.toContain(second.child_id);expect(host.textContent).not.toContain('طالب تجريبي ثان');expect(host.textContent).toContain('طالب تجريبي أول');
      expect(Array.from(host.querySelectorAll('.screen-filters label')).some(l=>l.textContent==='معرّف المدرس')).toBe(false);expect(fetch.mock.calls.some(c=>c[0]==='/api/families/'+second.family_id)).toBe(false);
      const missing=vi.fn(async(url:string)=>url==='/api/teachers/me'?response({error:{code:'not_found'}},404):backend(url,me));vi.stubGlobal('fetch',missing);
      await expect(loadStudents(me,emptyFilter,signal)).rejects.toMatchObject({status:404});expect(missing.mock.calls.map(c=>c[0])).toEqual(['/api/teachers/me']);
    }finally{if(original===undefined)delete ROLE_GRANTS.sales['subscriptions.read'];else ROLE_GRANTS.sales['subscriptions.read']=original;}
  });
  it('shows unavailable, never zero, for null or absent lesson duration and weekly count',async()=>{
    const me=actor('admin'),rows=[{...row,package:{key:null,lesson_minutes:null,lessons_per_week:null}},{...second,package:{key:null}}];
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>backend(url,me,rows)));
    const data=await loadStudents(me,emptyFilter,new AbortController().signal);expect(data.students.map(s=>s.plans[0]?.package)).toEqual([{key:null,lesson_minutes:null,lessons_per_week:null},{key:null,lesson_minutes:null,lessons_per_week:null}]);
    await act(async()=>root.render(<Students me={me}/>));
    const headings=Array.from(host.querySelectorAll('.students-desktop thead th')).map(el=>el.textContent),index=headings.indexOf('المدة والحصص أسبوعيًا');
    expect(index).toBeGreaterThanOrEqual(0);const cells=Array.from(host.querySelectorAll('.students-desktop tbody tr')).map(tr=>tr.children[index]?.textContent);expect(cells).toEqual(['غير متاح دقيقة · غير متاح حصة','غير متاح دقيقة · غير متاح حصة']);
    for(const card of Array.from(host.querySelectorAll('.students-mobile .students-card'))){const details=card.querySelector('details')!;await act(async()=>{details.open=true;});const fields=Array.from(details.querySelectorAll('dt')).filter(dt=>['مدة الحصة (دقيقة)','الحصص أسبوعيًا'].includes(dt.textContent??''));expect(fields).toHaveLength(2);for(const field of fields){expect(field.nextElementSibling?.textContent).toBe('غير متاح');}}
    expect(host.querySelector('.students-count strong')?.textContent).toBe((2).toLocaleString('ar-EG'));
  });
  it('groups active plans without merging values and retains unknown fields',async()=>{
    const me=actor('admin'),fetch=vi.fn(async(url:string)=>backend(url,me,[row,duplicate,{...second,status:'paused'},{...second,id:'fake-stopped',status:'stopped'},{...second,id:'fake-missing',package:null,start_date:null}]));vi.stubGlobal('fetch',fetch);
    const result=await loadStudents(me,emptyFilter,new AbortController().signal);expect(result.students).toHaveLength(2);expect(result.students[0]?.plans.map(p=>p.id)).toEqual([row.id,duplicate.id]);expect(result.students[1]?.plans[0]?.package).toBeNull();expect(JSON.stringify(result)).not.toContain('FICTIONAL_PRIVATE');expect(JSON.stringify(result)).not.toContain('agreed_amount');
    await act(async()=>root.render(<Students me={me}/>));expect(host.querySelectorAll('.students-mobile .students-card')).toHaveLength(2);const first=host.querySelector('.students-card details');expect(first?.querySelectorAll('.students-plan')).toHaveLength(2);expect(host.querySelectorAll('.students-card')[1]?.textContent).toContain('غير متاح');
  });
  it('keeps names unavailable on forbidden/mismatched/anonymized families and never projects siblings',async()=>{
    const me=actor('sales'),signal=new AbortController().signal,students=(await (async()=>{vi.stubGlobal('fetch',vi.fn(async(url:string)=>backend(url,me)));return loadStudents(me,emptyFilter,signal);})()).students;
    const fetch=vi.fn(async(url:string)=>url.endsWith(row.family_id)?response({...family(row.family_id,me.user.id),family:{...family(row.family_id,me.user.id).family,anonymized_at:'2026-11-25'}}):response({error:{code:'not_found'}},404));vi.stubGlobal('fetch',fetch);
    expect(Object.keys((await loadStudentNames(me,students,signal)).names)).toEqual([]);
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>backend(url,me)));const names=(await loadStudentNames(me,students,signal)).names;expect(Object.keys(names)).toEqual([row.child_id]);expect(names[row.child_id]?.name).toBe('طالب تجريبي أول');expect(JSON.stringify(names)).not.toContain('FICTIONAL_PRIVATE');
  });
  it('caps enrichment to one local page and marks the 200-subscription limit',async()=>{
    const me=actor('admin'),rows=Array.from({length:200},(_,i)=>({...row,id:'fake-sub-'+i,child_id:'fake-child-'+i,family_id:'fake-family-'+i}));
    const fetch=vi.fn(async(url:string)=>backend(url,me,rows));vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<Students me={me}/>));expect(host.textContent).toContain('تم الوصول إلى حد الاشتراكات');expect(host.querySelectorAll('.students-card')).toHaveLength(20);expect(fetch.mock.calls.filter(c=>c[0].startsWith('/api/families/'))).toHaveLength(20);
    await click(Array.from(host.querySelectorAll<HTMLButtonElement>('.students-pager button')).find(b=>b.textContent==='التالية'));expect(host.querySelectorAll('.students-card')).toHaveLength(20);expect(fetch.mock.calls.filter(c=>c[0].startsWith('/api/families/'))).toHaveLength(40);expect(fetch.mock.calls.filter(c=>c[0].startsWith('/api/subscriptions?'))).toHaveLength(1);
  });
  it('shows loading, safe error, retry and real empty state',async()=>{
    const me=actor('admin');let finish:(r:Response)=>void=()=>{};const pending=new Promise<Response>(r=>{finish=r;});vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.startsWith('/api/subscriptions?')?pending:backend(url,me)));
    await act(async()=>root.render(<Students me={me}/>));expect(host.textContent).toContain('جاري التحميل');await act(async()=>finish(response({error:{code:'internal',message:'FICTIONAL_SECRET'}},500)));expect(host.textContent).toContain('تعذر تحميل الطلاب');expect(host.textContent).not.toContain('FICTIONAL_SECRET');
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>backend(url,me,[])));await click(host.querySelector<HTMLButtonElement>('.students-error button'));expect(host.textContent).toContain('لا يوجد طلاب مطابقون');expect(host.querySelector('.students-count strong')?.textContent).toBe((0).toLocaleString('ar-EG'));
  });
  it('clears loaded names and aborts on permission change',async()=>{
    const me=actor('owner');vi.stubGlobal('fetch',vi.fn(async(url:string)=>backend(url,me)));await act(async()=>root.render(<Students me={me}/>));expect(host.textContent).toContain('طالب تجريبي ثان');
    const teacher={...actor('teacher'),user:{...actor('teacher').user,id:me.user.id}};vi.stubGlobal('fetch',vi.fn(async(url:string)=>backend(url,teacher)));await act(async()=>root.render(<Students me={teacher}/>));expect(host.textContent).not.toContain('طالب تجريبي أول');expect(host.textContent).not.toContain(second.child_id);
    await act(async()=>root.render(<Students me={{...actor('marketing'),user:{...actor('marketing').user,id:me.user.id}}}/>));expect(host.querySelector('.students-screen')).toBeNull();
  });
});
