import { env } from 'cloudflare:test';
import { expect } from 'vitest';
import type { Principal } from '../../src/contracts/api';
import type { Currency } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { def } from '../../src/modules/billing/module';
import type { Ctx } from '../../src/modules/billing/service';
import { reconcileLedger,RECONCILIATION_VIEWS } from '../../src/modules/billing/ledger-reconciliation';
import { readInvoiceCredit } from '../../src/modules/billing/credit-applications';
import { readExpense } from '../../src/modules/billing/expense-ledger';
import { readPayroll } from '../../src/modules/billing/payroll-ledger';
import { setFinancialSourceActive } from '../../src/modules/billing/ledger-catalog';
import { ulid } from '../../src/shared/ulid';
import { createCard } from '../support/families-harness';

export type Money=Currency;
export interface Fixture {family_id:string;subscription_id:string;teacher_id:string;currency:Money}
export const run=async(sql:string,...args:unknown[]):Promise<void>=>{await env.DB.prepare(sql).bind(...args).run();};
export async function rows<T=Record<string,unknown>>(sql:string,...args:unknown[]):Promise<T[]>{return (await env.DB.prepare(sql).bind(...args).all<T>()).results;}
export async function one<T>(sql:string,...args:unknown[]):Promise<T>{const r=await env.DB.prepare(sql).bind(...args).first<T>();if(!r)throw Error('missing fixture/result: '+sql);return r;}
let day='2026-01-01',serial=0;
export function setDay(value:string):void{if(value<day)throw Error('business clock cannot go backwards');day=value;}
export const today=():string=>day;
export const instant=():string=>day+'T12:00:00.000Z';
export function key():string{return 'f1000000-0000-4000-8000-'+String(++serial).padStart(12,'0');}
export function ctx(role:'owner'|'admin'|'sales'='admin'):Ctx{
  const userId=role==='owner'?'u_owner':role==='admin'?'u_admin':'u_sales',p:Principal={kind:'user',userId,role},now=new Date(instant());
  return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:`user:${userId}`,now:()=>now})};
}
export async function seed():Promise<Fixture[]>{
  if(env.APP_ENV!=='local')throw Error('finance simulation requires local test D1');
  expect(await rows('SELECT id FROM journal_entries')).toEqual([]);expect(await rows('SELECT id FROM users')).toEqual([]);
  for(const role of ['owner','admin','sales'] as const)await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES(?,?,?,'x',?,1,?,?)",'u_'+role,'Fictional '+role,'u_'+role,role,instant(),instant());
  const result:Fixture[]=[];
  for(const currency of ['USD','EGP'] as const){
    const f=await createCard(currency==='USD'?'+12125550180':'+12125550181',{next_step_at:'2026-01-02T12:00:00.000Z'});
    const teacher=ulid(),child=ulid(),sub=ulid(),family=f.family.id,amount=currency==='USD'?10000:20000;
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?,'Fictional teacher','male',600,?,?)",teacher,instant(),instant());
    await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?,?,'Fictional child',?,?)",child,family,instant(),instant());
    await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?,?,?,?,'pkg_m30_w2',?,?,'2026-01-01','Africa/Cairo',?,?)",sub,child,family,teacher,amount,currency,instant(),instant());
    result.push({family_id:family,subscription_id:sub,teacher_id:teacher,currency});
  }
  for(const source_type of ['invoice','payment','credit_note','payment_reversal','journal_reversal','expense','expense_payment','payroll_accrual','payroll_payment','ad_spend']){
    const r=await one<{updated_at:string}>('SELECT updated_at FROM financial_source_types WHERE code=?',source_type);
    await setFinancialSourceActive(ctx('owner'),{source_type,active:true,expected_updated_at:r.updated_at});
  }
  return result;
}
const tables=['invoices','invoice_lines','invoice_issuances','invoice_drafts','invoice_draft_lines','invoice_draft_history','payments','payment_allocations','credit_notes','credit_note_history','credit_ledger','payment_reversals','payment_allocation_reversals','payment_reversal_receipts','credit_applications','ad_spend_accounts','ad_spend_account_history','ad_spend_observations','ad_spend_entries','ad_spend_postings','expenses','expense_history','expense_payments','payroll_documents','payroll_history','payroll_payments','journal_entries','journal_lines','period_lock_actions','period_locks','audit_log','events'];
export async function snapshot():Promise<unknown[]>{return Promise.all([...tables.map(t=>rows('SELECT * FROM '+t+' ORDER BY id')),rows('SELECT * FROM event_handlers_done ORDER BY event_id,handler')]);}
export async function replay<T>(fn:()=>Promise<T>,expected:T):Promise<void>{const before=await snapshot();expect(await fn()).toEqual(expected);expect(await snapshot()).toEqual(before);}
export async function rejected(fn:()=>Promise<unknown>,code='conflict'):Promise<void>{const before=await snapshot();await expect(fn()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
export interface Balance {period:string;currency:Money;account_id:string;debit:number;credit:number}
interface Line extends Balance {entry_id:string;header_currency:Money;status:string}
interface Doc {id:string;currency:Money;outstanding:number}
type JournalLeg=readonly [account:string,debit:number,credit:number];
const groupKey=(r:Balance):string=>r.period+'|'+r.currency+'|'+r.account_id;
function accumulate(map:Map<string,Balance>,r:Balance):void{const k=groupKey(r),prior=map.get(k);map.set(k,{period:r.period,currency:r.currency,account_id:r.account_id,debit:(prior?.debit??0)+r.debit,credit:(prior?.credit??0)+r.credit});}
const sorted=(map:Map<string,Balance>):Balance[]=>[...map.values()].sort((a,b)=>groupKey(a).localeCompare(groupKey(b)));
export class Oracle {
  private readonly expected=new Map<string,Balance>();
  readonly invoices:Doc[]=[];readonly expenses:Doc[]=[];readonly payroll:Doc[]=[];
  private journals=0;
  private ad:Record<Money,number>={USD:0,EGP:0};
  post(currency:Money,legs:readonly JournalLeg[],postingDay=today()):void{
    for(const [account,debit,credit] of legs)accumulate(this.expected,{period:postingDay.slice(0,7),currency,account_id:'la_'+account,debit,credit});
    this.journals++;
  }
  adSpend(currency:Money,delta:number,postingDay:string):void{
    this.ad[currency]+=delta;const d=Math.max(delta,0),c=Math.max(-delta,0);this.post(currency,[['ads',d,c],['expense_payable',c,d]],postingDay);
  }
  expectedBalances():Balance[]{return sorted(this.expected).map(b=>({...b}));}
  async check(label:string):Promise<void>{
    const lines=await rows<Line>("SELECT l.entry_id,substr(j.posting_date,1,7) AS period,l.currency,j.currency AS header_currency,j.status,l.account_id,l.debit,l.credit FROM journal_lines l JOIN journal_entries j ON j.id=l.entry_id ORDER BY l.id");
    const headers=await rows<{id:string;status:string;currency:Money}>('SELECT id,status,currency FROM journal_entries ORDER BY id');
    const totals=new Map<string,{debit:number;credit:number;lines:number}>(),actual=new Map<string,Balance>();
    for(const l of lines){
      expect(l.status,label).toBe('posted');expect(['USD','EGP']).toContain(l.currency);expect(l.currency,label).toBe(l.header_currency);
      expect(Number.isSafeInteger(l.debit)&&Number.isSafeInteger(l.credit)&&l.debit>=0&&l.credit>=0&&(l.debit>0)!==(l.credit>0),label).toBe(true);
      const k=l.entry_id+'|'+l.currency,t=totals.get(k)??{debit:0,credit:0,lines:0};t.debit+=l.debit;t.credit+=l.credit;t.lines++;totals.set(k,t);accumulate(actual,l);
    }
    expect(headers,label).toHaveLength(this.journals);expect(totals.size,label).toBe(headers.length);
    for(const h of headers){expect(h.status,label).toBe('posted');const t=totals.get(h.id+'|'+h.currency);expect(t,label).toBeDefined();expect(t!.lines,label).toBeGreaterThanOrEqual(2);expect(t!.debit,label).toBe(t!.credit);expect(t!.debit,label).toBeGreaterThan(0);}
    const sql=await rows<Balance>("SELECT substr(j.posting_date,1,7) AS period,l.currency,l.account_id,SUM(l.debit) AS debit,SUM(l.credit) AS credit FROM journal_lines l JOIN journal_entries j ON j.id=l.entry_id WHERE j.status='posted' GROUP BY substr(j.posting_date,1,7),l.currency,l.account_id");
    expect([...sql].sort((a,b)=>groupKey(a).localeCompare(groupKey(b))),label+' SQL trial balance vs raw lines').toEqual(sorted(actual));
    expect(sorted(actual),label+' expected period/currency/account movements').toEqual(sorted(this.expected));
    const net=(cur:Money,account:string):number=>sql.filter(x=>x.currency===cur&&x.account_id==='la_'+account).reduce((n,x)=>n+x.debit-x.credit,0);
    for(const d of this.invoices){const r=await readInvoiceCredit(ctx('owner'),d.id);expect(r,label).toMatchObject({currency:d.currency,outstanding:d.outstanding});}
    for(const d of this.expenses){const r=await readExpense(ctx('owner'),d.id);expect(r,label).toMatchObject({expense:{currency:d.currency},outstanding:d.outstanding});}
    for(const d of this.payroll){const r=await readPayroll(ctx('owner'),d.id);expect(r,label).toMatchObject({payroll:{currency:d.currency},outstanding:d.outstanding});}
    for(const cur of ['USD','EGP'] as const){
      const sum=(ds:Doc[]):number=>ds.filter(d=>d.currency===cur).reduce((n,d)=>n+d.outstanding,0);
      expect(net(cur,'receivable'),label).toBe(sum(this.invoices));expect(-net(cur,'expense_payable')||0,label).toBe(sum(this.expenses)+this.ad[cur]);expect(-net(cur,'salary_payable')||0,label).toBe(sum(this.payroll));
      expect(sql.filter(x=>x.currency===cur).reduce((n,x)=>n+x.debit-x.credit,0),label).toBe(0);
    }
    const result=await reconcileLedger(ctx('owner'),{limit:100,after:null});expect(result,label).toEqual({issues:[],next_cursor:null});
    for(const view of RECONCILIATION_VIEWS)expect(await rows('SELECT source_type,source_id,issue FROM '+view+' LIMIT 1'),label+' '+view).toEqual([]);
    console.log(JSON.stringify({phase:'I',checkpoint:label,journals:headers.length,lines:lines.length,trial_balance:sorted(actual),receivables:this.invoices.map(d=>({currency:d.currency,outstanding:d.outstanding})),reconciliation_issues:0}));
  }
}
