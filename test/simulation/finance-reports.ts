import { expect } from 'vitest';
import { readLedgerReport,readLedgerJournal } from '../../src/modules/billing/ledger-reports';
import { readPeriodCloseChecklist } from '../../src/modules/billing/ledger-close-checklist';
import { RECONCILIATION_VIEWS } from '../../src/modules/billing/ledger-reconciliation';
import { ctx,rows,snapshot,rejected,type Money,type Oracle,type Balance } from './finance-harness';

type Report=Awaited<ReturnType<typeof readLedgerReport>>;
type ReportRow=Report['rows'][number];
type Kind=Report['kind'];
type Totals={debit:number;credit:number};
const months=[{start:'2026-01-01',end:'2026-01-31'},{start:'2026-02-01',end:'2026-02-28'},{start:'2026-03-01',end:'2026-03-31'}] as const;
const currencies=['USD','EGP'] as const;
const args=(kind:Kind,currency:Money,start:string|null,end:string,limit=100,after:string|null=null):{kind:Kind;currency:Money;period_start:string|null;period_end:string;limit:number;after:string|null}=>({kind,currency,period_start:start,period_end:end,limit,after});
const totals=(lines:readonly Totals[]):Totals=>lines.reduce((t,l)=>({debit:t.debit+l.debit,credit:t.credit+l.credit}),{debit:0,credit:0});
const accountOrder=(a:{account_id:string|null},b:{account_id:string|null}):number=>String(a.account_id).localeCompare(String(b.account_id));
function projected(expected:readonly Balance[],currency:Money,start:string,end:string):{account_id:string;debit:number;credit:number}[]{
  const groups=new Map<string,Totals>();
  for(const b of expected){if(b.currency!==currency||b.period<start.slice(0,7)||b.period>end.slice(0,7))continue;const t=groups.get(b.account_id)??{debit:0,credit:0};groups.set(b.account_id,{debit:t.debit+b.debit,credit:t.credit+b.credit});}
  return [...groups].map(([account_id,t])=>({account_id,...t})).sort(accountOrder);
}
async function pageAll(input:ReturnType<typeof args>,full:Report):Promise<void>{
  const seen:ReportRow[]=[];let cursor:string|null=null;
  for(let pages=0;pages<=full.row_count;pages++){
    const page:Report=await readLedgerReport(ctx(),{...input,limit:2,after:cursor});
    expect(page.total).toEqual(full.total);expect(page.row_count).toBe(full.row_count);expect(page.line_count).toBe(full.line_count);expect(page.rows.length).toBeLessThanOrEqual(2);
    for(const row of page.rows){expect(seen.some(r=>r.key===row.key)).toBe(false);seen.push(row);}
    const next:string|null=page.next_cursor;if(next===null){expect(seen).toEqual(full.rows);return;}
    expect(page.rows.length).toBeGreaterThan(0);expect(next).toBe(page.rows[page.rows.length-1]!.key);expect(cursor===null||next>cursor).toBe(true);cursor=next;
  }
  throw Error('Phase H pagination did not terminate');
}
export async function trialReports(oracle:Oracle):Promise<void>{
  const before=await snapshot(),expected=oracle.expectedBalances();
  for(const currency of currencies)for(const m of [...months,{start:months[0].start,end:months[2].end}]){
    const input=args('trial_balance',currency,m.start,m.end),want=projected(expected,currency,m.start,m.end);
    const report:Report=await readLedgerReport(ctx(),input),label=currency+' '+m.start+'..'+m.end;
    expect(report,label).toMatchObject({kind:'trial_balance',currency,period_start:m.start,period_end:m.end,as_of:null,balanced:true,row_count:want.length,next_cursor:null,total:totals(want)});
    expect(report.rows.map(({account_id,debit,credit})=>({account_id,debit,credit})).sort(accountOrder),label).toEqual(want);
    const raw=await rows<{line_id:string}>("SELECT l.id AS line_id FROM journal_lines l JOIN journal_entries j ON j.id=l.entry_id WHERE j.status='posted' AND j.currency=? AND j.posting_date>=? AND j.posting_date<=? ORDER BY l.id",currency,m.start,m.end);
    const lines=report.rows.flatMap(row=>row.lines);expect(report.line_count).toBe(raw.length);expect(lines.map(l=>l.line_id).sort()).toEqual(raw.map(l=>l.line_id).sort());expect(lines.every(l=>l.currency===currency)).toBe(true);
    for(const row of report.rows){expect(totals(row.lines)).toEqual({debit:row.debit,credit:row.credit});expect([...row.journal_ids].sort()).toEqual([...new Set(row.lines.map(l=>l.journal_id))].sort());}
    await pageAll(input,report);
  }
  const v=args('trial_balance','USD',months[0].start,months[2].end);
  await rejected(()=>readLedgerReport(ctx('sales'),v),'forbidden');
  await rejected(()=>readLedgerReport(ctx(),{...v,currency:'EUR'}),'validation');
  await rejected(()=>readLedgerReport(ctx(),{...v,limit:101}),'validation');
  expect(await snapshot()).toEqual(before);
}
// Fixed independent scenario amounts, in minor units. Never combine currencies.
const monthly:Record<Money,readonly {revenue:number;expense:number;cash_in:number;cash_out:number;receivable:number;expense_payable:number;salary_payable:number}[]>={
  USD:[{revenue:8000,expense:4200,cash_in:3000,cash_out:1400,receivable:5000,expense_payable:1400,salary_payable:1400},{revenue:9000,expense:500,cash_in:4000,cash_out:4000,receivable:14000,expense_payable:1900,salary_payable:1400},{revenue:9000,expense:0,cash_in:9000,cash_out:0,receivable:14000,expense_payable:1900,salary_payable:1400}],
  EGP:[{revenue:18000,expense:2000,cash_in:18000,cash_out:1000,receivable:0,expense_payable:1000,salary_payable:0},{revenue:18000,expense:9000,cash_in:6000,cash_out:3500,receivable:12000,expense_payable:2500,salary_payable:4000},{revenue:18000,expense:800,cash_in:7000,cash_out:0,receivable:23000,expense_payable:3300,salary_payable:4000}]
};
export async function financialReports():Promise<void>{
  const before=await snapshot();
  for(const currency of currencies)for(let i=0;i<months.length;i++){
    const m=months[i]!,v=monthly[currency][i]!,label=currency+' '+m.start;
    const income:Report=await readLedgerReport(ctx(),args('income_statement',currency,m.start,m.end));
    const cash:Report=await readLedgerReport(ctx(),args('cash_movements',currency,m.start,m.end));
    const sources:Report=await readLedgerReport(ctx(),args('source_totals',currency,m.start,m.end));
    const balances:Report=await readLedgerReport(ctx(),args('balances',currency,null,m.end));
    const pnl={revenue:v.revenue,expense:v.expense,net_income:v.revenue-v.expense},movement={cash_in:v.cash_in,cash_out:v.cash_out,cash_net:v.cash_in-v.cash_out};
    expect(income.total,label).toMatchObject(pnl);expect(cash.total,label).toMatchObject(movement);expect(sources.total,label).toMatchObject({...pnl,...movement});
    expect(income.rows.every(r=>['revenue','contra_revenue','expense'].includes(r.account_type??''))).toBe(true);
    expect(cash.rows.every(r=>['cash','bank','gateway'].includes(r.account_code??''))).toBe(true);
    expect(balances,label).toMatchObject({currency,as_of:m.end,period_start:null,balanced:true,next_cursor:null});
    const balance=(code:string):number=>balances.rows.find(r=>r.account_code===code)?.normal_balance??0;
    expect(balance('receivable'),label).toBe(v.receivable);expect(balance('expense_payable'),label).toBe(v.expense_payable);expect(balance('salary_payable'),label).toBe(v.salary_payable);expect(balance('family_credit'),label).toBe(0);
    for(const report of [income,cash,sources,balances]){expect(report.currency).toBe(currency);expect(report.next_cursor).toBeNull();expect(report.rows.flatMap(r=>r.lines).every(l=>l.currency===currency)).toBe(true);}
    expect(sources.rows.some(r=>r.source_type==='journal_reversal')).toBe(false);
    if(currency==='USD'&&i===1){expect(sources.rows.find(r=>r.source_type==='expense')).toMatchObject({expense:500});expect(sources.rows.find(r=>r.source_type==='payment_reversal')).toMatchObject({cash_out:4000});}
    console.log(JSON.stringify({phase:'I/H',currency,period:m.start.slice(0,7),pnl,movement,controls:{receivable:v.receivable,expense_payable:v.expense_payable,salary_payable:v.salary_payable}}));
  }
  expect(await snapshot()).toEqual(before);
}
interface Header {id:string;source_type:string;source_id:string;posting_date:string;posting_kind:string;currency:Money;reversal_of:string|null;status:string}
interface RawLine extends Totals {line_id:string;account_id:string;category_version_id:string|null;currency:Money;reverses_line_id:string|null}
export async function journalDrillDown():Promise<void>{
  const before=await snapshot(),headers=await rows<Header>("SELECT id,source_type,source_id,posting_date,posting_kind,currency,reversal_of,status FROM journal_entries WHERE status='posted' ORDER BY id");
  expect(headers.length).toBeGreaterThan(0);let deferred=0,voids=0,paymentReversals=0,restatements=0;
  for(const h of headers){
    const d=await readLedgerJournal(ctx(),h.id),raw=await rows<RawLine>("SELECT id AS line_id,account_id,category_version_id,currency,debit,credit,reverses_line_id FROM journal_lines WHERE entry_id=? ORDER BY id",h.id);
    expect(d.journal).toEqual(h);expect(d.lines.map(({line_id,account_id,category_version_id,currency,debit,credit,reverses_line_id})=>({line_id,account_id,category_version_id,currency,debit,credit,reverses_line_id}))).toEqual(raw);
    expect(d.total).toMatchObject(totals(raw));expect(d.total.debit).toBe(d.total.credit);expect(d.lines.every(l=>l.journal_id===h.id&&l.currency===h.currency)).toBe(true);
    const original=h.reversal_of===null?null:headers.find(x=>x.id===h.reversal_of);
    expect(d.original).toEqual(original);const source=original??h;
    expect(d.source).toMatchObject({source_type:source.source_type,source_id:source.source_id,available:true,document:{id:source.source_id}});
    expect(JSON.stringify(d)).not.toMatch(/"(?:family_id|teacher_id|payee_label|description|receipt_ref|idempotency_key_hash|phone|email)"|Fictional vendor|Fictional service/);
    if(h.source_type==='expense'&&h.posting_date==='2026-02-01'){deferred++;expect(d.source.history).toContainEqual(expect.objectContaining({status:'confirmed',expense_date:'2026-01-30',posting_date:'2026-02-01',reason_code:'late_expense',amount:500}));}
    if(h.source_type==='journal_reversal'){voids++;expect(original).toMatchObject({source_type:'expense'});expect(d.source.history).toContainEqual(expect.objectContaining({status:'voided',amount:700}));const old=await readLedgerJournal(ctx(),h.reversal_of!);for(const l of d.lines){const prior=old.lines.find(x=>x.line_id===l.reverses_line_id);expect(prior).toMatchObject({account_id:l.account_id,currency:l.currency,debit:l.credit,credit:l.debit});}}
    if(h.source_type==='payment_reversal'){paymentReversals++;expect(d.source.document).toMatchObject({currency:'USD',amount:4000,mode:'cash_correction'});}
    if(h.source_type==='ad_spend'&&d.source.document?.amount===-200){restatements++;expect(d.source.document).toMatchObject({source:'api',kind:'adjustment',reason_code:'platform_restatement',day:'2026-01-14'});}
  }
  expect({deferred,voids,paymentReversals,restatements}).toEqual({deferred:1,voids:1,paymentReversals:1,restatements:1});
  await rejected(()=>readLedgerJournal(ctx('sales'),headers[0]!.id),'forbidden');expect(await snapshot()).toEqual(before);
}
export async function cleanChecklist():Promise<void>{
  const before=await snapshot();for(let i=0;i<months.length;i++){
    const period=months[i]!.start.slice(0,7),locked=i<2,input={period,limit:1,after:null};
    const owner=await readPeriodCloseChecklist(ctx('owner'),input),admin=await readPeriodCloseChecklist(ctx(),input);
    const expected={period,version:locked?1:0,locked,scope:'global',issue_count:0,counts:RECONCILIATION_VIEWS.map(view=>({view,count:0})),draft_journal_count:0,draft_journal_ids:[],draft_journal_ids_truncated:false,ready:true,issues:[],next_cursor:null};
    expect(owner).toEqual({...expected,can_close:!locked,can_reopen:locked});expect(admin).toEqual({...expected,can_close:false,can_reopen:false});
  }expect(await snapshot()).toEqual(before);
}
export async function blockedChecklist(oracle:Oracle):Promise<void>{
  const before=await snapshot(),p=await rows<{source_type:string;source_id:string;issue:string}>("SELECT source_type,source_id,issue FROM ledger_legacy_payment_issues ORDER BY source_id,issue");
  expect(p).toHaveLength(1);expect(p[0]).toMatchObject({source_type:'payment',issue:'missing'});
  const c=await readPeriodCloseChecklist(ctx('owner'),{period:'2026-03',limit:1,after:null});
  expect(c).toMatchObject({period:'2026-03',locked:false,scope:'global',issue_count:1,ready:false,can_close:false,can_reopen:false,draft_journal_count:0,issues:p,next_cursor:null});
  expect(c.counts).toEqual(RECONCILIATION_VIEWS.map(view=>({view,count:view==='ledger_legacy_issues'?1:0})));
  // Posted-only reads stay correct despite unresolved source; current document aging is deliberately not asserted.
  await trialReports(oracle);expect(await snapshot()).toEqual(before);
}
