// Parent relay 6:42, Gemini lead 6: a failed journal_lines insert must not leave a half-written journal. Fictional data only.
import { env } from 'cloudflare:test';
import { afterEach,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { postJournal } from '../src/modules/billing/ledger-posting';
const now=new Date('2026-01-15T12:00:00.000Z'),day='2026-01-14';
const admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
const ctx=():Ctx=>({db:env.DB,now,auth:authorize(admin,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:'user:u_admin',now:()=>now})});
const SRC='01KJ0AT0M1CTEST00000000000';
afterEach(async()=>{await env.DB.prepare("UPDATE financial_source_types SET active=0 WHERE code='account_transfer'").run();});
it('a failed second line insert leaves no journal entry and no lines (one atomic batch)',async()=>{
  await env.DB.prepare("UPDATE financial_source_types SET active=1 WHERE code='account_transfer'").run();
  const attempt=postJournal(ctx(),{source_type:'account_transfer',source_id:SRC,posting_kind:'transfer',posting_date:day,currency:'USD',reversal_of:null,lines:[
    {account_id:'la_software',category_version_id:null,currency:'USD',debit:500,credit:0,reverses_line_id:null},
    {account_id:'la_missing_000000000000000',category_version_id:null,currency:'USD',debit:0,credit:500,reverses_line_id:null}]});
  await expect(attempt).rejects.toThrow();
  const entries=(await env.DB.prepare('SELECT id FROM journal_entries WHERE source_id=?1').bind(SRC).all()).results;
  const lines=(await env.DB.prepare("SELECT id FROM journal_lines WHERE entry_id IN (SELECT id FROM journal_entries WHERE source_id=?1)").bind(SRC).all()).results;
  expect(entries).toEqual([]);
  expect(lines).toEqual([]);
  await env.DB.prepare("UPDATE financial_source_types SET active=0 WHERE code='account_transfer'").run();
});
