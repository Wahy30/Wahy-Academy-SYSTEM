// R3-15: both installed EXISTS lookup prefixes in 0060, independent of R3-13's COUNT.
// No forced index, fixture writes or schema changes. Bound lookup plans, not full correlated-view CPU.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
async function assertIndex(index:0|1){
  const row=await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name='ledger_payment_allocation_audit_issues'").first<{sql:string}>();
  if(!row)throw Error('missing installed allocation audit view');
  // Capture the actual payment selector, including any changed JSON path or CASE expression.
  const lookups=[...row.sql.matchAll(/\bEXISTS\s*\(\s*(SELECT\s+1\s+FROM\s+audit_log\s+a\s+WHERE\s+a\.entity\s*=\s*'payment_allocations'\s+AND\s+a\.action\s*=\s*'create'\s+AND\s+[^\r\n]*?=\s*p\.id)\s*(\)|AND\s+NOT\s+EXISTS\b)/gi)];
  expect(lookups.map(m=>m[2]?.replace(/\s+/g,' ').toUpperCase()),'distinct scope and matching EXISTS lookups').toEqual([')','AND NOT EXISTS']);
  const lookup=lookups[index]?.[1];
  if(!lookup)throw Error('missing installed allocation audit EXISTS lookup '+index);
  const plan=(await env.DB.prepare('EXPLAIN QUERY PLAN '+lookup.replace(/\bp\.id\b/,'?1')).bind('fictional-payment-r3-15').all<{detail:string}>()).results.map(r=>r.detail);
  expect(plan.some(d=>/\bSEARCH\b.*\bidx_billing_allocation_create_audit_payment\b.*<expr>\s*=\s*\?/i.test(d)),plan.join(' | ')).toBe(true);
}
it('R3-15a 0060:8 allocation-create scope EXISTS searches the payment expression index',()=>assertIndex(0));
it('R3-15b 0060:12 allocation evidence matching EXISTS searches the payment expression index',()=>assertIndex(1));
