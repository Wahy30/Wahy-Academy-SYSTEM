// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Simplified DD-O3: an explicit month attestation, not proof of daily coverage or a financial period lock.
// Supersedes CAC_LTV_DECISIONS.md:20–27 (7e9d3b66) for this pilot: no day evidence or 72h delay.
// Count + total cannot detect equal-total edits, count-only metric edits or a change followed by restoration.
import { ApiError } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import { ACTIVE_USER_WITH_ROLE_SQL,getUserRef } from '../core/queries';
import { cairoToday,isIsoDate } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import type { Ctx } from './service';

type Account='usd'|'egp';
type SealState='sealed_current'|'sealed_stale'|'unsealed';
export interface MonthSealFacts{row_count:number;spend_total_minor:number;revision:number|null;sealed_count:number|null;sealed_total:number|null}
const TABLE='acquisition_spend_month_seals';
const fail=()=>new ApiError('validation','invalid spend account or Cairo month');
const conflict=()=>new ApiError('conflict','spend seal changed or amount outside range');
function validate(account:unknown,month:unknown):asserts account is Account{
  if((account!=='usd'&&account!=='egp')||typeof month!=='string'||!/^\d{4}-\d{2}$/.test(month)||month<'0100-01'||month>='9999-12'||!isIsoDate(month+'-01'))throw fail();
}
function checked(n:number){if(!Number.isSafeInteger(n)||n<0)throw conflict();return n;}
export function monthSealStatement(db:D1Database,account:Account,month:string){
  validate(account,month);
  return db.prepare(`WITH live AS (SELECT COUNT(*) AS row_count,COALESCE(SUM(spend),0) AS spend_total_minor FROM ad_spend_daily WHERE account=?1 AND date>=?2||'-01' AND date<date(?2||'-01','+1 month') AND deleted_at IS NULL),
    latest AS (SELECT revision,row_count,spend_total_minor FROM ${TABLE} WHERE account=?1 AND month=?2 ORDER BY revision DESC LIMIT 1)
    SELECT live.*,latest.revision,latest.row_count AS sealed_count,latest.spend_total_minor AS sealed_total FROM live LEFT JOIN latest ON 1=1`).bind(account,month);
}
export function sealState(f:MonthSealFacts):SealState{
  checked(f.row_count);checked(f.spend_total_minor);
  return f.revision===null?'unsealed':f.row_count===f.sealed_count&&f.spend_total_minor===f.sealed_total?'sealed_current':'sealed_stale';
}
async function facts(db:D1Database,account:Account,month:string){
  try{const row=await monthSealStatement(db,account,month).first<MonthSealFacts>();if(!row)throw conflict();sealState(row);return row;}
  catch(e){if(/integer overflow/i.test(String(e)))throw conflict();throw e;}
}
export async function monthSealState(db:D1Database,account:Account,month:string):Promise<SealState>{return sealState(await facts(db,account,month));}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Service-only writer: a human explicitly attests the closed month; no new route or grant.
export async function sealMonth(ctx:Ctx&{tx:Tx;now:Date},account:Account,month:string){
  const p=ctx.auth.principal;
  if(ctx.auth.permission!=='reports.read'||ctx.auth.scope!=='all'||p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||ctx.tx.actor!=='user:'+p.userId)throw new ApiError('forbidden','للإدارة والمالك فقط');
  const user=await getUserRef(ctx.db,p.userId);
  if(!user?.active||user.role!==p.role)throw new ApiError('forbidden','للإدارة والمالك فقط');
  if(ctx.tx.pending!==0)throw conflict();
  validate(account,month);
  if(month>=cairoToday(ctx.now).slice(0,7))throw new ApiError('validation','Cairo month must be complete');
  const f=await facts(ctx.db,account,month),revision=checked((f.revision??0)+1),id=ulid(),currency=account==='usd'?'USD':'EGP',sealed_at=ctx.now.toISOString();
  const row={id,account,currency,month,revision,row_count:f.row_count,spend_total_minor:f.spend_total_minor,sealed_by_user_id:p.userId,sealed_at};
  ctx.tx.assert(ACTIVE_USER_WITH_ROLE_SQL,[p.userId,p.role]);
  ctx.tx.run('INSERT INTO acquisition_spend_month_seals(id,account,currency,month,revision,row_count,spend_total_minor,sealed_by_user_id,sealed_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)',
    [id,account,currency,month,revision,f.row_count,f.spend_total_minor,p.userId,sealed_at],{entity:TABLE,entityId:id,action:'seal',after:row});
  try{await ctx.tx.commit();}catch(e){if(/acquisition_spend_seal_conflict|UNIQUE constraint failed: acquisition_spend_month_seals|integer overflow/i.test(String(e)))throw conflict();throw e;}
  return row;
}
