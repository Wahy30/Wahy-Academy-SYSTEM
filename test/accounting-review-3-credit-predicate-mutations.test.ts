// Independent mutation review of 0038 on fcc8da6, fictional D1 data only.
// Prior M01-M09 target cash-allocation guards, not the separate credit-application guards.
// Read installed trigger WHEN predicates from sqlite_master and execute on isolated CTE
// fixtures. This is a predicate mutation oracle, not an end-to-end credit posting test.
// No production trigger is replaced or disabled; no journal/credit facts are forged.
// Money logic reviewed by ChatGPT only, not an independent human review.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const fixture="WITH invoices(id,family_id,currency,status,deleted_at,total) AS (VALUES ('i','f','USD',?1,?2,1000)), families(id,deleted_at,merged_into_id,anonymized_at) AS (VALUES ('f',?3,NULL,NULL)), payment_allocations(invoice_id,payment_id,amount,deleted_at) AS (SELECT 'i','p',?4,?5 WHERE ?4>0), payment_reversals(id,payment_id) AS (SELECT NULL,NULL WHERE 0), payment_reversal_receipts(id) AS (SELECT NULL WHERE 0), credit_notes(id,invoice_id) AS (SELECT NULL,NULL WHERE 0), credit_note_history(note_id,status,debt_reduction) AS (SELECT NULL,NULL,NULL WHERE 0), credit_applications(invoice_id,amount) AS (SELECT 'i',?6 WHERE ?6>0), candidate(invoice_id,currency,amount,invoice_status_after) AS (VALUES ('i','USD',?7,?8)) ";
type Fixture={status?:'open'|'partial'|'paid'|'void';invoiceDeleted?:string|null;familyDeleted?:string|null;allocationAmount?:number;allocationDeleted?:string|null;credit?:number;amount?:number;after?:'partial'|'paid'};
type Guard='billing_credit_application_invoice'|'billing_credit_application_balance'|'billing_allocation_invoice_limit'|'billing_allocation_invoice_status';
async function predicate(name:Guard){
  const row=await stmt("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1",name).first<{sql:string}>();
  if(!row)throw Error('missing installed trigger '+name);
  const match=row.sql.match(/\bWHEN\s+([\s\S]*?)\s+BEGIN\s+SELECT\s+RAISE\s*\(/i);
  if(!match)throw Error('cannot extract installed WHEN predicate '+name);
  return match[1]!.replace(/\bNEW\./gi,'candidate.');
}
async function rejected(p:string,f:Fixture){
  const r=await stmt(fixture+'SELECT CASE WHEN ('+p+') THEN 1 ELSE 0 END AS blocked FROM candidate',f.status??'open',f.invoiceDeleted??null,f.familyDeleted??null,f.allocationAmount??0,f.allocationDeleted??null,f.credit??0,f.amount??100,f.after??'partial').first<{blocked:number}>();
  if(!r)throw Error('missing predicate result');return r.blocked===1;
}
async function kill(name:Guard,anchor:string,replacement:string,f:Fixture,expected:boolean,control?:Fixture){
  const p=await predicate(name);
  if(control)expect(await rejected(p,control),'positive control').toBe(false);
  expect(await rejected(p,f),'installed WHEN must have the required truth value').toBe(expected);
  expect(p.split(anchor).length,'exactly one mutation anchor').toBe(2);
  const mutant=p.replace(anchor,replacement);
  expect(await rejected(mutant,f),'isolated manually changed condition must flip the oracle').toBe(!expected);
  expect(await rejected(p,f),'restored original').toBe(expected);
}
const at='2026-01-15T12:00:00.000Z',application='billing_credit_application_invoice' as const;
const allow="i.status IN ('open','partial')";
it('C01 0038:183 adding paid to credit-application allowlist permits a forbidden header',()=>kill(application,allow,"i.status IN ('open','partial','paid')",{status:'paid'},true,{status:'open'}));
it('C02 0038:183 removing partial rejects an eligible invoice',()=>kill(application,allow,"i.status IN ('open')",{status:'partial'},false,{status:'open'}));
it('C03 0038:183 deleted invoice independently blocks credit application',()=>kill(application,' AND i.deleted_at IS NULL','',{invoiceDeleted:at},true,{}));
it('C04 0038:183 deleted family independently blocks credit application',()=>kill(application,' AND f.deleted_at IS NULL','',{familyDeleted:at},true,{}));
const creditTerm='+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0)';
for(const [name,label] of [['billing_credit_application_balance','0038:189 credit application'],['billing_allocation_invoice_limit','0038:276 allocation']] as const){
  it('C05 '+label+' limit excludes deleted allocations',()=>kill(name,' AND a.deleted_at IS NULL','',{allocationAmount:400,allocationDeleted:at,amount:601},false,{amount:1000}));
  it('C06 '+label+' limit subtracts earlier credit applications',()=>kill(name,creditTerm,'',{credit:400,amount:601},true,{credit:400,amount:600}));
}
it('C07 0038:280 allocation status ignores deleted historical allocation amounts',()=>kill('billing_allocation_invoice_status',' AND a.deleted_at IS NULL','',{allocationAmount:400,allocationDeleted:at,amount:600,after:'paid'},true,{allocationAmount:400,allocationDeleted:at,amount:600,after:'partial'}));
it('C08 0038:280 allocation status includes earlier credit applications in settlement',()=>kill('billing_allocation_invoice_status',creditTerm,'',{credit:400,amount:600,after:'partial'},true,{credit:400,amount:600,after:'paid'}));
