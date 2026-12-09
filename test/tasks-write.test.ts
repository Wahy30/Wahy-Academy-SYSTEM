// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import type { Role } from '../src/contracts/types';
import { call, count } from './support/harness';
import { createCard, frt, resetFamilies } from './support/families-harness';

const url='/api/tasks',due='2030-01-15T12:00:00.000Z',later='2030-01-17T12:00:00.000Z';
const key=()=>crypto.randomUUID();
const post=(path:string,body:unknown,role:Role='admin')=>call(frt,'POST',url+path,{role,body});
const read=async(id:string,role:Role='admin')=>{
  const r=await call(frt,'GET',url+'/'+id,{role});expect(r.status).toBe(200);
  return (await r.json() as {task:{id:string;version:number;status:string;assignee_id:string|null;due_at:string}}).task;
};
const ack=async(r:Response,status=200)=>{
  expect(r.status).toBe(status);
  return await r.json() as {task_id:string};
};
const createInput=(family:string,patch:Record<string,unknown>={})=>({idempotency_key:key(),scope:'family',type_key:'followup',family_id:family,teacher_id:null,assignee_id:'u_sales',due_at:due,...patch});
const setup=async()=>{
  const family=(await createCard('+12125550111')).family.id;
  const input=createInput(family),created=await ack(await post('',input),201);
  return {family,id:created.task_id,input};
};
const audits=(id:string,action:string)=>count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND entity_id=? AND action=?",id,action);
const receipts=(id:string)=>count('SELECT COUNT(*) AS n FROM task_write_requests WHERE task_id=?',id);
const snapshot=()=>Promise.all(['tasks','task_write_requests','audit_log','events'].map(t=>count('SELECT COUNT(*) AS n FROM '+t)));
const change=(v:number,extra:Record<string,unknown>={})=>({idempotency_key:key(),expected_version:v,...extra});
beforeEach(resetFamilies);

describe('task write HTTP authorization',()=>{
  it('rejects every task write for sales, coordinator, marketing, teacher, service tokens and anonymous callers',async()=>{
    const {id,family}=await setup(),paths:[string,unknown][]=[
      ['',createInput(family)],['/'+id+'/assign',change(1,{assignee_id:'u_admin'})],
      ['/'+id+'/reschedule',change(1,{due_at:later})]
    ],before=await snapshot();
    for(const [path,body] of paths){
      for(const role of ['sales','coordinator','marketing','teacher'] as const)expect((await post(path,body,role)).status).toBe(403);
      expect((await call(frt,'POST',url+path,{body})).status).toBe(401);
      expect((await call(frt,'POST',url+path,{token:'tasks.write,tasks.read',body})).status).toBe(403);
    }
    expect(await snapshot()).toEqual(before);
  });
  // ٩ ديسمبر ٢٠٢٦: الإغلاق بقى من حق المسؤول عن المهمة — مفيش كتابة كاملة جديدة، بس إغلاق لمهمته هو.
  it('closes only the task assigned to the caller: sales and coordinator close their own, nobody else does',async()=>{
    const f1=(await createCard('+12125550114')).family.id,f2=(await createCard('+12125550115')).family.id,f3=(await createCard('+12125550116',{assignee_id:'u_sales2'})).family.id;
    const mine=await ack(await post('',createInput(f1,{assignee_id:'u_sales'})),201);
    const coord=await ack(await post('',createInput(f2,{assignee_id:'u_coordinator'})),201);
    const other=await ack(await post('',createInput(f3,{assignee_id:'u_sales2'})),201);
    const before=await snapshot();
    // مهمة مسندة لغير المتصل: المبيعات مش شايفاها (404)، والتنسيق شايفها ومش مسؤول عنها (403).
    expect((await post('/'+other.task_id+'/complete',change(1),'sales')).status).toBe(404);
    expect((await post('/'+other.task_id+'/complete',change(1),'coordinator')).status).toBe(403);
    expect((await post('/'+mine.task_id+'/complete',change(1),'coordinator')).status).toBe(403);
    for(const role of ['marketing','teacher'] as const)expect((await post('/'+mine.task_id+'/complete',change(1),role)).status).toBe(403);
    expect((await call(frt,'POST',url+'/'+mine.task_id+'/complete',{token:'tasks.read',body:change(1)})).status).toBe(403);
    expect(await snapshot()).toEqual(before);
    const body=change(1);
    await ack(await post('/'+mine.task_id+'/complete',body,'sales'));
    await ack(await post('/'+mine.task_id+'/complete',body,'sales'));
    expect(await audits(mine.task_id,'complete')).toBe(1);
    expect(await read(mine.task_id,'sales')).toMatchObject({status:'done',version:2});
    await ack(await post('/'+coord.task_id+'/complete',change(1),'coordinator'));
    expect(await read(coord.task_id,'coordinator')).toMatchObject({status:'done',version:2});
    // ولا صلاحية زيادة: التوزيع وإعادة الجدولة لسه مرفوضين للمبيعات والتنسيق.
    expect((await post('/'+coord.task_id+'/assign',change(2,{assignee_id:'u_admin'}),'sales')).status).toBe(403);
    expect((await post('/'+coord.task_id+'/reschedule',change(2,{due_at:later}),'coordinator')).status).toBe(403);
  });
  it('requires the live administrative role and rejects cross-origin writes',async()=>{
    const {id}=await setup(),body=change(1),before=await snapshot();
    expect((await call(frt,'POST',url+'/'+id+'/complete',{role:'owner',body,origin:'https://fictional.invalid'})).status).toBe(403);
    expect(await snapshot()).toEqual(before);
    await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_admin'").run();
    expect((await post('/'+id+'/complete',body)).status).toBe(403);
    expect(await snapshot()).toEqual(before);
  });
  it('allows both owner and admin without adding grants to other roles',async()=>{
    const {id}=await setup();
    await ack(await post('/'+id+'/assign',change(1,{assignee_id:'u_owner'}),'owner'));
    await ack(await post('/'+id+'/complete',change(2),'admin'));
    expect(await read(id)).toMatchObject({status:'done',version:3});
  });
});

describe('durable task requests',()=>{
  it('creates once and rejects changed bodies, changed actor and cross-operation key reuse',async()=>{
    const {id,input}=await setup();
    expect(await ack(await post('',input),201)).toEqual({task_id:id});
    expect(await ack(await post('',{...input,idempotency_key:input.idempotency_key.toUpperCase()}),201)).toEqual({task_id:id});
    expect((await post('',{...input,due_at:later})).status).toBe(409);
    expect((await post('',input,'owner')).status).toBe(409);
    expect((await post('/'+id+'/complete',{expected_version:1,idempotency_key:input.idempotency_key})).status).toBe(409);
    expect(await audits(id,'create')).toBe(1);
    expect(await receipts(id)).toBe(1);
    expect(await read(id)).toMatchObject({version:1,status:'open',due_at:due,assignee_id:'u_sales'});
  });
  it('concurrent identical creation produces one task and one business audit',async()=>{
    const f=(await createCard('+12125550112')).family.id,body=createInput(f);
    const rs=await Promise.all([post('',body),post('',body)]);
    const [a,b]=await Promise.all(rs.map(r=>ack(r,201)));
    expect(a).toEqual(b);
    expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE family_id=? AND type_key=?',f,'followup')).toBe(1);
    expect(await audits(a!.task_id,'create')).toBe(1);
    expect(await receipts(a!.task_id)).toBe(1);
  });
  it('assigns, reschedules and completes with strict versions and replay protection',async()=>{
    const {id}=await setup(),assign=change(1,{assignee_id:'u_coordinator'});
    expect(await ack(await post('/'+id+'/assign',assign))).toEqual({task_id:id});
    expect(await ack(await post('/'+id+'/assign',assign))).toEqual({task_id:id});
    expect((await post('/'+id+'/assign',{...assign,assignee_id:'u_admin'})).status).toBe(409);
    expect((await post('/'+id+'/reschedule',change(1,{due_at:later}))).status).toBe(409);
    expect(await read(id)).toMatchObject({version:2,assignee_id:'u_coordinator'});
    const reschedule=change(2,{due_at:later});
    await ack(await post('/'+id+'/reschedule',reschedule));
    await ack(await post('/'+id+'/reschedule',reschedule));
    expect((await post('/'+id+'/reschedule',{...reschedule,due_at:due})).status).toBe(409);
    const complete=change(3);
    await ack(await post('/'+id+'/complete',complete));
    await ack(await post('/'+id+'/complete',complete));
    expect((await post('/'+id+'/complete',{...complete,expected_version:4})).status).toBe(409);
    expect((await post('/'+id+'/complete',change(4))).status).toBe(409);
    expect(await read(id)).toMatchObject({status:'done',version:4,due_at:later});
    for(const action of ['create','assign','reschedule','complete'])expect(await audits(id,action)).toBe(1);
    expect(await receipts(id)).toBe(4);
  });
  it('concurrent completion has one domain audit and one receipt for the completion',async()=>{
    const {id}=await setup(),body=change(1);
    const rs=await Promise.all([post('/'+id+'/complete',body),post('/'+id+'/complete',body)]);
    const result=await Promise.all(rs.map(r=>ack(r)));
    expect(result).toEqual([{task_id:id},{task_id:id}]);
    expect(await audits(id,'complete')).toBe(1);
    expect(await receipts(id)).toBe(2);
    expect(await read(id)).toMatchObject({status:'done',version:2});
  });
  it('different concurrent commands using the same version cannot both succeed',async()=>{
    const {id}=await setup();
    const rs=await Promise.all([
      post('/'+id+'/assign',change(1,{assignee_id:'u_admin'})),
      post('/'+id+'/reschedule',change(1,{due_at:later}))
    ]);
    expect(rs.map(r=>r.status).sort()).toEqual([200,409]);
    expect((await read(id)).version).toBe(2);
    expect(await audits(id,'assign')+await audits(id,'reschedule')).toBe(1);
    expect(await receipts(id)).toBe(2);
  });
  it('a legacy writer invalidates the version even without changing updated_at',async()=>{
    const {id}=await setup();
    await env.DB.prepare('UPDATE tasks SET due_at=?1 WHERE id=?2').bind(later,id).run();
    expect((await read(id)).version).toBe(2);
    expect((await post('/'+id+'/complete',change(1))).status).toBe(409);
    await ack(await post('/'+id+'/complete',change(2)));
  });
  it('completes a legacy task with a null dedupe key by id',async()=>{
    const f=(await createCard('+12125550113')).family.id,id=ulid();
    await env.DB.prepare("INSERT INTO tasks(id,scope,family_id,type_key,title,due_at,assignee_id,status,created_at,updated_at) VALUES(?1,'family',?2,'next_step','Fake task',?3,'u_admin','open',?3,?3)").bind(id,f,due).run();
    const body=change(1);
    await ack(await post('/'+id+'/complete',body));
    await ack(await post('/'+id+'/complete',body));
    expect(await audits(id,'complete')).toBe(1);
    expect(await read(id)).toMatchObject({version:2,status:'done'});
  });
});

describe('task input and privacy fences',()=>{
  it('validates exact fields, dates, UUIDs, versions, assignees and scope relations without writes',async()=>{
    const {id,family}=await setup(),before=await snapshot();
    const badCreates=[
      createInput(family,{idempotency_key:'bad'}),
      createInput(family,{type_key:'system_alert'}),
      createInput(family,{scope:'system'}),
      createInput(family,{family_id:null}),
      createInput(family,{teacher_id:ulid()}),
      createInput(family,{due_at:'2030-02-30T12:00:00.000Z'}),
      createInput(family,{type_key:'next_step',assignee_id:'u_teacher'}),
      createInput(family,{title:'Fake unrestricted title'})
    ];
    for(const body of badCreates)expect((await post('',body)).status).toBe(400);
    for(const body of [change(0),change(-1),change(1.5),change(1,{unexpected:true}),{idempotency_key:key()},{idempotency_key:'not-a-key',expected_version:1}]){
      expect((await post('/'+id+'/complete',body)).status).toBe(400);
    }
    for(const assignee of ['u_teacher','u_marketing','u_sales2','missing-user','role:admin']){
      expect((await post('/'+id+'/assign',change(1,{assignee_id:assignee}))).status).toBe(400);
    }
    expect((await post('/'+id+'/reschedule',change(1,{due_at:'2030-01-17'}))).status).toBe(400);
    expect((await post('/bad/complete',change(1))).status).toBe(400);
    expect((await post('/'+id+'/complete?extra=1',change(1))).status).toBe(400);
    expect((await post('/'+ulid()+'/complete',change(1))).status).toBe(404);
    expect(await snapshot()).toEqual(before);
  });
  it('prevents a second independently keyed open followup for the same family',async()=>{
    const {family}=await setup(),before=await snapshot();
    expect((await post('',createInput(family))).status).toBe(409);
    expect(await snapshot()).toEqual(before);
  });
  it('fences an opted-out family before the asynchronous cancellation handler runs',async()=>{
    const {family,id}=await setup();
    await env.DB.prepare('UPDATE families SET contact_opt_out=1 WHERE id=?').bind(family).run();
    const before=await snapshot();
    expect((await post('/'+id+'/complete',change(1))).status).toBe(404);
    expect((await post('/'+id+'/reschedule',change(1,{due_at:later}))).status).toBe(404);
    expect((await post('/'+id+'/assign',change(1,{assignee_id:'u_admin'}))).status).toBe(404);
    expect((await post('',createInput(family))).status).toBe(409);
    expect(await snapshot()).toEqual(before);
  });
  it('uses the existing family opt-out route and never reopens cancelled contact work',async()=>{
    const {family,id}=await setup();
    const f=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?').bind(family).first<{updated_at:string}>();
    const r=await call(frt,'POST','/api/families/'+family+'/opt-out',{role:'admin',body:{opt_out:true,expected_updated_at:f!.updated_at}});
    expect(r.status).toBe(200);
    expect(await read(id)).toMatchObject({status:'cancelled',version:2});
    expect((await post('/'+id+'/complete',change(2))).status).toBe(409);
    expect((await post('/'+id+'/reschedule',change(2,{due_at:later}))).status).toBe(409);
    expect((await post('/'+id+'/opt-out',{})).status).toBe(404);
  });
  it('replay does not acknowledge a task hidden by family erasure',async()=>{
    const {family,id,input}=await setup();
    const f=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?').bind(family).first<{updated_at:string}>();
    const r=await call(frt,'POST','/api/families/'+family+'/anonymize',{role:'admin',body:{reason:'erasure_request',expected_updated_at:f!.updated_at}});
    expect(r.status).toBe(200);
    expect((await post('',input)).status).toBe(404);
    expect((await post('/'+id+'/complete',change(1))).status).toBe(404);
    expect(await audits(id,'create')).toBe(1);
  });
  it('supports system tasks without a family reference and rejects fabricated family/teacher scopes',async()=>{
    const input={idempotency_key:key(),scope:'system',type_key:'next_step',family_id:null,teacher_id:null,assignee_id:'u_admin',due_at:due};
    const {task_id}=await ack(await post('',input),201);
    const row=await env.DB.prepare('SELECT scope,family_id,teacher_id,version FROM tasks WHERE id=?').bind(task_id).first();
    expect(row).toMatchObject({scope:'system',family_id:null,teacher_id:null,version:1});
    expect((await post('',{...input,idempotency_key:key(),scope:'family'})).status).toBe(400);
    expect((await post('',{...input,idempotency_key:key(),scope:'teacher'})).status).toBe(400);
  });
});
