import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { MAX_NAME_UNITS, normalizedMultilineText, normalizedText } from '../src/shared/text';
import { addDays,CAIRO_TZ,localDate,weekdayOf,zonedToUtc } from '../src/shared/time';
import { runJobBatch } from '../src/worker/jobs';
import { cardInput,createCard,frt,n,req,resetFamilies } from './support/families-harness';

beforeEach(async()=>{await env.DB.batch(['import_child_rows','import_family_rows','import_teacher_rows'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
const dirty='  \u202eمُعَلِّم\u202c\u200b   العَرَبِيَّة\u2069  ',clean='مُعَلِّم العَرَبِيَّة'.normalize('NFC');
const invalid=['\0','\u001f','\u007f','\u0085','\r','\n','\u2028','\u2029'];
const teacherInput={name:dirty,gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id:'u_teacher'};
const denied=async(r:Promise<{status:number;json:any}>)=>expect(await r).toMatchObject({status:400,json:{error:{code:'validation'}}});
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('normalizes Arabic words and NFC but preserves both joining characters',()=>{
  expect(normalizedText(dirty,'name',120,true)).toBe(clean);
  for(const word of ['العَرَبِيَّة','مُعَلِّم','م\u200cعلم','م\u200dعلم'])expect(normalizedText(word,'name',120,true)).toBe(word.normalize('NFC'));
  expect(normalizedText('Cafe\u0301\u200e\u061c\u202a\u2066\u2060\ufeff\u00ad\u180e\u206a','name',120,true)).toBe('Café');
  for(const control of invalid)expect(()=>normalizedText('Fake'+control+'Name','name',120,true)).toThrow();
  for(const blank of [null,undefined,'',' \u200b\u202e\u2069 ','\u200c\u200d'])expect(()=>normalizedText(blank,'name',120,true)).toThrow();
  expect(normalizedText('متابعة\u2028  تجريبية','note',120,false,false)).toBe('متابعة تجريبية');
  expect(()=>normalizedText('Fake\nNote','note',120,false,false)).toThrow();
});
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('validates create and patch names/notes for families, children and teachers and user creation',async()=>{
  for(const name of [null,'','\u200b\u200d',...invalid.map(c=>'Fake'+c+'Name')])await denied(req('POST','/families','admin',cardInput('+12125550120',{parent_name:name})));
  for(const key of ['next_step','notes'])await denied(req('POST','/families','admin',cardInput('+12125550120',{[key]:'Fake\0Text'})));
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(0);
  const f=(await createCard('+12125550120',{parent_name:dirty,next_step:dirty,notes:dirty})).family;
  expect(f).toMatchObject({parent_name:clean,next_step:clean,notes:clean});
  for(const key of ['parent_name','next_step','notes'])await denied(req('PATCH','/families/'+f.id,'admin',{expected_updated_at:f.updated_at,[key]:'Fake\u0085Text'}));
  await denied(req('PATCH','/families/'+f.id,'admin',{expected_updated_at:f.updated_at,parent_name:null}));
  expect(await req('PATCH','/families/'+f.id,'admin',{expected_updated_at:f.updated_at,parent_name:'Cafe\u0301'})).toMatchObject({status:200,json:{family:{parent_name:'Café'}}});
  await denied(req('POST','/families/'+f.id+'/children','admin',{name:'\u200b'}));
  const child=await req('POST','/families/'+f.id+'/children','admin',{name:dirty,notes:dirty});expect(child.status).toBe(201);
  const ch=child.json.children[0];expect(ch).toMatchObject({name:clean,notes:clean});
  await denied(req('PATCH','/families/'+f.id+'/children/'+ch.id,'admin',{expected_updated_at:ch.updated_at,name:'Fake\nChild'}));
  expect(await req('PATCH','/families/'+f.id+'/children/'+ch.id,'admin',{expected_updated_at:ch.updated_at,name:'Cafe\u0301'})).toMatchObject({status:200});
  expect(await env.DB.prepare('SELECT name FROM children WHERE id=?1').bind(ch.id).first()).toEqual({name:'Café'});
  await denied(req('POST','/teachers','admin',{...teacherInput,name:'Fake\u2028Teacher'}));
  const tr=await req('POST','/teachers','admin',teacherInput);expect(tr.status).toBe(201);const t=tr.json.teacher;expect(t.name).toBe(clean);
  await denied(req('PATCH','/teachers/'+t.id,'admin',{expected_updated_at:t.updated_at,name:'\u200b\u202e'}));
  expect(await req('PATCH','/teachers/'+t.id,'admin',{expected_updated_at:t.updated_at,name:'Cafe\u0301'})).toMatchObject({status:200,json:{teacher:{name:'Café'}}});
  const user={username:'fake_name_test',email:'fake_name_test@example.test',role:'sales',password:'Fake-password-123'};
  await denied(req('POST','/users','owner',{...user,name:'Fake\u007fUser'}));
  expect(await req('POST','/users','owner',{...user,name:dirty})).toMatchObject({status:201,json:{user:{name:clean}}});
});
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('normalizes pipeline and lesson notes and refuses controls before mutation',async()=>{
  const f=(await createCard('+12125550121',{timezone:'America/New_York'})).family;
  const move='/pipeline/families/'+f.id+'/move',history=(await req('GET','/pipeline/families/'+f.id+'/history','admin')).json.current;
  const moveBody={to_stage_key:'qualified',expected_last_history_id:history.last_history_id};
  await denied(req('POST',move,'admin',{...moveBody,note:'Fake\0Note'}));
  expect(await req('POST',move,'admin',{...moveBody,note:dirty})).toMatchObject({status:200});
  expect(await env.DB.prepare('SELECT note FROM stage_history WHERE family_id=?1').bind(f.id).first()).toEqual({note:clean});
  const ch=(await req('POST','/families/'+f.id+'/children','admin',{name:'Fake Child'})).json.children[0];
  const tr=await req('POST','/teachers','admin',teacherInput);expect(tr.status).toBe(201);const t=tr.json.teacher.id;
  for(let wd=0;wd<7;wd++)expect((await req('POST','/teachers/'+t+'/availability','admin',{weekday:wd,start_local:'16:00',end_local:'23:00'})).status).toBe(201);
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter(l=>!l.startsWith('--')).join('\n')).run();
  const day=addDays(localDate(new Date()),1),sub=await req('POST','/subscriptions','coordinator',{child_id:ch.id,teacher_id:t,package_id:'pkg_m30_w2',currency:'USD',tz:CAIRO_TZ,schedules:[{weekday:weekdayOf(day),start_local:'19:00'},{weekday:weekdayOf(addDays(day,3)),start_local:'19:00'}]});
  expect(sub.status).toBe(201);const s=sub.json.subscription;
  const {results:ls}=await env.DB.prepare("SELECT id,updated_at FROM lessons WHERE subscription_id=?1 AND starts_at>?2 AND status='scheduled' ORDER BY starts_at").bind(s.id,new Date().toISOString()).all<{id:string;updated_at:string}>();
  expect(ls.length).toBeGreaterThanOrEqual(2);
  const l1=ls[0]!,l2=ls[1]!,cancel='/lessons/'+l1.id+'/cancel',reschedule='/lessons/'+l2.id+'/reschedule',stop='/subscriptions/'+s.id+'/stop';
  const c={expected_updated_at:l1.updated_at,changed_by_party:'family'},r={expected_updated_at:l2.updated_at,changed_by_party:'family',starts_at:zonedToUtc(addDays(day,8),'21:00',CAIRO_TZ).toISOString()},z={expected_updated_at:s.updated_at,stop_reason_key:'other'};
  for(const [path,body] of [[cancel,c],[reschedule,r],[stop,z]] as const)await denied(req('POST',path,'coordinator',{...body,note:'Fake\u0080Note'}));
  expect((await req('POST',cancel,'coordinator',{...c,note:dirty})).status).toBe(200);
  expect((await req('POST',reschedule,'coordinator',{...r,note:dirty})).status).toBe(201);
  expect((await req('POST',stop,'coordinator',{...z,note:dirty})).status).toBe(200);
  for(const l of [l1,l2])expect(await env.DB.prepare('SELECT note FROM lessons WHERE id=?1').bind(l.id).first()).toEqual({note:clean});
  expect(await env.DB.prepare('SELECT stop_note FROM subscriptions WHERE id=?1').bind(s.id).first()).toEqual({stop_note:clean});
});
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('rejects empty names at import staging and again in the job, and compares legacy teacher names after NFC',async()=>{
  const session=await req('POST','/imports','admin',{});expect(session.status).toBe(201);
  const path='/imports/'+session.json.id,base={phone:'+12125550122',source_key:'other',assignee_id:'u_sales',next_step:'Fake review',next_step_at:new Date(Date.now()+86400000).toISOString()};
  for(const name of [null,'','\u200b\u202e','Fake\0Name'])await denied(req('POST',path+'/families','admin',{row_number:1,cells:{...base,parent_name:name}}));
  expect(await n('SELECT COUNT(*) AS n FROM import_family_rows')).toBe(0);
  const staged=await req('POST',path+'/families','admin',{row_number:1,cells:{...base,parent_name:dirty}});expect(staged.status).toBe(202);
  expect(await env.DB.prepare('SELECT parent_name FROM import_family_rows WHERE id=?1').bind(staged.json.id).first()).toEqual({parent_name:clean});
  await env.DB.prepare("UPDATE import_family_rows SET parent_name=?1 WHERE id=?2").bind('\u200b\u200d',staged.json.id).run();
  expect(await runJobBatch(env,frt,staged.json.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT status,reason_key,parent_name FROM import_family_rows WHERE id=?1').bind(staged.json.id).first()).toEqual({status:'failed',reason_key:'invalid_family',parent_name:null});
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(0);
  const old=await req('POST','/teachers','admin',{...teacherInput,user_id:null,name:'Café'});expect(old.status).toBe(201);
  await env.DB.prepare('UPDATE teachers SET name=?1 WHERE id=?2').bind('Cafe\u0301',old.json.teacher.id).run();
  const cells={name:'CAFé',gender:'female',max_weekly_minutes:60};
  const dup=await req('POST',path+'/teachers','admin',{row_number:1,cells});expect(dup.status).toBe(202);
  expect(await runJobBatch(env,frt,dup.json.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT status,reason_key,name FROM import_teacher_rows WHERE id=?1').bind(dup.json.id).first()).toEqual({status:'failed',reason_key:'duplicate_or_ambiguous_teacher',name:null});
  expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(1);
  const ok=await req('POST',path+'/teachers','admin',{row_number:2,cells:{...cells,name:'Cafe\u0301 distinct'}});expect(ok.status).toBe(202);
  expect(await runJobBatch(env,frt,ok.json.job_id)).toBe('done');
  expect(await n("SELECT COUNT(*) AS n FROM teachers WHERE name='Café distinct'")).toBe(1);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('rejects unpaired surrogates without rejecting valid pairs, preserves multiline content and counts UTF-16 units',()=>{
  for(const v of ['\uD800','\uDFFF','Fake\uD800Name','\uD800\uD800','\uDC00\uD800']){
    expect(()=>normalizedText(v,'name',MAX_NAME_UNITS,true)).toThrow();
    expect(()=>normalizedText(v,'note',500,false,false)).toThrow();
    expect(()=>normalizedMultilineText(v,'plan',2000)).toThrow();
  }
  const boundary='😀'.repeat(60);
  expect(normalizedText(boundary,'name',MAX_NAME_UNITS,true)).toBe(boundary);
  expect(()=>normalizedText(boundary+'A','name',MAX_NAME_UNITS,true)).toThrow();
  expect(normalizedMultilineText('  Cafe\u0301\u200b  \r\n  مُعَلِّم\u202e  ','plan',2000)).toBe('Café\nمُعَلِّم');
  for(const v of ['Fake\0Plan','Fake\u0085Plan','Fake\u007fPlan','\u202e\n\u2069','\u200b\n\u200b','\n\n','Fake\rPlan'])expect(()=>normalizedMultilineText(v,'plan',2000)).toThrow();
});
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('real name and note routes reject lone surrogates; GET and audit use the cleaned value',async()=>{
  const bad='Fake\uD800Name',phone='+12125550123',user={username:'fake_clean_name',email:'fake_clean_name@example.test',role:'sales',password:'Fake-password-123'};
  const audit=async(entity:string,id:string,key:string,expected:unknown)=>{
    const row=await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity=?1 AND entity_id=?2 AND action='create'").bind(entity,id).first<{after_json:string}>();
    expect(row).not.toBeNull();expect(JSON.parse(row!.after_json)[key]).toBe(expected);
  };
  await denied(req('POST','/families','admin',cardInput(phone,{parent_name:bad})));
  const f=(await createCard(phone,{parent_name:dirty,notes:'\u202e\u200b'})).family;
  const childPath='/families/'+f.id+'/children',objectionPath='/families/'+f.id+'/objections';
  await denied(req('POST',childPath,'admin',{name:bad}));
  await denied(req('POST',objectionPath,'admin',{objection_key:'other',note:bad}));
  await denied(req('POST','/teachers','admin',{...teacherInput,name:bad}));
  await denied(req('POST','/users','owner',{...user,name:bad}));
  const ch=await req('POST',childPath,'admin',{name:dirty});expect(ch.status).toBe(201);const c=ch.json.children[0];
  const tr=await req('POST','/teachers','admin',teacherInput);expect(tr.status).toBe(201);const t=tr.json.teacher;
  const ur=await req('POST','/users','owner',{...user,name:dirty});expect(ur.status).toBe(201);const u=ur.json.user;
  const obj=await req('POST',objectionPath,'admin',{objection_key:'other',note:'\u202e\u2069\u200b'});expect(obj.status).toBe(201);
  const o=obj.json.objections[0],card=await req('GET','/families/'+f.id,'admin');
  expect(card.json).toMatchObject({family:{parent_name:clean,notes:null},children:[{id:c.id,name:clean}],objections:[{id:o.id,note:null}]});
  expect(await env.DB.prepare('SELECT note FROM family_objections WHERE id=?1').bind(o.id).first()).toEqual({note:null});
  expect(await env.DB.prepare('SELECT notes FROM families WHERE id=?1').bind(f.id).first()).toEqual({notes:null});
  expect((await req('GET','/teachers/'+t.id,'admin')).json.teacher.name).toBe(clean);
  expect((await req('GET','/users','owner')).json.users.find((x:{id:string})=>x.id===u.id)?.name).toBe(clean);
  await audit('families',f.id,'parent_name',clean);await audit('children',c.id,'name',clean);await audit('teachers',t.id,'name',clean);await audit('users',u.id,'name',clean);await audit('family_objections',o.id,'note',null);
  const max='😀'.repeat(60),over=max+'A';
  for(const [path,role,id,exp] of [[childPath,'admin',c.id,c.updated_at],['/teachers','admin',t.id,t.updated_at],['/users','owner',u.id,u.updated_at]] as const){
    await denied(req('PATCH',path+'/'+id,role,{name:bad,expected_updated_at:exp}));
    await denied(req('PATCH',path+'/'+id,role,{name:over,expected_updated_at:exp}));
    expect((await req('PATCH',path+'/'+id,role,{name:max,expected_updated_at:exp})).status).toBe(200);
  }
});
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('preapproved message create and patch reject invalid content and persist cleaned multiline text',async()=>{
  const path='/preapproved-messages',raw='  Cafe\u0301\u200b \r\n  مُعَلِّم\u202e  ',expected='Café\nمُعَلِّم';
  const bad=['Fake\uD800','Fake\0Message','Fake\u0085Message','\u202e\n\u2069','\u200b\n\u200b'];
  for(const message_text of bad)await denied(req('POST',path,'admin',{message_text}));
  const created=await req('POST',path,'admin',{message_text:raw});expect(created.status).toBe(201);
  const row=created.json.message;expect(row.message_text).toBe(expected);
  for(const message_text of bad)await denied(req('PATCH',path+'/'+row.id,'admin',{message_text,expected_updated_at:row.updated_at}));
  const listed=await req('GET',path,'admin');expect(listed.status).toBe(200);
  expect(JSON.stringify(listed.json)).toContain(JSON.stringify(expected).slice(1,-1));
  const audit=await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity='preapproved_map' AND entity_id=?1 AND action='create'").bind(row.id).first<{after_json:string}>();
  expect(JSON.parse(audit!.after_json).message_text).toBe(expected);
});
