// R3-13: 0060 expression-index regression, no fixture writes or forced index.
// Extract the installed allocation-audit count lookup and bind its outer payment ID.
// This checks index usability for the bound lookup, not the correlated view's full plan or CPU.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
it('R3-13 0060 allocation audit payment lookup searches its expression index',async()=>{
  const row=await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name='ledger_payment_allocation_audit_issues'").first<{sql:string}>();
  const lookup=row?.sql.match(/\(\s*(SELECT COUNT\(\*\)\s+FROM audit_log a\s+WHERE [\s\S]*?=p\.id)\s*\)/i)?.[1];
  if(!lookup)throw Error('missing installed allocation-audit count lookup');
  const plan=(await env.DB.prepare('EXPLAIN QUERY PLAN '+lookup.replace(/\bp\.id\b/,'?1')).bind('fictional-payment-r3-13').all<{detail:string}>()).results.map(r=>r.detail);
  expect(plan.some(d=>/\bSEARCH\b.*\bidx_billing_allocation_create_audit_payment\b.*<expr>\s*=\s*\?/i.test(d)),plan.join(' | ')).toBe(true);
});
