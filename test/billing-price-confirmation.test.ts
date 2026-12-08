// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Money logic reviewed by ChatGPT and Gemini only, not an independent human review.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { issueInvoice,stageDraftInvoiceIssuance } from '../src/modules/billing/invoice-issuance';
import { createInvoiceDraft,readInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmPrice } from '../src/modules/billing/price-confirmation';
import { createCard,resetFamilies } from './support/families-harness';
import { run,rows,sctx,user,http,ok,setSource,wipe,LEDGER_GUARDS,uuid,snapshotOf,businessOf } from './support/finance-routes';

const at='2026-01-15T12:00:00.000Z',now=new Date(at),package_id='pkg_m30_w2',currency='USD' as const,amount=1234;
const tables=['price_list','invoice_drafts','invoice_draft_lines','invoice_draft_history','invoice_draft_requests','invoices','invoice_lines','invoice_issuances'];
const snapshot=snapshotOf(tables),business=businessOf(tables);
const context=(appEnv:unknown,role:'owner'|'admin'='admin')=>({...sctx(user(role),now),appEnv});
const getPrice=async(id:string)=>env.DB.prepare('SELECT * FROM price_list WHERE id=?1').bind(id).first();
const path=(id:string)=>'/billing/prices/'+id;
async function cleanup(){
  await wipe([...LEDGER_GUARDS,'billing_draft_requests_no_delete','billing_draft_history_no_delete','billing_draft_lines_no_delete','billing_draft_no_delete','billing_issuance_no_delete','billing_price_confirmed_no_delete'],
    ['journal_lines','journal_entries','period_lock_actions','period_locks','invoice_draft_requests','invoice_draft_history','invoice_draft_lines','invoice_drafts','invoice_issuances','payment_allocations','invoice_lines','payments','invoices','subscriptions','price_list']);
  await setSource('invoice',false);
}
beforeEach(async()=>{await resetFamilies();await setSource('invoice',true);});
afterEach(cleanup);
async function fakePrice(effective_from='2025-12-01'){
  const id='pl_fake_'+ulid(),facts={package_id,currency,amount,effective_from,expected_updated_at:at};
  await run('INSERT INTO price_list(id,package_id,currency,amount,effective_from,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6)',id,package_id,currency,amount,effective_from,at);
  return {id,facts};
}
async function fixture(refs:(string|null)[]){
  const family_id=(await createCard('+12125550180')).family.id,t=ulid(),subs:string[]=[];
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)",t,at);
  for(const ref of refs){
    const child=ulid(),sub=ulid();subs.push(sub);
    await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)",child,family_id,at);
    await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,price_list_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'2026-01-01','Africa/Cairo',?9,?9)",sub,child,family_id,t,package_id,ref,amount,currency,at);
  }
  const common={family_id,currency,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05'};
  const lines=subs.map(subscription_id=>({subscription_id,currency,amount}));
  const issue={...common,subtotal:amount*subs.length,discount_total:0,total:amount*subs.length,idempotency_key:uuid(),lines:lines.map(l=>({...l,discount_amount:0}))};
  const draft={...common,discount:{mode:'amount',value:0},lines:lines.map(l=>({...l,discount:{mode:'amount',value:0}}))};
  return {subs,issue,draft};
}
async function rejected(fn:()=>Promise<unknown>){const before=await snapshot();await expect(fn()).rejects.toMatchObject({code:'conflict',message:'invoice requires confirmed subscription prices'});expect(await snapshot()).toEqual(before);}
const attest=(p:Awaited<ReturnType<typeof fakePrice>>)=>confirmPrice(context('production','owner'),p.id,p.facts);
describe('T09-02 price confirmation',()=>{
  it('unconfirmed seed defaults, owner-only endpoint, exact price version, server actor/time and one audit',async()=>{
    const p=await fakePrice(),url=path(p.id),before=await business();
    expect(await ok(http('GET',url,{role:'admin'}))).toMatchObject({id:p.id,confirmed_by:null,confirmed_at:null});
    for(const opts of [{role:'admin' as const},{role:'sales' as const},{token:'billing.recordPayment,billing.read'}]){
      expect((await http('POST',url+'/confirm',{...opts,body:p.facts})).status).toBe(403);
    }
    expect((await http('POST',url+'/confirm',{role:'owner',body:{...p.facts,amount:amount+1}})).status).toBe(409);
    expect((await http('POST',url+'/confirm',{role:'owner',body:{...p.facts,confirmed_by:'u_admin'}})).status).toBe(400);
    await run("UPDATE users SET active=0 WHERE id='u_owner'");
    expect((await http('POST',url+'/confirm',{role:'owner',body:p.facts})).status).toBe(403);
    await run("UPDATE users SET active=1 WHERE id='u_owner'");
    expect(await business()).toEqual(before);
    const confirmed=await ok<{confirmed_by:string;confirmed_at:string;updated_at:string}>(http('POST',url+'/confirm',{role:'owner',body:p.facts}));
    expect(confirmed.confirmed_by).toBe('u_owner');expect(new Date(confirmed.confirmed_at).toISOString()).toBe(confirmed.confirmed_at);expect(confirmed.updated_at).toBe(confirmed.confirmed_at);
    expect(await getPrice(p.id)).toMatchObject({confirmed_by:'u_owner',confirmed_at:confirmed.confirmed_at,amount,currency});
    expect((await http('POST',url+'/confirm',{role:'owner',body:p.facts})).status).toBe(409);
    const audit=(await rows('audit_log')).filter(a=>a.entity==='price_list'&&a.entity_id===p.id&&a.action==='confirm');
    expect(audit).toHaveLength(1);expect(audit[0]).toMatchObject({actor:'user:u_owner',user_id:'u_owner'});
  });
  it('DB refuses preconfirmed inserts, partial/admin/changed-amount confirmation, and confirmed row mutation/replacement',async()=>{
    const p=await fakePrice();
    await expect(run('UPDATE price_list SET confirmed_by=?2 WHERE id=?1',p.id,'u_owner')).rejects.toThrow(/billing_price_confirmation_conflict/);
    await expect(run('UPDATE price_list SET confirmed_by=?2,confirmed_at=?3,updated_at=?3 WHERE id=?1',p.id,'u_admin',at)).rejects.toThrow(/billing_price_confirmation_conflict/);
    await expect(run('UPDATE price_list SET confirmed_by=?2,confirmed_at=?3,updated_at=?3,amount=amount+1 WHERE id=?1',p.id,'u_owner',at)).rejects.toThrow(/billing_price_confirmation_conflict/);
    await expect(run('INSERT INTO price_list(id,package_id,currency,amount,effective_from,created_at,updated_at,confirmed_by,confirmed_at) VALUES(?1,?2,?3,?4,?5,?6,?6,?7,?6)',ulid(),package_id,currency,amount,'2025-10-01',at,'u_owner')).rejects.toThrow(/billing_price_confirmation_conflict/);
    await attest(p);const before=await getPrice(p.id);
    await expect(run('UPDATE price_list SET amount=amount+1 WHERE id=?1',p.id)).rejects.toThrow(/billing_price_confirmation_immutable/);
    await expect(run('UPDATE price_list SET confirmed_by=NULL,confirmed_at=NULL WHERE id=?1',p.id)).rejects.toThrow(/billing_price_confirmation_/);
    await expect(run('DELETE FROM price_list WHERE id=?1',p.id)).rejects.toThrow(/billing_price_confirmation_immutable/);
    await expect(run('INSERT OR REPLACE INTO price_list(id,package_id,currency,amount,effective_from,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6)',p.id,package_id,currency,amount,p.facts.effective_from,at)).rejects.toThrow(/billing_price_confirmation_conflict/);
    await expect(run('INSERT OR REPLACE INTO price_list(id,package_id,currency,amount,effective_from,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6)',ulid(),package_id,currency,amount,p.facts.effective_from,at)).rejects.toThrow(/billing_price_confirmation_conflict/);
    const newer=await fakePrice('2026-02-01');
    await expect(run('UPDATE OR REPLACE price_list SET effective_from=?2 WHERE id=?1',newer.id,p.facts.effective_from)).rejects.toThrow(/billing_price_confirmation_immutable/);
    expect(await getPrice(p.id)).toEqual(before);expect(await getPrice(newer.id)).toMatchObject({confirmed_by:null,confirmed_at:null});
  });
  it('blocks direct production issuance if just one line is unconfirmed; succeeds after owner confirms both',async()=>{
    const a=await fakePrice(),b=await fakePrice('2025-12-02'),f=await fixture([a.id,b.id]);
    await attest(a);await rejected(()=>issueInvoice(context('production'),f.issue));await attest(b);
    const r=await issueInvoice(context('production'),f.issue);expect(r.invoice_id).toBeTruthy();
    expect(await rows('invoice_lines')).toHaveLength(2);expect(await issueInvoice(context('production'),f.issue)).toEqual(r);
  });
  it.each([undefined,'unknown','test',''])('unknown APP_ENV %s fails closed',async appEnv=>{
    const p=await fakePrice(),f=await fixture([p.id]);await rejected(()=>issueInvoice(context(appEnv),f.issue));
  });
  it('missing imported price reference fails closed in production',async()=>{
    const f=await fixture([null]);await rejected(()=>issueInvoice(context('production'),f.issue));
  });
  it.each(['local','staging'])('explicit %s permits an unconfirmed price',async appEnv=>{
    const p=await fakePrice(),f=await fixture([p.id]);expect((await issueInvoice(context(appEnv),f.issue)).invoice_id).toBeTruthy();
    expect(await getPrice(p.id)).toMatchObject({confirmed_by:null,confirmed_at:null});
  });
  it('existing direct test callers use the real local runtime binding',async()=>{
    const p=await fakePrice(),f=await fixture([p.id]);expect((await issueInvoice(sctx(user('admin'),now),f.issue)).invoice_id).toBeTruthy();
  });
  it('HTTP production draft confirmation blocks before writes; confirms after attestation',async()=>{
    const p=await fakePrice(),f=await fixture([p.id]);
    const {draft_id}=await ok<{draft_id:string}>(http('POST','/billing/invoice-drafts',{role:'admin',envOverride:{APP_ENV:'production'},body:{...f.draft,idempotency_key:uuid()}}));
    const url='/billing/invoice-drafts/'+draft_id+'/confirm',before=await business();
    const denied=await http('POST',url,{role:'admin',envOverride:{APP_ENV:'production'},body:{}});
    expect(denied.status).toBe(409);// عقد جسم الخطأ: الرسالة عربي، والتفصيل الإنجليزي في details.detail
expect(await denied.json()).toMatchObject({error:{code:'conflict',details:{detail:'invoice requires confirmed subscription prices'}}});
    expect(await business()).toEqual(before);expect(await readInvoiceDraft(context('production'),draft_id)).toMatchObject({status:'draft'});
    await attest(p);expect((await ok<{invoice_id:string}>(http('POST',url,{role:'admin',envOverride:{APP_ENV:'production'},body:{}}))).invoice_id).toBeTruthy();
  });
  it('HTTP staging draft confirmation permits unconfirmed price',async()=>{
    const p=await fakePrice(),f=await fixture([p.id]),{draft_id}=await createInvoiceDraft(context('staging'),f.draft);
    expect((await ok<{invoice_id:string}>(http('POST','/billing/invoice-drafts/'+draft_id+'/confirm',{role:'admin',envOverride:{APP_ENV:'staging'},body:{}}))).invoice_id).toBeTruthy();
  });
  it('commit guard rejects subscription price changed after preflight; no invoice/audit/event',async()=>{
    const p=await fakePrice(),q=await fakePrice('2025-12-02'),f=await fixture([p.id]);await attest(p);
    const {draft_id}=await createInvoiceDraft(context('production'),f.draft),ctx=context('production');
    await stageDraftInvoiceIssuance(ctx,draft_id,f.issue);
    await run('UPDATE subscriptions SET price_list_id=?2 WHERE id=?1',f.subs[0]!,q.id);
    const before=await snapshot();await expect(ctx.tx.commit()).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(before);
  });
});
