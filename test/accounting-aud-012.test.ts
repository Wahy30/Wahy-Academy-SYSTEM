// AUD-012 — explicit credit note detail projection and replay controls; fictional data.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { createCreditNote,confirmCreditNote,cancelCreditNote,readCreditNote } from '../src/modules/billing/credit-notes';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at),timeout=120000;
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{
  return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};
}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
async function enable(...types:string[]){
  for(const source_type of types){const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');if(s.active===0)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});}
}
let phone=170;
async function family(){phone++;if(phone>199)throw Error('fictional phone range exhausted');return (await createCard('+1202555'+String(phone).padStart(4,'0'))).family.id;}
async function fixture(){
  const f=await family(),t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake QA Teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake QA Child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  return {f,sub};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
function body(f:Fixture,n=1000,start='2026-01-01',end='2026-02-01',discount=0){return {family_id:f.f,period_start:start,period_end:end,due_date:start,currency:'USD',discount:{mode:'amount',value:discount},lines:[{subscription_id:f.sub,currency:'USD',amount:n,discount:{mode:'amount',value:0}}]};}
async function invoice(f:Fixture,n=1000,start='2026-01-01',end='2026-02-01'){
  const d=await createInvoiceDraft(ctx(),body(f,n,start,end)),i=await confirmInvoiceDraft(ctx(),{draft_id:d.draft_id});
  const j=await stmt("SELECT id FROM journal_entries WHERE source_type='invoice' AND source_id=?1 AND posting_kind='issue' AND status='posted'",i.invoice_id).first<{id:string}>();
  if(!j)throw Error('fixture invoice journal missing');return {id:i.invoice_id,journal:j.id};
}
const sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it('AUD-012 confirmed and cancelled note details expose only approved facts and preserve exact replay',async()=>{
  await resetFamilies();await seedUsdEgpRate(env.DB);await enable('invoice','credit_note');const f=await fixture(),i=await invoice(f);
  const input={invoice_id:i.id,amount:100,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()};
  const n=await createCreditNote(ctx(),input),id=n.credit_note_id;
  const expected={id,invoice_id:i.id,amount:100,currency:'USD',reason_code:'correction',created_at:at,created_by:'user:u_admin'};
  expect(await readCreditNote(ctx(),id)).toEqual({...expected,status:'draft',version:1,debt_reduction:0,credit_amount:0,journal_id:null});
  expect(await createCreditNote(ctx(),input)).toEqual(n);
  const r=await confirmCreditNote(ctx(owner),id),detail=await readCreditNote(ctx(),id);
  expect(detail).toEqual({...expected,status:'confirmed',version:2,debt_reduction:100,credit_amount:0,journal_id:r.journal_id});
  expect(detail).not.toHaveProperty('idempotency_key_hash');
  expect(await readCreditNote(ctx(owner),id)).toEqual(detail);
  expect(await createCreditNote(ctx(),input)).toEqual(n);expect(await confirmCreditNote(ctx(owner),id)).toEqual(r);
  await expect(readCreditNote(ctx(sales),id)).rejects.toMatchObject({code:'forbidden'});
  const other={...input,amount:50,idempotency_key:crypto.randomUUID()},c=await createCreditNote(ctx(),other);
  expect(await cancelCreditNote(ctx(),c.credit_note_id)).toEqual(c);expect(await cancelCreditNote(ctx(),c.credit_note_id)).toEqual(c);expect(await createCreditNote(ctx(),other)).toEqual(c);
  expect(await readCreditNote(ctx(),c.credit_note_id)).toEqual({...expected,id:c.credit_note_id,amount:50,status:'cancelled',version:2,debt_reduction:0,credit_amount:0,journal_id:null});
  const stored=await stmt('SELECT idempotency_key_hash FROM credit_notes WHERE id=?1',id).first<{idempotency_key_hash:string}>();
  expect(stored?.idempotency_key_hash).toMatch(/^[0-9a-f]{64}$/);expect(JSON.stringify(detail)).not.toContain(stored!.idempotency_key_hash);
},timeout);
