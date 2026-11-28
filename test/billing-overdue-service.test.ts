// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Money logic reviewed by ChatGPT and Gemini only, not an independent human review.
import { beforeAll,beforeEach,it } from 'vitest';
import type { Currency } from '../src/contracts/types';
import { emitOverdueInvoices } from '../src/modules/billing/overdue-service';
import { record } from '../src/modules/billing/service';
import { invoiceRows } from '../src/modules/billing/queries';
import { dispatchEvent } from '../src/worker/outbox';
import { env,expect,ulid,resetFamilies,admin,ctx,run,stmt,rows,receipt,competingBatch } from './support/accounting-review-2';
import { createCard,frt } from './support/families-harness';

const mine=new Set<string>();
const created='2026-01-01T12:00:00.000Z';
async function seedInvoice(f:string,currency:Currency,due:string,status='open'){
  const id=ulid();
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01',?3,?4,1000,0,1000,?5,?6,?6)",id,f,due,currency,status,created);
  mine.add(id);return id;
}
const scan=(now:Date,currency:Currency)=>emitOverdueInvoices(ctx(admin,env.DB,now),currency);
const events=async()=>(await stmt("SELECT id,payload_json,status FROM events WHERE name='invoice.overdue' ORDER BY id").all<{id:string;payload_json:string;status:string}>()).results.filter(e=>mine.has(JSON.parse(e.payload_json).invoiceId));
const unchanged=()=>Promise.all(['invoices','invoice_lines','payments','payment_allocations','journal_entries','journal_lines'].map(rows));
beforeAll(resetFamilies,120000);
// Earlier cases leave invoices behind (accounting rows are append-only); hide them so each case sees only its own.
beforeEach(async()=>{mine.clear();await setGrace(0);await run("UPDATE invoices SET deleted_at='2026-01-01T00:00:00.000Z' WHERE deleted_at IS NULL");});
const GRACE='finance.overdue_grace_days';
// B04 decided by delegation (revocable): grace comes from the setting. null = no row, so the registry default (7) applies.
async function setGrace(v:number|null){
  await run('DELETE FROM settings WHERE key=?1',GRACE);
  if(v!==null)await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),GRACE,JSON.stringify(v),created);
}
let phone=190;const phoneNext=()=>'+1202555'+String(++phone).padStart(4,'0');

it.each([
  ['2026-01-31','2026-02-01','2026-01-31T22:00:00.000Z'],
  ['2026-07-31','2026-08-01','2026-07-31T21:00:00.000Z']
])('P1-T09-09: Cairo due date %s, exact midnight, currency isolation and durable replay',async(due,next,boundary)=>{
  const now=new Date(boundary),before=new Date(now.getTime()-1),f=(await createCard(phoneNext())).family.id;
  const open=await seedInvoice(f,'USD',due),partial=await seedInvoice(f,'USD',due),paid=await seedInvoice(f,'USD',due);
  const egp=await seedInvoice(f,'EGP',due);
  await seedInvoice(f,'USD',due,'void');await seedInvoice(f,'USD',next);
  await record(ctx(admin,env.DB,before),{...receipt(f,partial,400,'USD'),paid_at:before.toISOString()});
  await record(ctx(admin,env.DB,before),{...receipt(f,paid,1000,'USD'),paid_at:before.toISOString()});
  expect(await invoiceRows(env.DB,[partial])).toMatchObject([{id:partial,status:'partial',total:1000,allocated:400,currency:'USD'}]);
  expect(await invoiceRows(env.DB,[paid])).toMatchObject([{id:paid,status:'paid',total:1000,allocated:1000,currency:'USD'}]);
  const stable=await unchanged();
  expect(await scan(before,'USD')).toEqual({currency:'USD',event_ids:[]});
  expect(await scan(before,'EGP')).toEqual({currency:'EGP',event_ids:[]});
  expect(await events()).toEqual([]);
  expect((await scan(now,'USD')).event_ids).toHaveLength(2);
  expect((await events()).map(e=>JSON.parse(e.payload_json).invoiceId).sort()).toEqual([open,partial].sort());
  expect(await scan(now,'USD')).toEqual({currency:'USD',event_ids:[]});
  expect((await scan(now,'EGP')).event_ids).toHaveLength(1);
  const all=await events();
  expect(all.map(e=>JSON.parse(e.payload_json))).toEqual(expect.arrayContaining([open,partial,egp].map(invoiceId=>({invoiceId,familyId:f}))));
  expect(all).toHaveLength(3);
  for(const e of all)expect(await dispatchEvent(env,frt,e.id,now)).toBe('done');
  for(const currency of ['USD','EGP'] as const)expect(await scan(now,currency)).toEqual({currency,event_ids:[]});
  expect((await events()).map(e=>e.status)).toEqual(['done','done','done']);
  // T11-04: dispatching the event creates exactly one admin early-warning task per overdue invoice, and nothing financial.
  const keys=(await stmt("SELECT dedupe_key FROM tasks WHERE type_key='early_warning_overdue' ORDER BY dedupe_key").all<{dedupe_key:string}>()).results.map(r=>r.dedupe_key).filter(k=>[open,partial,egp].some(i=>k.endsWith(i)));
  expect(keys).toEqual([open,partial,egp].map(i=>'early_warning_overdue:'+i).sort());
  expect(await unchanged()).toEqual(stable);
});

it('P1-T09-09: concurrent emitters cannot create duplicate overdue events',async()=>{
  const now=new Date('2026-02-01T00:00:00.000Z'),f=(await createCard(phoneNext())).family.id,id=await seedInvoice(f,'USD','2026-01-31');
  const stable=await unchanged();
  const db=competingBatch(async()=>{expect((await scan(now,'USD')).event_ids).toHaveLength(1);});
  await expect(emitOverdueInvoices(ctx(admin,db,now),'USD')).rejects.toMatchObject({code:'conflict'});
  expect((await events()).map(e=>JSON.parse(e.payload_json))).toEqual([{invoiceId:id,familyId:f}]);
  expect(await scan(now,'USD')).toEqual({currency:'USD',event_ids:[]});
  expect(await unchanged()).toEqual(stable);
});

it('P1-T09-09 B04: grace comes from finance.overdue_grace_days, registry default 7, never a hardcoded 0',async()=>{
  const f=(await createCard(phoneNext())).family.id,id=await seedInvoice(f,'USD','2026-01-10');
  const stable=await unchanged();
  await setGrace(null);
  // default 7: due 01-10 is overdue from local 00:00 on 01-18 (+02:00 => 01-17T22:00Z)
  expect(await scan(new Date('2026-01-17T21:59:59.999Z'),'USD')).toEqual({currency:'USD',event_ids:[]});
  expect(await events()).toEqual([]);
  await setGrace(2);
  expect(await scan(new Date('2026-01-12T21:59:59.999Z'),'USD')).toEqual({currency:'USD',event_ids:[]});
  expect((await scan(new Date('2026-01-12T22:00:00.000Z'),'USD')).event_ids).toHaveLength(1);
  expect((await events()).map(e=>JSON.parse(e.payload_json))).toEqual([{invoiceId:id,familyId:f}]);
  expect(await unchanged()).toEqual(stable);
  await setGrace(null);
  const g=(await createCard(phoneNext())).family.id,late=await seedInvoice(g,'USD','2026-01-10');
  expect((await scan(new Date('2026-01-17T22:00:00.000Z'),'USD')).event_ids).toHaveLength(1);
  expect((await events()).map(e=>JSON.parse(e.payload_json).invoiceId)).toContain(late);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// reviewed by ChatGPT and Gemini only, not an independent human review
it('B04-M01: default seven calendar days cross summer DST, overdue starts on day eight',async()=>{
  await setGrace(null);const f=(await createCard(phoneNext())).family.id,usd=await seedInvoice(f,'USD','2026-04-20'),egp=await seedInvoice(f,'EGP','2026-04-20');
  const stable=await unchanged(),before=new Date('2026-04-27T20:59:59.999Z'),boundary=new Date('2026-04-27T21:00:00.000Z');
  for(const currency of ['USD','EGP'] as const)expect(await scan(before,currency)).toEqual({currency,event_ids:[]});
  expect(await events()).toEqual([]);
  expect((await scan(boundary,'USD')).event_ids).toHaveLength(1);
  expect((await events()).map(e=>JSON.parse(e.payload_json))).toEqual([{invoiceId:usd,familyId:f}]);
  expect((await scan(boundary,'EGP')).event_ids).toHaveLength(1);
  expect((await events()).map(e=>JSON.parse(e.payload_json).invoiceId).sort()).toEqual([usd,egp].sort());
  for(const currency of ['USD','EGP'] as const)expect(await scan(boundary,currency)).toEqual({currency,event_ids:[]});
  expect(await unchanged()).toEqual(stable);
});
