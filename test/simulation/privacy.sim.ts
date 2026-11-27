import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '../../src/contracts/types';
import { ulid } from '../../src/shared/ulid';
import { startClock } from './clock';
import { createSimulationApi, seedAcademy, SEED, type Academy, type SimulationApi } from './seed';

type Row={id:string;updated_at:string;[key:string]:unknown};
type Clock=ReturnType<typeof startClock>;
type Family=Academy['families'][number];
const MIN=60_000;
const db=()=>env.DB;
async function rows<T=Row>(sql:string,...args:unknown[]):Promise<T[]>{return (await db().prepare(sql).bind(...args).all<T>()).results;}
async function one<T=Row>(sql:string,...args:unknown[]):Promise<T>{const r=await db().prepare(sql).bind(...args).first<T>();if(!r)throw Error('missing row: '+sql);return r;}
const count=async(sql:string,...args:unknown[])=>(await one<{n:number}>(sql,...args)).n;
const snapshot=(tables:readonly string[])=>Promise.all(tables.map(t=>rows('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id,handler':'id'))));
async function ok<T>(api:SimulationApi,method:string,path:string,actor:string,status:number,body?:unknown):Promise<T>{const r=await api<T>(method,path,actor,body);expect(r.status,method+' '+path+': '+JSON.stringify(r.body)).toBe(status);return r.body;}
const deny=async(api:SimulationApi,method:string,path:string,actor:string,status:401|403|404|409,body?:unknown)=>{const r=await ok<{error:{code:string}}>(api,method,path,actor,status,body);expect(r.error.code).toBe(({401:'unauthorized',403:'forbidden',404:'not_found',409:'conflict'} as const)[status]);};
const ids=(rs:readonly {id:string}[])=>rs.map(r=>r.id).sort();
const noKeys=(r:object,keys:readonly string[])=>{for(const k of keys)expect(r).not.toHaveProperty(k);};
function at(clock:Clock,iso:string){clock.advance(Date.parse(iso)-clock.now().getTime());}
const trialBody=(family:Family,teacher_id:string,starts_at='2026-01-18T14:00:00.000Z')=>({child_id:family.children[0]!.id,teacher_id,starts_at,duration_min:30});
const subBody=(family:Family,teacher_id:string,package_id:string,time='16:00')=>({child_id:family.children[0]!.id,teacher_id,package_id,currency:'USD',start_date:'2026-01-19',tz:'Africa/Cairo',schedules:[{weekday:1,start_local:time},{weekday:2,start_local:time}]});
const version=async(id:string)=>(await one<{updated_at:string}>('SELECT updated_at FROM families WHERE id=?',id)).updated_at;

describe.sequential('F5 privacy and permissions',()=>{
  let academy:Academy,packageId:string;
  const f=(i:number)=>academy.families[i]!,t=(i:number)=>academy.teachers[i]!.id,staff=(role:Role,i=0)=>academy.staff.filter(s=>s.role===role)[i]!.id;
  beforeAll(async()=>{
    const clock=startClock();try{
      academy=await seedAcademy(createSimulationApi(clock.now),clock.now);
      packageId=(await one<{id:string}>("SELECT id FROM packages WHERE key='m30_w2' AND active=1 AND deleted_at IS NULL")).id;
      const stamp=clock.now().toISOString();
      await db().prepare("INSERT INTO price_list(id,package_id,currency,amount,effective_from,created_at,created_by,updated_at) VALUES(?,?,'USD',4000,'2026-01-01',?,'seed:simulation',?)").bind(ulid(),packageId,stamp,stamp).run();
    }finally{clock.restore();}
  },600_000);
  function scenario(id:string,label:string,fn:(api:SimulationApi,clock:Clock)=>Promise<void>){
    // Only owner-confirmed finding IDs invert the result. A fixed invariant must fail the suite until unmarked.
    const knownGap=['SIM-F-054','SIM-F-055','SIM-F-059'].includes(id),register=knownGap?it.fails:it;
    register(id+' '+label+(knownGap?' [OPEN FINDING]':''),async()=>{
      const clock=startClock();try{clock.advance(MIN);await fn(createSimulationApi(clock.now),clock);console.log(JSON.stringify({phase:'F5',seed:SEED,id,knownGap,outcome:knownGap?'unexpected_pass_remove_fails_after_review':'pass',findings:[]}));}
      catch(e){console.log(JSON.stringify({phase:'F5',seed:SEED,id,knownGap,outcome:knownGap?'expected_failure_check_evidence':'failure',findings:[{id,check:label,evidence:e instanceof Error?e.message:String(e)}]}));throw e;}finally{clock.restore();}
    },600_000);
  }
  const enroll=(api:SimulationApi,family:Family,teacher:string,time='16:00',actor=academy.admin)=>ok<{subscription:Row}>(api,'POST','/subscriptions',actor,201,subBody(family,teacher,packageId,time)).then(r=>r.subscription);
  const getSub=(api:SimulationApi,id:string,actor=academy.admin)=>ok<{subscription:Row}>(api,'GET','/subscriptions/'+id,actor,200).then(r=>r.subscription);
  const book=(api:SimulationApi,family:Family,teacher:string,starts?:string)=>ok<{trial:Row}>(api,'POST','/trials',family.salesId,201,trialBody(family,teacher,starts)).then(r=>r.trial);
  const lessonList=(api:SimulationApi,id:string,actor=academy.admin)=>ok<{lessons:Row[]}>(api,'GET','/lessons?subscription_id='+id,actor,200).then(r=>r.lessons);
  scenario('SIM-F-051','family ownership, phone field removal and role matrix',async(api)=>{
    const a=f(0),b=f(1),path='/families/'+a.id,phone=(await one<{phone_e164:string}>('SELECT phone_e164 FROM family_contacts WHERE family_id=? AND is_primary=1',a.id)).phone_e164;
    const expected=academy.families.filter(x=>x.salesId===a.salesId).map(x=>x.id).sort();
    const mine=await ok<{families:Row[]}>(api,'GET','/families?limit=100',a.salesId,200);expect(ids(mine.families)).toEqual(expected);
    for(const actor of [staff('owner'),academy.admin,staff('coordinator'),a.salesId]){
      const card=await ok<{family:Row;contacts:Row[]}>(api,'GET',path,actor,200);expect(card.family.id).toBe(a.id);expect(card.contacts).toHaveLength(1);expect(card.contacts[0]).toHaveProperty('phone_e164',phone);
    }
    const marketing=staff('marketing'),view=await ok<{family:Row;contacts:Row[]}>(api,'GET',path,marketing,200);
    expect(view.family.id).toBe(a.id);expect(view.contacts).toHaveLength(1);noKeys(view.contacts[0]!,['phone_e164']);expect(JSON.stringify(view)).not.toContain(phone);
    const list=await ok<{families:Row[]}>(api,'GET','/families?limit=100',marketing,200);expect(list.families).toHaveLength(100);for(const r of list.families)noKeys(r,['primary_phone','phone_e164']);
    const snap=await snapshot(['families','family_contacts','children','events','audit_log']);
    await deny(api,'GET',path,b.salesId,404);await deny(api,'PATCH',path,b.salesId,404,{expected_updated_at:await version(a.id),next_step:'SIM unauthorized'});
    await deny(api,'PATCH',path,marketing,403,{expected_updated_at:await version(a.id),next_step:'SIM unauthorized'});
    await deny(api,'GET','/families/lookup?phone='+encodeURIComponent(phone),marketing,403);await deny(api,'GET',path,staff('teacher'),403);await deny(api,'GET',path,'sim_unknown_actor',401);
    await deny(api,'POST',path+'/anonymize',a.salesId,403,{reason:'test_data',expected_updated_at:await version(a.id)});
    expect(await snapshot(['families','family_contacts','children','events','audit_log'])).toEqual(snap);
  });
  scenario('SIM-F-052','teacher scope across profiles, trials, subscriptions and lesson writes',async(api,clock)=>{
    const a=f(2),b=f(3),teacher=staff('teacher',0),other=staff('teacher',1),x=await book(api,a,t(0)),y=await book(api,b,t(1));
    const sa=await enroll(api,a,t(0)),sb=await enroll(api,b,t(1));
    expect(ids((await ok<{teachers:Row[]}>(api,'GET','/teachers',teacher,200)).teachers)).toEqual([t(0)]);
    await deny(api,'GET','/teachers/'+t(1),teacher,404);
    expect(ids((await ok<{trials:Row[]}>(api,'GET','/trials',teacher,200)).trials)).toEqual([x.id]);await deny(api,'GET','/trials/'+y.id,teacher,404);
    expect((await ok<{trials:Row[]}>(api,'GET','/trials?teacher_id='+t(1),teacher,200)).trials).toEqual([]);
    // Current owner-approved pilot sales trial scope is all, not own.
    expect(ids((await ok<{trials:Row[]}>(api,'GET','/trials?teacher_id='+t(1),a.salesId,200)).trials)).toEqual([y.id]);
    expect(ids((await ok<{subscriptions:Row[]}>(api,'GET','/subscriptions',teacher,200)).subscriptions)).toEqual([sa.id]);await deny(api,'GET','/subscriptions/'+sb.id,teacher,404);
    const own=await lessonList(api,sa.id,teacher),foreign=await lessonList(api,sb.id,other);expect(own).toHaveLength(4);expect(foreign).toHaveLength(4);expect(await lessonList(api,sb.id,teacher)).toEqual([]);
    at(clock,'2026-01-19T14:01:00.000Z');
    const snap=await snapshot(['lessons','subscriptions','trials','events','audit_log']);
    await deny(api,'POST','/lessons/'+foreign[0]!.id+'/attendance',teacher,404,{status:'held',expected_updated_at:foreign[0]!.updated_at});
    await deny(api,'POST','/trials/'+y.id+'/report',teacher,404,{level_key:'beginner',plan:'SIM scope denied',lessons_per_week:2,expected_updated_at:y.updated_at});
    await deny(api,'POST','/subscriptions',a.salesId,403,subBody(a,t(0),packageId,'18:00'));
    expect(await snapshot(['lessons','subscriptions','trials','events','audit_log'])).toEqual(snap);
    const held=await ok<{lesson:Row}>(api,'POST','/lessons/'+own[0]!.id+'/attendance',teacher,200,{status:'held',expected_updated_at:own[0]!.updated_at});
    expect(held.lesson).toMatchObject({id:own[0]!.id,status:'held',teacher_id:t(0)});
  });
  scenario('SIM-F-053','subscription notes and prices omitted in raw HTTP for unauthorized readers',async(api,clock)=>{
    const a=f(4),s=await enroll(api,a,t(2)),pause='SIM-F5-private-pause-053',stop='SIM-F5-private-stop-053';
    clock.advance(MIN);const p=await ok<{subscription:Row}>(api,'POST','/subscriptions/'+s.id+'/pause',academy.admin,200,{expected_updated_at:s.updated_at,return_date:'2026-01-25',note:pause});
    clock.advance(MIN);await ok(api,'POST','/subscriptions/'+s.id+'/stop',academy.admin,200,{expected_updated_at:p.subscription.updated_at,stop_reason_key:'other',note:stop});
    for(const actor of [staff('owner'),academy.admin]){
      const got=await getSub(api,s.id,actor);expect(got).toMatchObject({status:'stopped',agreed_amount:4000,currency:'USD',price_list_id:expect.any(String),pause_note:pause,stop_note:stop});
      const pkg=(await ok<{packages:Row[]}>(api,'GET','/subscriptions/packages',actor,200)).packages.find(x=>x.id===packageId);expect(pkg).toMatchObject({prices:[expect.objectContaining({currency:'USD',amount:4000})]});
    }
    const coordinator=await getSub(api,s.id,staff('coordinator'));expect(coordinator).toMatchObject({pause_note:pause,stop_note:stop});noKeys(coordinator,['agreed_amount','currency','price_list_id']);
    const coordPackages=(await ok<{packages:Row[]}>(api,'GET','/subscriptions/packages',staff('coordinator'),200)).packages;expect(coordPackages.some(x=>x.id===packageId)).toBe(true);for(const pkg of coordPackages)noKeys(pkg,['prices']);
    for(const actor of [a.salesId,staff('teacher',2)]){
      const got=await getSub(api,s.id,actor);noKeys(got,['agreed_amount','currency','price_list_id','pause_note','stop_note']);expect(JSON.stringify(got)).not.toContain(pause);expect(JSON.stringify(got)).not.toContain(stop);
      const list=await ok<{subscriptions:Row[]}>(api,'GET','/subscriptions?family_id='+a.id,actor,200);expect(list.subscriptions).toHaveLength(1);noKeys(list.subscriptions[0]!,['agreed_amount','currency','price_list_id','pause_note','stop_note']);
      const packages=(await ok<{packages:Row[]}>(api,'GET','/subscriptions/packages',actor,200)).packages;expect(packages.some(x=>x.id===packageId)).toBe(true);for(const pkg of packages)noKeys(pkg,['prices']);
    }
    await deny(api,'GET','/subscriptions/'+s.id,staff('marketing'),403);await deny(api,'GET','/subscriptions/packages',staff('marketing'),403);
    const report=await ok<object>(api,'GET','/reports/hours?month=2026-01',staff('marketing'),200);for(const secret of [a.id,pause,stop,s.id])expect(JSON.stringify(report)).not.toContain(secret);
    await deny(api,'GET','/reports/hours?month=2026-01',a.salesId,403);
  });
  scenario('SIM-F-054','personal lesson note must not leak to sales raw HTTP (reviewer reproduced gap)',async(api,clock)=>{
    const a=f(5),s=await enroll(api,a,t(3)),lesson=(await lessonList(api,s.id))[0]!,secret='SIM-F5-private-lesson-054';
    clock.advance(MIN);await ok(api,'POST','/lessons/'+lesson.id+'/cancel',academy.admin,200,{expected_updated_at:lesson.updated_at,changed_by_party:'academy',note:secret});
    expect((await lessonList(api,s.id)).find(x=>x.id===lesson.id)).toMatchObject({note:secret,status:'cancelled'});
    const sales=await lessonList(api,s.id,a.salesId),row=sales.find(x=>x.id===lesson.id);expect(row).toBeDefined();expect(row?.status).toBe('cancelled');
    expect(JSON.stringify(sales),'raw lesson list exposed a personal note to sales').not.toContain(secret);noKeys(row!,['note']);
  });
  scenario('SIM-F-055','personal conflict resolution note must not leak to sales raw HTTP (reviewer reproduced gap)',async(api,clock)=>{
    const a=f(6),s=await enroll(api,a,t(4)),sc=await one<{id:string}>('SELECT id FROM schedules WHERE subscription_id=? AND weekday=1',s.id),id=ulid(),stamp=clock.now().toISOString(),secret='SIM-F5-private-conflict-055';
    // Isolated synthetic open conflict outside initial horizon; only resolution and disclosure are tested, not conflict generation.
    await db().prepare("INSERT INTO lesson_conflicts(id,subscription_id,family_id,schedule_id,local_date,teacher_id,starts_at,duration_min,reason_key,status,opened_at,created_at,updated_at) VALUES(?,?,?,?,'2026-02-02',?,'2026-02-02T14:00:00.000Z',30,'teacher_busy','open',?,?,?)").bind(id,s.id,a.id,sc.id,t(4),stamp,stamp,stamp).run();
    clock.advance(MIN);const resolved=await ok<{conflict:Row}>(api,'POST','/lesson-conflicts/'+id+'/resolve',staff('coordinator'),200,{expected_updated_at:stamp,action:'dismiss',note:secret});expect(resolved.conflict).toMatchObject({id,status:'resolved',note:secret});
    const read=async(actor:string)=>(await ok<{conflicts:Row[]}>(api,'GET','/lesson-conflicts?status=resolved&subscription_id='+s.id,actor,200)).conflicts;
    expect(await read(academy.admin)).toMatchObject([{id,note:secret}]);const sales=await read(a.salesId);expect(sales).toMatchObject([{id,status:'resolved'}]);
    expect(JSON.stringify(sales),'raw conflict list exposed a personal note to sales').not.toContain(secret);noKeys(sales[0]!,['note']);
  });
  scenario('SIM-F-056','opt-out cancels existing contact tasks and suppresses new trial reminders',async(api,clock)=>{
    const a=f(7),trial=await book(api,a,t(5)),keys=await rows<{id:string;dedupe_key:string;status:string}>("SELECT id,dedupe_key,status FROM tasks WHERE family_id=? AND status='open' ORDER BY id",a.id);expect(keys.filter(k=>k.dedupe_key==='trial_reminder_24h:'+trial.id||k.dedupe_key==='trial_reminder_1h:'+trial.id).map(k=>k.dedupe_key).sort()).toEqual(['trial_reminder_1h:'+trial.id,'trial_reminder_24h:'+trial.id]);
    clock.advance(MIN);await ok(api,'POST','/families/'+a.id+'/opt-out',a.salesId,200,{expected_updated_at:await version(a.id),opt_out:true});
    expect(await one('SELECT contact_opt_out FROM families WHERE id=?',a.id)).toEqual({contact_opt_out:1});
    for(const k of keys)expect(await one('SELECT status FROM tasks WHERE id=?',k.id)).toEqual({status:'cancelled'});
    clock.advance(MIN);const later=await book(api,a,t(5),'2026-01-19T14:00:00.000Z');expect(later.status).toBe('booked');expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE family_id=? AND status='open'",a.id)).toBe(0);expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key LIKE ?",'%'+later.id+'%')).toBe(0);
  });
  scenario('SIM-F-057','two-hop merge and erasure preserve history but remove personal data',async(api,clock)=>{
    const a=f(8),b=f(9),c=f(10),marker='SIM-F5-erasure-marker-057',email='sim-erasure-057@example.test';
    await ok(api,'PATCH','/families/'+a.id,a.salesId,200,{expected_updated_at:await version(a.id),parent_name:marker,notes:marker,email});
    const phone=(await one<{phone_e164:string}>('SELECT phone_e164 FROM family_contacts WHERE family_id=? AND is_primary=1',a.id)).phone_e164;
    const s=await enroll(api,a,t(6)),trial=await book(api,a,t(6));
    at(clock,'2026-01-18T14:01:00.000Z');const attended=await ok<{trial:Row}>(api,'POST','/trials/'+trial.id+'/attendance',a.salesId,200,{expected_updated_at:trial.updated_at,status:'attended'});
    clock.advance(MIN);await ok(api,'POST','/trials/'+trial.id+'/report',staff('teacher',6),200,{expected_updated_at:attended.trial.updated_at,level_key:'beginner',plan:marker,lessons_per_week:2});
    const merge=async(source:Family,target:Family)=>{clock.advance(MIN);await ok(api,'POST','/families/'+target.id+'/merge',academy.admin,200,{source_family_id:source.id,expected_updated_at:await version(target.id),source_expected_updated_at:await version(source.id)});};
    await merge(a,b);await merge(b,c);
    const children=[...a.children,...b.children,...c.children].map(x=>x.id).sort(),merged=await ok<{children:Row[];contacts:Row[]}>(api,'GET','/families/'+c.id,academy.admin,200);expect(ids(merged.children)).toEqual(children);expect(merged.contacts).toHaveLength(3);
    expect(await one('SELECT family_id FROM trials WHERE id=?',trial.id)).toEqual({family_id:c.id});expect(await one('SELECT family_id FROM subscriptions WHERE id=?',s.id)).toEqual({family_id:c.id});
    const contacts=await rows<{id:string}>('SELECT id FROM family_contacts WHERE family_id=?',c.id);expect(contacts).toHaveLength(3);
    const history=await rows<{id:string}>('SELECT id FROM audit_log WHERE entity_id IN (SELECT value FROM json_each(?)) ORDER BY id',JSON.stringify([a.id,b.id,c.id,trial.id,s.id,...children,...contacts.map(x=>x.id)]));
    expect(history.length).toBeGreaterThan(0);expect(JSON.stringify(await rows('SELECT before_json,after_json FROM audit_log WHERE entity_id=?',a.id))).toContain(marker);
    expect(JSON.stringify(await rows('SELECT before_json,after_json FROM audit_log WHERE entity_id IN (SELECT value FROM json_each(?))',JSON.stringify(contacts.map(x=>x.id))))).toContain(phone);
    clock.advance(MIN);await ok(api,'POST','/families/'+c.id+'/anonymize',academy.admin,200,{reason:'erasure_request',expected_updated_at:await version(c.id)});
    const view=await ok<{family:Row;children:Row[];contacts:Row[]}>(api,'GET','/families/'+c.id,academy.admin,200);expect(view.family).toMatchObject({parent_name:null,email:null,notes:null,next_step:'[REDACTED]',contact_opt_out:true,anonymized_at:expect.any(String)});expect(view.contacts).toEqual([]);expect(ids(view.children)).toEqual(children);expect(view.children.every(x=>x.name==='[REDACTED]'&&x.notes===null)).toBe(true);
    for(const id of [a.id,b.id,c.id])expect(await one('SELECT parent_name,email,notes,contact_opt_out FROM families WHERE id=?',id)).toEqual({parent_name:null,email:null,notes:null,contact_opt_out:1});
    expect(await count('SELECT COUNT(*) AS n FROM family_contacts WHERE family_id=? AND phone_e164 IS NOT NULL',c.id)).toBe(0);
    expect(await one('SELECT family_id,status,report_plan FROM trials WHERE id=?',trial.id)).toEqual({family_id:c.id,status:'attended',report_plan:'[REDACTED]'});
    expect(await one('SELECT family_id,status,stop_reason_key,agreed_amount,currency FROM subscriptions WHERE id=?',s.id)).toEqual({family_id:c.id,status:'stopped',stop_reason_key:'erased',agreed_amount:4000,currency:'USD'});
    const after=await rows('SELECT id,before_json,after_json FROM audit_log WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id',JSON.stringify(history.map(x=>x.id)));expect(ids(after)).toEqual(ids(history));for(const secret of [marker,email,phone]){expect(JSON.stringify(after)).not.toContain(secret);expect(JSON.stringify(view)).not.toContain(secret);}
    const snap=await snapshot(['families','children','family_contacts','events','audit_log']);await deny(api,'PATCH','/families/'+c.id,academy.admin,409,{expected_updated_at:await version(c.id),notes:marker});expect(await snapshot(['families','children','family_contacts','events','audit_log'])).toEqual(snap);
  });
  async function setMax(api:SimulationApi,clock:Clock,teacher:string,max:number){const profile=await ok<{teacher:Row}>(api,'GET','/teachers/'+teacher,academy.admin,200);clock.advance(MIN);await ok(api,'PATCH','/teachers/'+teacher,academy.admin,200,{expected_updated_at:profile.teacher.updated_at,max_weekly_minutes:max});}
  const capacity=(api:SimulationApi,teacher:string)=>ok<{used_minutes:number;max_minutes:number;percent:number;near_limit:boolean;at_limit:boolean}>(api,'GET','/subscriptions/capacity?teacher_id='+teacher,academy.admin,200);
  scenario('SIM-F-058','90 percent warning once and over-limit override requires administration and audit reason',async(api,clock)=>{
    const teacher=t(7),coordinator=staff('coordinator');await setMax(api,clock,teacher,200);
    for(let i=0;i<3;i++){clock.advance(MIN);await enroll(api,f(11+i),teacher,['16:00','16:30','17:00'][i]!,coordinator);expect(await capacity(api,teacher)).toMatchObject({used_minutes:(i+1)*60,max_minutes:200,near_limit:i===2,at_limit:false});}
    const warnings=()=>count("SELECT COUNT(*) AS n FROM tasks WHERE teacher_id=? AND type_key='teacher_near_capacity' AND status='open'",teacher);
    expect(await warnings()).toBe(1);expect(await count("SELECT COUNT(*) AS n FROM events WHERE name='teacher.nearCapacity' AND json_extract(payload_json,'$.teacherId')=? AND status='done'",teacher)).toBe(1);
    const body=subBody(f(14),teacher,packageId,'17:30'),tables=['subscriptions','schedules','lessons','events','tasks','audit_log'],before=await snapshot(tables);
    await deny(api,'POST','/subscriptions',coordinator,409,{...body,capacity_override_reason_key:'temporary_coverage'});await deny(api,'POST','/subscriptions',academy.admin,409,body);expect(await snapshot(tables)).toEqual(before);
    clock.advance(MIN);const approved=await ok<{subscription:Row}>(api,'POST','/subscriptions',academy.admin,201,{...body,capacity_override_reason_key:'temporary_coverage'});
    expect(await capacity(api,teacher)).toMatchObject({used_minutes:240,max_minutes:200,near_limit:true,at_limit:true});expect(await warnings()).toBe(1);expect(await count("SELECT COUNT(*) AS n FROM events WHERE name='teacher.nearCapacity' AND json_extract(payload_json,'$.teacherId')=?",teacher)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='subscriptions' AND entity_id=? AND action='create' AND json_extract(after_json,'$.capacity_override_reason_key')='temporary_coverage'",approved.subscription.id)).toBe(1);
  });
  scenario('SIM-F-059','exact 100 percent requires recorded administration override (reviewer reproduced gap)',async(api,clock)=>{
    const teacher=t(8),coordinator=staff('coordinator');await setMax(api,clock,teacher,120);clock.advance(MIN);await enroll(api,f(15),teacher,'16:00',coordinator);
    expect(await capacity(api,teacher)).toMatchObject({used_minutes:60,max_minutes:120,near_limit:false,at_limit:false});
    const body=subBody(f(16),teacher,packageId,'16:30'),tables=['subscriptions','schedules','lessons','tasks','events','audit_log'],before=await snapshot(tables);
    const attempt=await api('POST','/subscriptions',coordinator,body);
    if(attempt.status!==409)console.log(JSON.stringify({phase:'F5',finding:'capacity boundary',status:attempt.status,capacity:await capacity(api,teacher),rows:await rows('SELECT id,status,teacher_id FROM subscriptions WHERE child_id=?',f(16).children[0]!.id)}));
    expect(attempt.status,'TASKS task 7: reaching 100% must block coordinator booking; actual='+JSON.stringify(attempt.body)).toBe(409);expect(attempt.body).toMatchObject({error:{code:'conflict'}});expect(await snapshot(tables)).toEqual(before);
    await deny(api,'POST','/subscriptions',academy.admin,409,body);expect(await snapshot(tables)).toEqual(before);
    clock.advance(MIN);const approved=await ok<{subscription:Row}>(api,'POST','/subscriptions',academy.admin,201,{...body,capacity_override_reason_key:'temporary_coverage'});
    expect(await capacity(api,teacher)).toMatchObject({used_minutes:120,max_minutes:120,at_limit:true});expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='subscriptions' AND entity_id=? AND json_extract(after_json,'$.capacity_override_reason_key')='temporary_coverage'",approved.subscription.id)).toBe(1);
  });
});
