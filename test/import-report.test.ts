import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { runEvery5m } from '../src/worker/cron';
import { createCard, frt, n, req, resetFamilies, future } from './support/families-harness';
import { call } from './support/harness';
beforeEach(async()=>{
  await env.DB.batch(['import_subscription_rows','import_child_rows','import_family_rows','import_teacher_rows','import_rejections'].map(t=>env.DB.prepare('DELETE FROM '+t)));
  await resetFamilies();
});
async function session(){const r=await req('POST','/imports','admin',{});expect(r.status).toBe(201);return '/imports/'+r.json.id;}
const teacher=(name='Fake Report Teacher')=>({name,gender:'female',max_weekly_minutes:60});
const declaration=(teachers:number)=>({teachers,families:0,children:0,subscriptions:0});
it('report counts durable outcomes without double-counting duplicates, keeps client rejections distinct and reveals no cell data',async()=>{
  const path=await session(),a=await req('POST',path+'/teachers','admin',{row_number:1,cells:teacher()}),b=await req('POST',path+'/teachers','admin',{row_number:2,cells:teacher()});
  expect(a.status).toBe(202);expect(b.status).toBe(202);
  expect(await runJobBatch(env,frt,a.json.job_id)).toBe('done');expect(await runJobBatch(env,frt,b.json.job_id)).toBe('done');
  expect((await req('POST',path+'/rejections','admin',{kind:'teachers',row_number:3,reason_key:'client_invalid'})).status).toBe(201);
  const r=await req('GET',path+'/report','admin');expect(r.status).toBe(200);
  expect(r.json).toMatchObject({total:3,succeeded:1,failed:2,pending:0,duplicates_rejected:1,no_list_price:0});
  expect(r.json.rows).toEqual([
    {kind:'teachers',row_number:1,status:'succeeded',reason_key:null,origin:'server'},
    {kind:'teachers',row_number:2,status:'failed',reason_key:'duplicate_or_ambiguous_teacher',origin:'server'},
    {kind:'teachers',row_number:3,status:'failed',reason_key:'client_invalid',origin:'client'},
  ]);
  expect(JSON.stringify(r.json)).not.toContain('Fake Report Teacher');expect(JSON.stringify(r.json)).not.toContain(a.json.id);
});
it('permission, human-session and creator checks apply to every report operation',async()=>{
  const path=await session(),body={kind:'teachers',row_number:1,reason_key:'client_invalid'};
  for(const [method,suffix,input] of [['GET','/report',undefined],['POST','/rejections',body],['POST','/seal',declaration(0)],['POST','/complete',{}]] as const){
    expect((await req(method,path+suffix,'sales',input)).status).toBe(403);
    expect((await req(method,path+suffix,'owner',input)).status).toBe(404);
    expect((await call(frt,method,'/api'+path+suffix,{token:'imports.manage',body:input})).status).toBe(403);
  }
});
it('seal enforces declared counts, then prevents submissions and completion until every job and row is terminal',async()=>{
  const path=await session(),a=await req('POST',path+'/teachers','admin',{row_number:1,cells:teacher()});expect(a.status).toBe(202);
  expect((await req('POST',path+'/seal','admin',declaration(0))).status).toBe(409);
  expect((await req('POST',path+'/complete','admin',{})).status).toBe(409);
  expect((await req('POST',path+'/seal','admin',declaration(1))).status).toBe(200);
  expect((await req('POST',path+'/teachers','admin',{row_number:2,cells:teacher('Fake Other')})).status).toBe(404);
  expect((await req('POST',path+'/rejections','admin',{kind:'teachers',row_number:2,reason_key:'client_invalid'})).status).toBe(409);
  expect((await req('POST',path+'/complete','admin',{})).status).toBe(409);
  expect(await runJobBatch(env,frt,a.json.job_id)).toBe('done');
  expect((await req('POST',path+'/complete','admin',{})).status).toBe(200);
  expect((await req('GET',path+'/report','admin')).json).toMatchObject({status:'completed',total:1,succeeded:1,pending:0});
  expect(await env.DB.prepare('SELECT rows_count,rows_ok,rows_failed FROM imports WHERE id=?1').bind(path.split('/').pop()).first()).toEqual({rows_count:1,rows_ok:1,rows_failed:0});
});
it('rejection reason is fixed, never success or arbitrary text, and mutually exclusive with staged rows',async()=>{
  const path=await session(),body={kind:'teachers',row_number:1,reason_key:'client_invalid'};
  expect((await req('POST',path+'/rejections','admin',{...body,reason_key:'Fake private value'})).status).toBe(400);
  expect((await req('POST',path+'/rejections','admin',{...body,status:'succeeded'})).status).toBe(400);
  expect((await req('POST',path+'/rejections','admin',body)).status).toBe(201);
  expect((await req('POST',path+'/teachers','admin',{row_number:1,cells:teacher()})).status).toBe(409);
  expect((await req('POST',path+'/teachers','admin',{row_number:2,cells:teacher()})).status).toBe(202);
  expect((await req('POST',path+'/rejections','admin',{...body,row_number:2})).status).toBe(409);
  expect((await req('GET',path+'/report','admin')).json).toMatchObject({total:2,failed:1,pending:1});
});
it.each([true,false])('concurrent staging and rejection cannot both commit (stage first=%s)',async stageFirst=>{
  const path=await session(),body={kind:'teachers',row_number:1,reason_key:'client_invalid'},row={row_number:1,cells:teacher()},real=env.DB,proxy=Object.create(real) as D1Database;
  let writing=false,raced=false;
  proxy.prepare=sql=>{if(sql.startsWith(stageFirst?'INSERT INTO import_teacher_rows':'INSERT INTO import_rejections'))writing=true;return real.prepare(sql);};
  proxy.batch=async stmts=>{
    if(writing&&!raced){raced=true;const other=await req('POST',path+(stageFirst?'/rejections':'/teachers'),'admin',stageFirst?body:row);expect(other.status).toBe(stageFirst?201:202);}
    return real.batch(stmts);
  };
  const r=await req('POST',path+(stageFirst?'/teachers':'/rejections'),'admin',stageFirst?row:body,{DB:proxy});expect(r.status).toBe(409);
  expect((await req('GET',path+'/report','admin')).json.total).toBe(1);
});
it('report pages are bounded and stable across the keyset cursor',async()=>{
  const path=await session(),id=path.split('/').pop(),at=new Date().toISOString();
  await env.DB.prepare("INSERT INTO import_rejections (id,import_id,kind,row_number,reason_key,created_at,updated_at) SELECT 'fake_report_'||value,?1,'teachers',value,'client_invalid',?2,?2 FROM json_each(?3)").bind(id,at,JSON.stringify(Array.from({length:101},(_,i)=>i+1))).run();
  const a=await req('GET',path+'/report','admin');expect(a.json.total).toBe(101);expect(a.json.rows).toHaveLength(100);expect(a.json.next).toEqual({after_kind:'teachers',after_row:100});
  const b=await req('GET',path+'/report?after_kind=teachers&after_row=100','admin');expect(b.json.rows).toEqual([{kind:'teachers',row_number:101,status:'failed',reason_key:'client_invalid',origin:'client'}]);expect(b.json.next).toBeNull();
});
it('sealing fails atomically when a new row is submitted after counts are read',async()=>{
  const path=await session(),real=env.DB,proxy=Object.create(real) as D1Database;let writing=false,raced=false;
  proxy.prepare=sql=>{if(sql.startsWith("UPDATE imports SET status='sealed'"))writing=true;return real.prepare(sql);};
  proxy.batch=async stmts=>{
    if(writing&&!raced){raced=true;expect((await req('POST',path+'/teachers','admin',{row_number:1,cells:teacher()})).status).toBe(202);}
    return real.batch(stmts);
  };
  expect((await req('POST',path+'/seal','admin',declaration(0),{DB:proxy})).status).toBe(409);
  expect((await req('GET',path+'/report','admin')).json).toMatchObject({status:'open',total:1,pending:1});
});
it('terminal row is not enough for completion while its job is still runnable',async()=>{
  const path=await session(),a=await req('POST',path+'/teachers','admin',{row_number:1,cells:teacher()});expect(a.status).toBe(202);
  await env.DB.prepare("UPDATE import_teacher_rows SET status='failed',name=NULL,reason_key='job_failed_or_expired' WHERE id=?1").bind(a.json.id).run();
  expect((await req('POST',path+'/seal','admin',declaration(1))).status).toBe(200);
  expect((await req('POST',path+'/complete','admin',{})).status).toBe(409);
  expect(await runJobBatch(env,frt,a.json.job_id)).toBe('done');
  expect((await req('POST',path+'/complete','admin',{})).status).toBe(200);
  expect((await req('GET',path+'/report','admin')).json).toMatchObject({status:'completed',total:1,succeeded:0,failed:1,pending:0});
});
it('completion commit rechecks jobs after a terminal-row snapshot',async()=>{
  const path=await session(),a=await req('POST',path+'/teachers','admin',{row_number:1,cells:teacher()});expect(a.status).toBe(202);
  expect(await runJobBatch(env,frt,a.json.job_id)).toBe('done');expect((await req('POST',path+'/seal','admin',declaration(1))).status).toBe(200);
  const real=env.DB,proxy=Object.create(real) as D1Database;let writing=false,raced=false;
  proxy.prepare=sql=>{if(sql.startsWith("UPDATE imports SET status='completed'"))writing=true;return real.prepare(sql);};
  proxy.batch=async stmts=>{if(writing&&!raced){raced=true;await real.prepare("UPDATE jobs SET status='queued' WHERE id=?1").bind(a.json.job_id).run();}return real.batch(stmts);};
  expect((await req('POST',path+'/complete','admin',{}, {DB:proxy})).status).toBe(409);
  expect((await req('GET',path+'/report','admin')).json).toMatchObject({status:'sealed',total:1,succeeded:1});
});
it('a concurrent seal prevents a previously validated staging submission from committing',async()=>{
  const path=await session(),real=env.DB,proxy=Object.create(real) as D1Database;let writing=false,raced=false;
  proxy.prepare=sql=>{if(sql.startsWith('INSERT INTO import_teacher_rows'))writing=true;return real.prepare(sql);};
  proxy.batch=async stmts=>{if(writing&&!raced){raced=true;expect((await req('POST',path+'/seal','admin',declaration(0))).status).toBe(200);}return real.batch(stmts);};
  expect((await req('POST',path+'/teachers','admin',{row_number:1,cells:teacher()},{DB:proxy})).status).toBe(409);
  expect((await req('GET',path+'/report','admin')).json).toMatchObject({status:'sealed',total:0});
});
it('completion rechecks succeeded count at commit when a terminal row is erased',async()=>{
  const path=await session(),a=await req('POST',path+'/teachers','admin',{row_number:1,cells:teacher()});expect(a.status).toBe(202);
  expect(await runJobBatch(env,frt,a.json.job_id)).toBe('done');expect((await req('POST',path+'/seal','admin',declaration(1))).status).toBe(200);
  const real=env.DB,proxy=Object.create(real) as D1Database;let writing=false,raced=false;
  proxy.prepare=sql=>{if(sql.startsWith("UPDATE imports SET status='completed'"))writing=true;return real.prepare(sql);};
  proxy.batch=async stmts=>{if(writing&&!raced){raced=true;await real.prepare("UPDATE import_teacher_rows SET status='erased',reason_key='family_erased' WHERE id=?1").bind(a.json.id).run();}return real.batch(stmts);};
  expect((await req('POST',path+'/complete','admin',{}, {DB:proxy})).status).toBe(409);
  expect((await req('GET',path+'/report','admin')).json).toMatchObject({status:'sealed',total:1,succeeded:0,failed:1,pending:0});
  expect((await req('POST',path+'/complete','admin',{})).status).toBe(200);
});
it('QA-I16: a run that stops midway reports what never arrived, and reused families are not counted as created',async()=>{
  const declared={teachers:0,families:2,children:3,subscriptions:0};
  expect((await req('POST','/imports','admin',{declared:{...declared,children:-1}})).status).toBe(400);
  expect((await req('POST','/imports','admin',{declared:{families:2}})).status).toBe(400);
  const s=await req('POST','/imports','admin',{declared});expect(s.status).toBe(201);const path='/imports/'+s.json.id;
  await createCard('+12125550186',{parent_name:'Fake Existing Parent'});
  const cells=(phone:string)=>({phone,parent_name:'Fake Existing Parent',source_key:'other',assignee_id:'u_sales',next_step:'Fake review',next_step_at:future()});
  for(const [row,phone] of [[1,'+12125550186'],[2,'+12125550187']] as const){const r=await req('POST',path+'/families','admin',{row_number:row,cells:cells(phone)});expect(r.status).toBe(202);expect(await runJobBatch(env,frt,r.json.job_id)).toBe('done');}
  for(const row of [1,2]){const r=await req('POST',path+'/children','admin',{row_number:row,cells:{family_row_number:2,name:'Fake Child '+row}});expect(r.status).toBe(202);expect(await runJobBatch(env,frt,r.json.job_id)).toBe('done');}
  // child row 3 is never sent: the browser run stopped.
  const r=await req('GET',path+'/report','admin');expect(r.status).toBe(200);
  expect(r.json).toMatchObject({status:'open',declared,total:4,succeeded:4,existing:1,failed:0,pending:0});
  expect(r.json.by_kind.families).toMatchObject({total:2,succeeded:2,existing:1});
  expect(r.json.by_kind.children).toMatchObject({total:2,succeeded:2,existing:0});
  // the counts declared up front cannot be changed at seal time
  expect((await req('POST',path+'/seal','admin',{...declared,children:2})).status).toBe(409);
});

it('QA-I16: a sealed session whose browser disappeared auto-completes after the grace once every row is terminal; pending rows and fresh seals wait',async()=>{
  const path=await session(),id=path.split('/').pop()!;
  const a=await req('POST',path+'/teachers','admin',{row_number:1,cells:teacher()});expect(a.status).toBe(202);
  expect((await req('POST',path+'/rejections','admin',{kind:'teachers',row_number:2,reason_key:'client_invalid'})).status).toBe(201);
  expect((await req('POST',path+'/seal','admin',{teachers:2,families:0,children:0,subscriptions:0})).status).toBe(200);
  expect(await runJobBatch(env,frt,a.json.job_id)).toBe('done');
  await env.DB.prepare('UPDATE imports SET updated_at=?2 WHERE id=?1').bind(id,new Date(Date.now()-11*60*1000).toISOString()).run();
  const p2=await session(),id2=p2.split('/').pop()!;
  const c=await req('POST',p2+'/teachers','admin',{row_number:1,cells:teacher('Fake Pending Teacher')});expect(c.status).toBe(202);
  expect((await req('POST',p2+'/seal','admin',declaration(1))).status).toBe(200);
  await env.DB.prepare('UPDATE imports SET updated_at=?2 WHERE id=?1').bind(id2,new Date(Date.now()-11*60*1000).toISOString()).run();
  const p3=await session(),id3=p3.split('/').pop()!;
  const d=await req('POST',p3+'/teachers','admin',{row_number:1,cells:teacher('Fake Fresh Seal')});expect(d.status).toBe(202);
  expect((await req('POST',p3+'/seal','admin',declaration(1))).status).toBe(200);
  expect(await runJobBatch(env,frt,d.json.job_id)).toBe('done');
  expect((await runEvery5m(env,frt,new Date())).failed).toEqual([]);
  expect(await env.DB.prepare('SELECT status,rows_ok,rows_failed FROM imports WHERE id=?1').bind(id).first()).toEqual({status:'completed',rows_ok:1,rows_failed:1});
  expect(await env.DB.prepare('SELECT status FROM imports WHERE id=?1').bind(id2).first()).toEqual({status:'sealed'});
  expect(await env.DB.prepare('SELECT status FROM imports WHERE id=?1').bind(id3).first()).toEqual({status:'sealed'});
});
