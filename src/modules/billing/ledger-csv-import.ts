// M47: CSV import for currency conversions (actual rate) and gateway fees. Owner only. A plain template, not a bank-specific format:
//   kind,date,reference,usd_account,egp_account,usd_amount,egp_amount,payment_id,fee_amount
// kind = conversion (needs usd_account, egp_account codes + usd_amount, egp_amount) or gateway_fee (needs payment_id + fee_amount).
// Preview writes nothing. Apply posts one row per request through the same services as the screens; row ids are derived from the reference, so importing the same file twice never doubles a posting.
import type { Ctx } from './service';
import { fields,ledgerAuth } from './ledger-common';
import { isId,invalid,sha256 } from './validation';
import { convertCurrency } from './ledger-fx';
import { recordGatewayFee } from './ledger-treasury';
const HEAD=['kind','date','reference','usd_account','egp_account','usd_amount','egp_amount','payment_id','fee_amount'] as const;
const MAX_ROWS=200,MAX_BYTES=100_000,B32='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export interface CsvRow{line:number;kind:'conversion'|'gateway_fee';date:string;reference:string;usd_account:string;egp_account:string;usd_amount:number|null;egp_amount:number|null;payment_id:string;fee_amount:number|null;problems:string[]}
/** RFC-4180 style split: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text:string):string[][]{
  const rows:string[][]=[];let row:string[]=[],cur='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i]!;
    if(q){if(c==='"'){if(text[i+1]==='"'){cur+='"';i++;}else q=false;}else cur+=c;continue;}
    if(c==='"')q=true;else if(c===','){row.push(cur);cur='';}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cur);cur='';if(row.some(x=>x.trim()!==''))rows.push(row);row=[];}else cur+=c;}
  row.push(cur);if(row.some(x=>x.trim()!==''))rows.push(row);return rows;
}
/** "1,234.50" is not accepted; "1234.5" or "1234.50" only, at most 2 decimals, exact integer math. */
export function minor(text:string):number|null{
  const m=/^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.trim());if(!m)return null;
  const n=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));return Number.isSafeInteger(n)&&n>0?n:null;
}
/** Deterministic ULID-shaped id from a stable key (same file row → same id → replay, never a second posting). */
export async function rowId(key:string):Promise<string>{
  const h=await sha256('csv_import:'+key);let out='';
  for(let i=0;i<26;i++)out+=B32[parseInt(h.slice(i*2,i*2+2),16)%32];
  return '0'+out.slice(1);
}
const realDay=(d:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;const t=new Date(d+'T00:00:00Z').getTime();return !Number.isNaN(t)&&new Date(t).toISOString().slice(0,10)===d;}; // FIN-41: شهر ١٣/٠٠ كان بيرمي RangeError ← 500؛ التاريخ البايبقى مشكلة سطر مش سقوط المعاينة
export function readRows(text:string):CsvRow[]{
  if(typeof text!=='string'||text.length>MAX_BYTES)return invalid('csv too large');
  const all=parseCsv(text.replace(/^\uFEFF/,''));
  if(all.length<2)return invalid('csv needs a header and at least one row');
  if(all[0]!.map(x=>x.trim()).join(',')!==HEAD.join(','))return invalid('csv header must be: '+HEAD.join(','));
  if(all.length-1>MAX_ROWS)return invalid('csv has more than '+MAX_ROWS+' rows');
  const seen=new Set<string>();
  return all.slice(1).map((r,i)=>{
    const c=Object.fromEntries(HEAD.map((h,k)=>[h,(r[k]??'').trim()])) as Record<(typeof HEAD)[number],string>,p:string[]=[];
    const kind=c.kind==='conversion'||c.kind==='gateway_fee'?c.kind:(p.push('kind must be conversion or gateway_fee'),'conversion' as const);
    if(!realDay(c.date))p.push('date must be YYYY-MM-DD');
    if(c.reference.length<3||c.reference.length>100)p.push('reference of 3 to 100 characters required');
    if(seen.has(kind+':'+c.reference))p.push('duplicate reference in file');seen.add(kind+':'+c.reference);
    const ua=minor(c.usd_amount),ea=minor(c.egp_amount),fa=minor(c.fee_amount);
    if(kind==='conversion'){if(!c.usd_account||!c.egp_account)p.push('usd_account and egp_account required');if(ua===null||ea===null)p.push('usd_amount and egp_amount must be positive amounts');if(c.payment_id||c.fee_amount)p.push('payment_id and fee_amount are for gateway_fee rows');}
    else{if(!isId(c.payment_id))p.push('payment_id must be a ULID');if(fa===null)p.push('fee_amount must be a positive amount');if(c.usd_amount||c.egp_amount||c.usd_account||c.egp_account)p.push('conversion columns must be empty on a gateway_fee row');}
    return {line:i+2,kind,date:c.date,reference:c.reference,usd_account:c.usd_account,egp_account:c.egp_account,usd_amount:ua,egp_amount:ea,payment_id:c.payment_id,fee_amount:fa,problems:p};
  });
}
async function accountId(ctx:Ctx,code:string){return (await ctx.db.prepare('SELECT id FROM ledger_accounts WHERE code=?1 AND active=1').bind(code).first<{id:string}>())?.id??null;}
export async function previewCsv(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx,true);const v=fields(input,['csv']),rows=readRows(v.csv as string);
  for(const r of rows)if(r.kind==='conversion'&&r.problems.length===0){
    if(!await accountId(ctx,r.usd_account))r.problems.push('unknown usd_account code');
    if(!await accountId(ctx,r.egp_account))r.problems.push('unknown egp_account code');
  }
  return {rows,valid:rows.filter(r=>r.problems.length===0).length,invalid:rows.filter(r=>r.problems.length>0).length};
}
/** Posts ONE row (by line number) of a fully valid file. The screen calls it row by row so every posting is its own transaction; conversions are replay-safe because the id derives from the reference. */
export async function applyCsvRow(ctx:Ctx,input:unknown){
  const v=fields(input,['csv','line']),line=v.line;
  if(typeof line!=='number'||!Number.isInteger(line)||line<1)return invalid('line number required');
  const pre=await previewCsv(ctx,{csv:v.csv});
  if(pre.invalid>0)return invalid('fix the invalid rows first; nothing was posted');
  const r=pre.rows.find(x=>x.line===line);
  if(!r)return invalid('line not found');
  // FIN-42: إعادة تطبيق نفس السطر مابتكررش القيد، فمينفعش الرد يقول «posted» تاني — بنقول «already_applied».
  const convId=await rowId('conversion:'+r.reference),srcType=r.kind==='conversion'?'fx_conversion':'gateway_fee',srcId=r.kind==='conversion'?convId:r.payment_id;
  const already=!!await ctx.db.prepare('SELECT 1 FROM journal_entries WHERE source_type=?1 AND source_id=?2 LIMIT 1').bind(srcType,srcId).first();
  if(r.kind==='conversion')await convertCurrency(ctx,{conversion_id:convId,usd_account_id:await accountId(ctx,r.usd_account),egp_account_id:await accountId(ctx,r.egp_account),usd_amount:r.usd_amount,egp_amount:r.egp_amount,posting_date:r.date});
  else await recordGatewayFee(ctx,{payment_id:r.payment_id,amount:r.fee_amount});
  return {line:r.line,reference:r.reference,status:already?'already_applied':'posted'};
}
