// بند 2 من round62 (رِلي المنسق 4:47:39 م، تنفيذ معتمد 5:06:17 م): مفتاح اعتماد مرتجع حتمي من محتوى الطلب — نفس المفتاح بعد timeout بيرجع نفس approval_id، ومفتاح مختلف بنفس التغطية بيتمنع بحارس 0135. بيانات وهمية فقط.
import { env } from 'cloudflare:test';
import { beforeAll,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createRefundApproval,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { deriveRefundApprovalKey,type RefundApprovalKeyInput } from '../src/modules/billing/ui/refund-key';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'};
function ctx(p:Principal=owner):Ctx{
  return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};
}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
beforeAll(resetFamilies,120000);
async function setup(){
  for(const s of ['invoice','payment','payment_reversal','refund','journal_reversal']){
    const r=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',s).first<{active:number;updated_at:string}>();if(!r)throw Error('missing source');
    if(!r.active)await setFinancialSourceActive(ctx(),{source_type:s,active:true,expected_updated_at:r.updated_at});
  }
  if(!(await stmt('SELECT 1 FROM settings WHERE key=?1 AND deleted_at IS NULL',REFUND_ENABLE_KEY).first()))await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),REFUND_ENABLE_KEY,'true',at);
}
async function legacyPayment(){
  const f=(await createCard('+1214555'+String(Math.floor(Math.random()*9000)+1000))).family.id,ids=[ulid(),ulid()];
  for(const [i,total] of [600,400].entries())await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',?3,0,?3,'open',?4,?4)",ids[i],f,total,at);
  const payment=await record(ctx(),{family_id:f,amount:1000,currency:'USD',paid_at:at,idempotency_key:crypto.randomUUID(),allocations:ids.map((invoice_id,i)=>({invoice_id,amount:i===0?600:400}))});
  const allocations=(await stmt('SELECT id,amount FROM payment_allocations WHERE payment_id=?1 ORDER BY amount DESC',payment.payment_id).all<{id:string;amount:number}>()).results;
  return {paymentId:payment.payment_id,allocations};
}
const base:RefundApprovalKeyInput={payment_id:'pay_1',amount:300,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_admin',credit_lot_id:null,allocations:[{allocation_id:'al_1',amount:300}]};

it('deriveRefundApprovalKey: deterministic, and every fact in the formula changes the key',async()=>{
  expect(await deriveRefundApprovalKey(base)).toBe(await deriveRefundApprovalKey(base));
  expect(await deriveRefundApprovalKey(base)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  // ترتيب التخصيصات مش مؤثر (ترتيب قياسي).
  expect(await deriveRefundApprovalKey({...base,allocations:[{allocation_id:'al_2',amount:100},{allocation_id:'al_1',amount:200}]})).toBe(await deriveRefundApprovalKey({...base,amount:300,allocations:[{allocation_id:'al_1',amount:200},{allocation_id:'al_2',amount:100}]}));
  for(const v of [{amount:301},{reason_code:'other'},{requester_user_id:'u_owner'},{credit_lot_id:'lot_1'},{currency:'EGP'},{payment_id:'pay_2'},{allocations:[{allocation_id:'al_1',amount:299}]}] as Partial<RefundApprovalKeyInput>[]){
    expect(await deriveRefundApprovalKey({...base,...v})).not.toBe(await deriveRefundApprovalKey(base));
  }
});

it('same key after a timeout returns the same approval_id; a different key with the same cover is blocked by the 0135 guard',async()=>{
  await setup();
  const {paymentId,allocations}=await legacyPayment();
  // الاعتماد الأول بيغطي التخصيص 600 كله — أي اعتماد تاني على نفس التخصيص بيتجاوز الغطاء.
  const input={payment_id:paymentId,amount:600,currency:'USD',reason_code:'service_cancelled' as const,requester_user_id:'u_admin',credit_lot_id:null,allocations:[{allocation_id:allocations[0]!.id,amount:600}]};
  const key=await deriveRefundApprovalKey(input);
  const body={payment_id:paymentId,amount:600,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_admin',idempotency_key:key,allocations:[{allocation_id:allocations[0]!.id,amount:600}]};
  const first=await createRefundApproval(ctx(),body);
  // المحاولة الأولى اتسجلت بس الرد ضاع (timeout): إعادة الإرسال بنفس المفتاح بترجع نفس الاعتماد، مش اعتماد تاني.
  const retry=await createRefundApproval(ctx(),body);
  expect(retry).toEqual(first);
  expect((await stmt('SELECT COUNT(*) n FROM refund_approvals WHERE payment_id=?1',paymentId).first<{n:number}>())!.n).toBe(1);
  // مفتاح مختلف (سبب مختلف) بنفس التغطية الكاملة: حارس حجز التخصيص 0135 بيمنعه.
  const otherKey=await deriveRefundApprovalKey({...input,amount:100,reason_code:'other',allocations:[{allocation_id:allocations[0]!.id,amount:100}]});
  await expect(createRefundApproval(ctx(),{...body,amount:100,reason_code:'other',idempotency_key:otherKey,allocations:[{allocation_id:allocations[0]!.id,amount:100}]})).rejects.toMatchObject({code:'conflict'});
},120000);
