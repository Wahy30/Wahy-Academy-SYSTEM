// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { EventName, EventPayloads } from '../src/contracts/events';
import { ulid } from '../src/shared/ulid';
import { auditStatement, TxImpl } from '../src/worker/tx';
import { runOutbox } from '../src/worker/outbox';
import { def } from '../src/modules/tasks/module';
import { createTask } from '../src/modules/tasks/service';
import { createCard, frt, req, resetFamilies } from './support/families-harness';

const D = 86_400_000, now = new Date('2030-02-01T12:00:00.000Z'), at = (days = 0) => new Date(now.getTime() + days * D).toISOString();
const db = env.DB;
const rows = async (family: string, type: string) => (await db.prepare('SELECT id,status,dedupe_key,assignee_id FROM tasks WHERE family_id=?1 AND type_key=?2 ORDER BY id').bind(family,type).all<{id:string;status:string;dedupe_key:string;assignee_id:string}>()).results;
const flush = () => runOutbox(env,frt,now);
async function emit<N extends EventName>(name:N,payload:EventPayloads[N],stamp=at()) {
  const id=ulid(); await db.prepare("INSERT INTO events(id,name,payload_json,emitted_by,at,status,attempts,updated_at) VALUES(?1,?2,?3,'user:u_admin',?4,'pending',0,?4)").bind(id,name,JSON.stringify(payload),stamp).run();
  await flush(); return id;
}
async function replay(id:string,handler:string) {
  await db.batch([db.prepare('DELETE FROM event_handlers_done WHERE event_id=?1 AND handler=?2').bind(id,handler),db.prepare("UPDATE events SET status='pending',attempts=0,locked_until=NULL,next_attempt_at=NULL WHERE id=?1").bind(id)]); await flush();
}
async function academic(phone='+12125550131') {
  const f=(await createCard(phone)).family.id;
  const c=await req('POST',`/families/${f}/children`,'admin',{name:'Fake Child'}); expect(c.status).toBe(201);
  const t=await req('POST','/teachers','admin',{name:'Fake Teacher',gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id:'u_teacher'}); expect(t.status).toBe(201);
  const s=ulid(),teacher=t.json.teacher.id as string;
  await db.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,source,status,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','import','active','2026-01-01','Africa/Cairo',?5,?5)").bind(s,c.json.children[0].id,f,teacher,at(-100)).run();
  return {f,s,teacher};
}
type Academic = Awaited<ReturnType<typeof academic>>;
async function lesson(a:Academic,status:string,stamp:string,party:string|null=null,to:string|null=null) {
  const id=ulid(); await db.prepare('INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,changed_by_party,rescheduled_to_id,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,?7,?8,?9,?9)').bind(id,a.s,a.f,a.teacher,stamp,status,party,to,at(-100)).run(); return id;
}
const absent=(a:Academic,id:string,party:'student'|'teacher'='student')=>emit('lesson.absent',{lessonId:id,subscriptionId:a.s,party});
async function change(a:Academic,party:'family'|'teacher'|'academy',day:number,kind:'cancelled'|'rescheduled'='cancelled') {
  const to=kind==='rescheduled'?await lesson(a,'scheduled',at(50+day)):null;
  const id=await lesson(a,kind,at(20+day),party,to), stamp=at(day);
  await auditStatement(db,{actor:'user:u_coordinator',userId:'u_coordinator',requestId:null,at:stamp,entity:'lessons',entityId:id,action:kind==='cancelled'?'cancel':'reschedule',after:{status:kind,changed_by_party:party}}).run();
  return kind==='cancelled'?emit('lesson.cancelled',{lessonId:id,subscriptionId:a.s,changedByParty:party},stamp):emit('lesson.rescheduled',{lessonId:id,subscriptionId:a.s,changedByParty:party,rescheduledToId:to!},stamp);
}
async function invoice(f:string,total=1000) {
  const id=ulid(); await db.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',?3,0,?3,'open',?4,?4)").bind(id,f,total,at(-100)).run(); return id;
}
const tx=()=>new TxImpl({db,module:def,actor:'handler:tasks.test',now:()=>new Date(),runtimeCommitOnly:true});
async function followup(f:string) {
  const r=await req('POST','/tasks','admin',{idempotency_key:crypto.randomUUID(),scope:'family',type_key:'followup',family_id:f,teacher_id:null,assignee_id:'u_sales',due_at:at(1)}); expect(r.status).toBe(201); return r.json.task_id as string;
}
beforeEach(async()=>{await db.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>db.prepare('DELETE FROM '+t)));await resetFamilies();});

describe('P1-T11-04 academic warnings',()=>{
  it('requires two consecutive student absences; teacher absence breaks the streak; retries and a third absence do not duplicate it',async()=>{
    const a=await academic(); await absent(a,await lesson(a,'student_absent',at(-9))); expect(await rows(a.f,'early_warning_absence')).toHaveLength(0);
    await absent(a,await lesson(a,'teacher_absent',at(-8)),'teacher'); await absent(a,await lesson(a,'student_absent',at(-7))); expect(await rows(a.f,'early_warning_absence')).toHaveLength(0);
    const e=await absent(a,await lesson(a,'student_absent',at(-6))); expect(await rows(a.f,'early_warning_absence')).toHaveLength(1);
    await replay(e,'tasks.onLessonAbsent'); await absent(a,await lesson(a,'student_absent',at(-5))); expect(await rows(a.f,'early_warning_absence')).toHaveLength(1);
    await lesson(a,'held',at(-4)); await absent(a,await lesson(a,'student_absent',at(-3))); await absent(a,await lesson(a,'student_absent',at(-2))); expect(await rows(a.f,'early_warning_absence')).toHaveLength(2);
  });
  it('counts only family actions within 30 days, including reschedule, and does not count merge/updated_at or replay',async()=>{
    const a=await academic(); await change(a,'family',-31); await change(a,'teacher',-10); await change(a,'academy',-9);
    await change(a,'family',-8); await change(a,'family',-7,'rescheduled'); expect(await rows(a.f,'early_warning_reschedules')).toHaveLength(0);
    await db.prepare('UPDATE lessons SET updated_at=?1 WHERE family_id=?2').bind(at(),a.f).run();
    const e=await change(a,'family',-6); expect(await rows(a.f,'early_warning_reschedules')).toHaveLength(1);
    await replay(e,'tasks.onLessonScheduleChanged'); await change(a,'family',-5); expect(await rows(a.f,'early_warning_reschedules')).toHaveLength(1);
    // العتبة «٣ أو أكتر» مش «٣ بالظبط»: تغيير خامس وسادس على نفس الأسرة = لسه إنذار واحد مفتوح، مش صفر ولا اتنين.
    await change(a,'family',-4.5); await change(a,'family',-4.2); expect(await rows(a.f,'early_warning_reschedules')).toHaveLength(1);
    await db.prepare("UPDATE tasks SET status='done' WHERE family_id=?1 AND type_key='early_warning_reschedules'").bind(a.f).run();
    await change(a,'family',-4); const warnings=await rows(a.f,'early_warning_reschedules'); expect(warnings).toHaveLength(2); expect(new Set(warnings.map((w:{dedupe_key:string})=>w.dedupe_key)).size).toBe(2);
  });
});

describe('P1-T11-06 opt-out and payment tasks',()=>{
  it('uses existing opt-out endpoint, retains internal warnings, and cannot create a contact task even if contact flag is omitted',async()=>{
    const a=await academic(); await followup(a.f); await absent(a,await lesson(a,'student_absent',at(-2))); await absent(a,await lesson(a,'student_absent',at(-1)));
    const card=await req('GET',`/families/${a.f}`,'admin'); expect((await req('POST',`/families/${a.f}/opt-out`,'admin',{opt_out:true,expected_updated_at:card.json.family.updated_at})).status).toBe(200);
    await flush(); expect((await rows(a.f,'followup')).map(t=>t.status)).toEqual(['cancelled']); expect((await rows(a.f,'early_warning_absence')).map(t=>t.status)).toEqual(['open']);
    const t=tx(); expect(await createTask(db,t,{scope:'family',familyId:a.f,typeKey:'followup',dueAt:at(),assigneeId:'u_sales',dedupeKey:'fake-optout'},now)).toBe(false); await t.commitByRuntime();
    expect(await rows(a.f,'followup')).toHaveLength(1);
  });
  it('a confirmed payment cancels preexisting followups; partial payment does not close an overdue warning; full settlement does',async()=>{
    const f=(await createCard('+12125550132')).family.id, i=await invoice(f), other=(await createCard('+12125550133')).family.id;
    await followup(f); await followup(other);
    const e=await emit('invoice.overdue',{invoiceId:i,familyId:f}); await replay(e,'tasks.onInvoiceOverdue');
    expect(await rows(f,'early_warning_overdue')).toMatchObject([{status:'open',assignee_id:'role:admin'}]);
    const pay=async(amount:number)=>{const r=await req('POST','/billing/payments','admin',{family_id:f,amount,currency:'USD',paid_at:'2026-01-15T12:00:00.000Z',idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount}]});expect(r.status).toBe(200);await flush();};
    await pay(400); expect((await rows(f,'followup')).map(t=>t.status)).toEqual(['cancelled']); expect((await rows(other,'followup')).map(t=>t.status)).toEqual(['open']); expect((await rows(f,'early_warning_overdue'))[0]?.status).toBe('open');
    await pay(600); expect((await rows(f,'early_warning_overdue'))[0]?.status).toBe('done'); await replay(e,'tasks.onInvoiceOverdue'); expect(await rows(f,'early_warning_overdue')).toHaveLength(1);
  });
  it('a settled invoice cannot create a warning on a delayed event',async()=>{
    const f=(await createCard('+12125550134')).family.id,i=await invoice(f);
    expect((await req('POST','/billing/payments','admin',{family_id:f,amount:1000,currency:'USD',paid_at:'2026-01-15T12:00:00.000Z',idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount:1000}]})).status).toBe(200);
    await emit('invoice.overdue',{invoiceId:i,familyId:f}); expect(await rows(f,'early_warning_overdue')).toHaveLength(0);
  });
  it('the existing DB scope checks apply to generated tasks too',async()=>{
    const t=tx(); expect(await createTask(db,t,{scope:'system',typeKey:'next_step',dueAt:at(),assigneeId:'u_admin',dedupeKey:'fake-system'},now)).toBe(true); await t.commitByRuntime();
    expect(await db.prepare("SELECT family_id,scope FROM tasks WHERE dedupe_key='fake-system'").first()).toMatchObject({family_id:null,scope:'system'});
    const bad=tx(); await createTask(db,bad,{scope:'family',typeKey:'next_step',dueAt:at(),assigneeId:'u_admin',dedupeKey:'fake-no-family'},now); await expect(bad.commitByRuntime()).rejects.toThrow();
    expect(await db.prepare("SELECT id FROM tasks WHERE dedupe_key='fake-no-family'").first()).toBeNull();
  });
});
