// Partial Task 12, manual/CSV and fake-only daily pull, UNREVIEWED.
import { ApiError, type Authorization } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { Tx, HandlerTx } from '../../contracts/module';
import { isIsoDate } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { ASSERT_PLAN, listRows, lookup, type Lookup } from './queries';
import { conflict, FIELDS, invalid, MAX_CSV_ROWS, MAX_PAGE_SIZE, MAX_RANGE_DAYS, type InputRow, type Spend } from './validation';
export interface Ctx { db: D1Database; tx: Tx; auth: Authorization; now: Date }
export function requireScope(auth: Authorization, permission: 'adSpend.read'|'adSpend.manage') {
  if(auth.permission!==permission || auth.scope!=='all') throw new ApiError('forbidden',REASON_TEXT.not_permitted,'not_permitted', undefined, { detail: 'ad spend scope is not supported' });
}
const key = (r: Spend) => JSON.stringify([r.date,r.account,r.campaign_id,r.adset_id,r.ad_id]);
const equal = (a: Spend,b: Spend) => FIELDS.every(k=>a[k]===b[k]);
// Mixed aggregate/detail policy unconfirmed, owner to confirm; never allow overlapping parent totals.
const overlaps = (a: Spend,b: Spend) => a.date===b.date && a.account===b.account && key(a)!==key(b)
  && (['campaign_id','adset_id','ad_id'] as const).every(k=>!a[k] || !b[k] || a[k]===b[k]);
interface Group { value: Spend; rows: number[] }
function groupRows(rows: InputRow[]): Group[] {
  if(!rows.length || rows.length>MAX_CSV_ROWS) return invalid('invalid row count', 'value_out_of_range');
  const groups=new Map<string,Group>(), bad:number[]=[];
  for(const r of rows) {
    const k=key(r.value), prior=groups.get(k);
    if(prior) { prior.rows.push(r.row); if(!equal(prior.value,r.value)) bad.push(...prior.rows); }
    else groups.set(k,{value:r.value,rows:[r.row]});
  }
  const out=[...groups.values()];
  for(let i=0;i<out.length;i++) for(let j=i+1;j<out.length;j++) if(overlaps(out[i]!.value,out[j]!.value)) bad.push(...out[i]!.rows,...out[j]!.rows);
  if(bad.length) {
    // Include all occurrences of a conflicting natural key.
    const set=new Set(bad);
    return conflict(out.filter(g=>g.rows.some(r=>set.has(r))).flatMap(g=>g.rows));
  }
  return out;
}
function conflicts(groups: Group[], state: Lookup[]) {
  const bad=state.filter(s=>s.overlap || (s.id!==null && !s.same)).flatMap(s=>groups[s.idx]!.rows);
  if(bad.length) conflict(bad);
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Shared write plan: request callers enforce RBAC; the internal job uses its runtime-owned Tx.
export async function stageIngest(ctx: { db: D1Database; tx: HandlerTx; now: Date }, rows: InputRow[]) {
  const groups=groupRows(rows), values=groups.map(g=>g.value);
  const state=await lookup(ctx.db,values);
  conflicts(groups,state);
  const missing=state.filter(s=>s.id===null);
  const byIndex=new Map(state.map(s=>[s.idx,s]));
  ctx.tx.assert(ASSERT_PLAN,[JSON.stringify(values.map((v,i)=>({...v,expected_id:byIndex.get(i)!.id})))]);
  const at=ctx.now.toISOString();
  for(const s of missing) {
    const value=values[s.idx]!, id=ulid();
    const params=[id,...FIELDS.map(k=>value[k]),at,ctx.tx.actor];
    ctx.tx.run(`INSERT INTO ad_spend_daily (id,${FIELDS.join(',')},created_at,updated_at,created_by) VALUES (${params.slice(0,-1).map((_,i)=>'?'+(i+1)).join(',')},?${params.length-1},?${params.length})`,
      params,{entity:'ad_spend_daily',entityId:id,action:'create',after:value});
  }
  return { groups, values, missing, byIndex };
}
export async function ingest(ctx: Ctx, rows: InputRow[]) {
  requireScope(ctx.auth,'adSpend.manage');
  const { groups, values, missing, byIndex }=await stageIngest(ctx,rows);
  if(!missing.length) return { inserted:0, skipped:rows.length };
  try { await ctx.tx.commit(); }
  catch(e) {
    if(!(e instanceof ApiError && e.code==='conflict') && !/UNIQUE constraint failed: ad_spend_daily|ad_spend_overlap/i.test(String(e))) throw e;
    // Batch rolled back. A simultaneous identical import may already have won; never write again here.
    const latest=await lookup(ctx.db,values);
    conflicts(groups,latest);
    if(latest.every(s=>s.same && !s.overlap)) return { inserted:0, skipped:rows.length };
    const changed=latest.filter(s=>s.id!==byIndex.get(s.idx)!.id || s.id===null).flatMap(s=>groups[s.idx]!.rows);
    const retryRows=[...new Set(changed)].sort((a,b)=>a-b);
    // قرار المالك 6 ديسمبر: أرقام الصفوف حقل مستقل (rows) والشاشة ترسمها، مش نص جوه الرسالة.
    throw new ApiError('conflict', REASON_TEXT.concurrent_import_retry, 'concurrent_import_retry', undefined, { detail: 'concurrent import; retry rows: '+retryRows.join(', ') }, retryRows);
  }
  return { inserted:missing.length, skipped:rows.length-missing.length };
}
export async function list(ctx: Ctx,q: Record<string,string[]|undefined>) {
  requireScope(ctx.auth,'adSpend.read');
  if(Object.keys(q).some(k=>!['from','to','account','limit','cursor'].includes(k) || q[k]?.length!==1)) return invalid('invalid query parameters', 'query_param_unsupported');
  const from=q.from?.[0], to=q.to?.[0];
  if(!isIsoDate(from) || !isIsoDate(to)) return invalid('from/to must be valid Cairo dates', 'field_invalid_format');
  const days=(Date.parse(to)-Date.parse(from))/86400000;
  if(days<=0 || days>MAX_RANGE_DAYS) return invalid('range must be 1–31 calendar days, to exclusive', 'value_out_of_range');
  const account=q.account?.[0]??null;
  if(account!==null && account!=='usd' && account!=='egp') return invalid('invalid account', 'field_invalid_format');
  const raw=q.limit?.[0]??'50', limit=Number(raw);
  if(!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(limit) || limit>MAX_PAGE_SIZE) return invalid('invalid page size', 'value_out_of_range');
  const cursor=q.cursor?.[0];
  let afterDate=from,afterId='';
  if(cursor!==undefined) {
    const match=/^(\d{4}-\d{2}-\d{2}):([0-9A-HJKMNP-TV-Z]{26})$/.exec(cursor);
    if(!match || !isIsoDate(match[1]) || match[1]<from || match[1]>=to) return invalid('invalid cursor', 'field_invalid_format');
    afterDate=match[1]; afterId=match[2]!;
  }
  const rows=await listRows(ctx.db,from,to,account,afterDate,afterId,limit+1), page=rows.slice(0,limit), last=page[page.length-1];
  return { from,to,to_exclusive:true,timezone:'Africa/Cairo',rows:page,next_cursor:rows.length>limit && last ? last.date+':'+last.id : null };
}
