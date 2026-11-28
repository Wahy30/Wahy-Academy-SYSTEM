import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { addDays, cairoToday, zonedToUtc } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);
const secrets={email:'fictional-private@example.test',notes:'Fake private card note',child:'Fake Private Child',objection:'Fake private objection',history:'Fake private history',plan:'Fake private trial plan'};

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('family and pipeline projections preserve role scope and trim marketing detail; trial plan follows assignment',async()=>{
  const f=await createCard('+12025550189',{email:secrets.email,notes:secrets.notes,assignee_id:'u_sales'});
  const id=f.family.id, path='/families/'+id, history='/pipeline/families/'+id+'/history';
  const child=await req('POST',path+'/children','admin',{name:secrets.child});
  expect(child.status).toBe(201);
  expect((await req('POST',path+'/objections','admin',{objection_key:'price',note:secrets.objection})).status).toBe(201);
  expect((await req('POST','/pipeline/families/'+id+'/move','admin',{to_stage_key:'qualified',expected_last_history_id:null,note:secrets.history})).status).toBe(200);
  const teacher=await req('POST','/teachers','admin',{name:'Fake Teacher',gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id:'u_teacher'});
  expect(teacher.status).toBe(201);
  const tid=teacher.json.teacher.id, day=addDays(cairoToday(new Date()),7);
  for(let w=0;w<7;w++)expect((await req('POST','/teachers/'+tid+'/availability','admin',{weekday:w,start_local:'18:00',end_local:'22:00'})).status).toBe(201);
  const booked=await req('POST','/trials','admin',{child_id:child.json.children[0].id,teacher_id:tid,starts_at:zonedToUtc(day,'19:00','Africa/Cairo').toISOString(),duration_min:30});
  expect(booked.status).toBe(201);
  const tr=booked.json.trial, tp='/trials/'+tr.id;
  await env.DB.prepare('UPDATE trials SET starts_at=?2 WHERE id=?1').bind(tr.id,new Date(Date.now()-600001).toISOString().replace(/\.\d{3}Z$/,'.000Z')).run();
  const a=await req('POST',tp+'/attendance','admin',{status:'attended',expected_updated_at:tr.updated_at});
  expect(a.status).toBe(200);
  expect((await req('POST',tp+'/report','admin',{level_key:'beginner',plan:secrets.plan,lessons_per_week:2,expected_updated_at:a.json.trial.updated_at})).status).toBe(200);
  for(const role of ['owner','admin','coordinator','sales','marketing'] as const){
    const card=await req('GET',path,role), hist=await req('GET',history,role), list=await req('GET','/families',role);
    expect(card.status).toBe(200);expect(hist.status).toBe(200);expect(list.status).toBe(200);
    const marketing=role==='marketing';
    expect(card.json.family).toMatchObject({id,source_key:'whatsapp_ad',email:marketing?null:secrets.email,notes:marketing?null:secrets.notes});
    expect(card.json.children[0].name).toBe(marketing?null:secrets.child);
    expect(card.json.objections[0]).toMatchObject({objection_key:'price',note:marketing?null:secrets.objection});
    expect(hist.json.history.find((r:any)=>r.to_stage_key==='qualified').note).toBe(marketing?null:secrets.history);
    const summary=list.json.families.find((r:any)=>r.id===id);expect(summary).toMatchObject({id,source_key:'whatsapp_ad'});
    for(const k of ['email','notes','children','objections','history'])expect(summary).not.toHaveProperty(k);
    if(marketing){expect(card.json.contacts[0]).not.toHaveProperty('phone_e164');expect(JSON.stringify(card.json)).not.toContain(secrets.child);}
    else expect(card.json.contacts[0].phone_e164).toBe('+12025550189');
  }
  for(const p of [path,history,'/families'])expect((await req('GET',p,'teacher')).status).toBe(403);
  const checkTrial=async(role:'owner'|'admin'|'coordinator'|'sales'|'marketing'|'teacher',plan:string|null)=>{
    const one=await req('GET',tp,role),list=await req('GET','/trials?family_id='+id,role);
    expect(one.status).toBe(200);expect(list.status).toBe(200);
    for(const t of [one.json.trial,list.json.trials.find((r:any)=>r.id===tr.id)])expect(t.report).toMatchObject({plan,level_key:'beginner',lessons_per_week:2});
  };
  for(const role of ['owner','admin','coordinator','sales','teacher'] as const)await checkTrial(role,secrets.plan);
  await checkTrial('marketing',null);
  const fresh=await req('GET',path,'admin');
  expect((await req('PATCH',path,'admin',{assignee_id:'u_sales2',expected_updated_at:fresh.json.family.updated_at})).status).toBe(200);
  expect((await req('GET',path,'sales')).status).toBe(404);
  expect((await req('GET',history,'sales')).status).toBe(404);
  expect((await req('GET','/families','sales')).json.families).toEqual([]);
  await checkTrial('sales',null);
  for(const role of ['owner','admin','coordinator','teacher'] as const)await checkTrial(role,secrets.plan);
  expect((await req('GET',path,'admin')).json.family.notes).toBe(secrets.notes);
},120000);
