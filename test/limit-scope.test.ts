import { env,createExecutionContext,waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { createApp } from '../src/worker/app';
import { addDays,CAIRO_TZ,localDate,weekdayOf,zonedToUtc } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { createCard,frt,req,resetFamilies } from './support/families-harness';
import { ORIGIN } from './support/harness';
import { PW,resetAuth,seedUser,send } from './support/auth-harness';

// Same authenticated second-salesperson pattern as billing-requests-mine.test.ts.
async function sales2(path:string,body:unknown){
  const app=createApp(frt,{resolvePrincipal:async()=>({kind:'user',userId:'u_sales2',role:'sales'})}),ctx=createExecutionContext();
  const res=await app.fetch(new Request(ORIGIN+'/api'+path,{method:'POST',headers:{'content-type':'application/json',origin:ORIGIN},body:JSON.stringify(body)}),env,ctx);
  await waitOnExecutionContext(ctx);
  return {status:res.status,json:await res.json()};
}
describe('strict limits and assigned-family writes',()=>{
  beforeEach(resetFamilies);
  it('accepts plain integer limits and rejects noncanonical input',async()=>{
    for(const value of ['5.9','0x10','1e2','+5','abc','0','-1','Infinity','101',' 5','05']){
      const r=await req('GET','/families?limit='+encodeURIComponent(value),'admin');
      expect(r.status).toBe(400);expect(r.json.error.code).toBe('validation');
    }
    for(const query of ['?limit=25','?limit=100','?limit=',''])expect((await req('GET','/families'+query,'admin')).status).toBe(200);
  });
  it('only the assigned salesperson can book, cancel or raise a payment request',async()=>{
    const f=(await createCard('+12025550165',{assignee_id:'u_sales'})).family.id;
    const child=await req('POST','/families/'+f+'/children','admin',{name:'Fake Child'});expect(child.status).toBe(201);
    const t=await req('POST','/teachers','admin',{name:'Fake Teacher',gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id:'u_teacher'});expect(t.status).toBe(201);
    const day=addDays(localDate(new Date()),14),teacher=t.json.teacher.id;
    expect((await req('POST','/teachers/'+teacher+'/availability','admin',{weekday:weekdayOf(day),start_local:'18:00',end_local:'22:00'})).status).toBe(201);
    const booking={child_id:child.json.children[0].id,teacher_id:teacher,starts_at:zonedToUtc(day,'19:00',CAIRO_TZ).toISOString(),duration_min:30};
    expect(await sales2('/trials',booking)).toMatchObject({status:404,json:{error:{code:'not_found'}}});
    const booked=await req('POST','/trials','sales',booking);expect(booked.status).toBe(201);
    const cancel='/trials/'+booked.json.trial.id+'/cancel',stamp={expected_updated_at:booked.json.trial.updated_at};
    expect(await sales2(cancel,stamp)).toMatchObject({status:404,json:{error:{code:'not_found'}}});
    expect((await req('POST',cancel,'sales',stamp)).status).toBe(200);
    const invoice=ulid(),at=new Date().toISOString();
    await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(invoice,f,at).run();
    const payment={family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:invoice,amount:100}]};
    expect(await sales2('/billing/payment-requests',payment)).toMatchObject({status:404,json:{error:{code:'not_found'}}});
    expect(await req('POST','/billing/payment-requests','sales',payment)).toMatchObject({status:200,json:{status:'pending'}});
  });
});
describe('login lock isolation',()=>{
  beforeEach(resetAuth);
  it('keeps same-IP lockout without locking the account at another IP',async()=>{
    const u=await seedUser('sales'),body={username:u.username,password:PW},x='192.0.2.20',y='192.0.2.21';
    for(let i=0;i<5;i++)expect((await send('POST','/auth/login',{body:{...body,password:'wrong-fake-password'},ip:x})).status).toBe(401);
    expect((await send('POST','/auth/login',{body,ip:x})).status).toBe(429);
    expect((await send('POST','/auth/login',{body,ip:y})).status).toBe(200);
    expect((await send('POST','/auth/login',{body,ip:x})).status).toBe(429);
  });
});
