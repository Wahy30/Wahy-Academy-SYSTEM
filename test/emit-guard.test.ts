// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { TxImpl, TxError } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
import { count } from './support/harness';

const makeTx=()=>new TxImpl({db:env.DB,module:{name:'emit_guard_test',tables:[],emits:['family.created','family.updated','trial.booked','subscription.paused','payment.recorded','teacher.suspended']},actor:'cron:test'});

it('rejects obvious personal/free-text strings in otherwise permitted event values without logging the values or staging events',async()=>{
  const tx=makeTx(),before=await count('SELECT COUNT(*) AS n FROM events');
  const bad=['Fake Parent','fake.parent@example.test','+12125550123','12125550123','212-555-0123','اسم تجريبي','fake\ntext','fake\u0000text','fake\u200btext'];
  for(const value of bad){
    expect(()=>tx.emit('family.created',{familyId:value})).toThrow(TxError);
    expect(()=>tx.emit('family.updated',{familyId:'f1',fields:[value]})).toThrow(/^event payload contains an unsafe string value$/);
  }
  expect(()=>tx.emit('family.updated',{familyId:'f1',fields:['children'],extra:{items:[{ref:'Fake Parent'}]}} as any)).toThrow(/unsafe string value/);
  expect(()=>tx.emit('family.updated',{familyId:'f1',fields:['children'],extra:{phone:'+12125550123'}} as any)).toThrow(/personal field/);
  expect(tx.pending).toBe(0);expect(tx.auditCount).toBe(0);
  expect(await tx.commit()).toEqual({eventIds:[]});
  expect(await count('SELECT COUNT(*) AS n FROM events')).toBe(before);
});

it('preserves existing event IDs, field keys, dates, nullable values and numeric facts exactly',async()=>{
  const tx=makeTx(),familyId=ulid(),trialId=ulid(),teacherId=ulid(),subscriptionId=ulid(),startsAt='2030-01-02T12:00:00.000Z';
  const events=[
    [tx.emit('family.created',{familyId}),{familyId}],
    [tx.emit('family.updated',{familyId:'f1',fields:['parent_name','contact_opt_out']}),{familyId:'f1',fields:['parent_name','contact_opt_out']}],
    [tx.emit('trial.booked',{trialId,familyId,teacherId,childId:'child_1',startsAt}),{trialId,familyId,teacherId,childId:'child_1',startsAt}],
    [tx.emit('subscription.paused',{subscriptionId,familyId,returnDate:'2030-01-02'}),{subscriptionId,familyId,returnDate:'2030-01-02'}],
    [tx.emit('subscription.paused',{subscriptionId,familyId,returnDate:null}),{subscriptionId,familyId,returnDate:null}],
    [tx.emit('teacher.suspended',{teacherId,userId:null,reasonKey:'left_without_notice',suspendedAt:startsAt}),{teacherId,userId:null,reasonKey:'left_without_notice',suspendedAt:startsAt}],
    [tx.emit('payment.recorded',{paymentId:'pay_1',familyId,amountMinor:123456789,currency:'USD'}),{paymentId:'pay_1',familyId,amountMinor:123456789,currency:'USD'}],
  ] as const;
  expect((await tx.commit()).eventIds).toEqual(events.map(([id])=>id));
  for(const [id,payload] of events){
    const row=await env.DB.prepare('SELECT payload_json FROM events WHERE id=?1').bind(id).first<{payload_json:string}>();
    expect(JSON.parse(row!.payload_json)).toEqual(payload);
  }
});
