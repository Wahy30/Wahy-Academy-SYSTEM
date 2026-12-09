// QA-I31: aggregate-only revenue view for marketing (and owner/admin).
// Revenue = payments minus refunds, dated by paid_at in Cairo time. USD and EGP stay separate; the effective EGP rate is shown next to EGP rows.
// The response never carries a family, invoice or payment identifier or a per-family amount. Any month or campaign with fewer than 20 paying
// families returns small_sample with no amount; when exactly one campaign of a currency is hidden, the next smallest is hidden too so the hidden
// one cannot be recovered by subtracting from the month total.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { effectiveScope } from '../../contracts/effective-grants';
import { CAIRO_TZ,zonedToUtc } from '../../shared/time';
import { getUserRef } from '../core/queries';
import { firstTouchCte } from './acquisition';
import { monthParam,type Ctx } from './service';
import { effectiveRate } from '../billing/ratio-currency';
import { cashCorrectedExists,POSTED_NOW } from './cash-corrected';
import { smallSampleK } from './small-sample';
export const MIN_FAMILIES=20; // default; the live threshold comes from settings (floor 10), see small-sample.ts
export interface RevenueRow{level:'month'|'campaign';campaign_id:string|null;currency:'USD'|'EGP';paying_families:number|null;small_sample:boolean;net_minor:number|null;egp_rate:{rate_scaled:number;effective_date:string}|null}
// Net = payments minus refunds. Service-recorded refunds live in the refunds table (never as payments kind='refund') and are
// attributed through the original payment's family; payments kind='refund' is the legacy mirror and is subtracted too.
// D1 rejects wide compound SELECTs, so payments, refunds and legacy refunds are three small statements merged below.
const SRC="SELECT r.family_id AS root,XX.currency,XX.amount,COALESCE(t.campaign_id,'unattributed') AS campaign FROM ";
// مراجعة cxn39: إيصال اتصحح نقدًا (cash_correction منشور بإيصاله) مبيتعدّش إيراد ولا أسرة دافعة — نفس شرط payment-facts.ts. to_credit بيحتفظ بالنقد فمبيتشالش.
const CASH_CORRECTED=" AND NOT "+cashCorrectedExists(POSTED_NOW);
const PAY_SRC="payments p JOIN family_roots r ON r.id=p.family_id LEFT JOIN first_touch t ON t.family_id=r.family_id WHERE p.deleted_at IS NULL AND p.kind='payment' AND p.paid_at>=?1 AND p.paid_at<?2"+CASH_CORRECTED;
const REF_SRC="refunds rf JOIN payments p ON p.id=rf.payment_id JOIN family_roots r ON r.id=p.family_id LEFT JOIN first_touch t ON t.family_id=r.family_id WHERE rf.created_at>=?1 AND rf.created_at<?2";
const UNDO_SRC="refunds rf JOIN refund_cancellation_receipts rc ON rc.refund_id=rf.id JOIN payments p ON p.id=rf.payment_id JOIN family_roots r ON r.id=p.family_id LEFT JOIN first_touch t ON t.family_id=r.family_id WHERE rc.completed_at>=?1 AND rc.completed_at<?2 AND (rf.credit_lot_id IS NULL OR EXISTS(SELECT 1 FROM credit_lot_restores z WHERE z.refund_id=rf.id))";
const LEGACY_SRC="payments p JOIN family_roots r ON r.id=p.family_id LEFT JOIN first_touch t ON t.family_id=r.family_id WHERE p.deleted_at IS NULL AND p.kind='refund' AND p.paid_at>=?1 AND p.paid_at<?2";
const q=(src:string,alias:string,families:boolean)=>firstTouchCte()+`,src AS (${SRC.replaceAll('XX',alias)}${src})
SELECT 'month' AS level,NULL AS campaign_id,currency,${families?'COUNT(DISTINCT root)':'0'} AS families,SUM(amount) AS net FROM src GROUP BY currency
UNION ALL SELECT 'campaign',campaign,currency,${families?'COUNT(DISTINCT root)':'0'},SUM(amount) FROM src GROUP BY campaign,currency ORDER BY 1,3,2 LIMIT 501`;
export const SQL_PAY=q(PAY_SRC,'p',true),SQL_REF=q(REF_SRC,'rf',false),SQL_UNDO=q(UNDO_SRC,'rf',false),SQL_LEGACY=q(LEGACY_SRC,'p',false);
export async function requireReportsReader(ctx:Ctx){
  const a=ctx.auth,p=a.principal;
  if(a.permission!=='reports.read'||p.kind!=='user'||!['owner','admin','marketing'].includes(p.role)||effectiveScope(p,'reports.read')!=='all')throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
  const u=await getUserRef(ctx.db,p.userId);
  if(!u?.active||u.role!==p.role)throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
}
export async function marketingRevenue(ctx:Ctx,q:Record<string,string[]|undefined>){
  await requireReportsReader(ctx);
  const k=await smallSampleK(ctx.db);
  const month=monthParam(q),[y,m]=month.split('-').map(Number),next=m===12?`${y!+1}-01`:`${y}-${String(m!+1).padStart(2,'0')}`;
  const start=zonedToUtc(month+'-01','00:00',CAIRO_TZ).toISOString(),end=zonedToUtc(next+'-01','00:00',CAIRO_TZ).toISOString();
  type Row={level:'month'|'campaign';campaign_id:string|null;currency:'USD'|'EGP';families:number;net:number};
  const [pay,ref,undo,legacy]=(await ctx.db.batch([ctx.db.prepare(SQL_PAY).bind(start,end),ctx.db.prepare(SQL_REF).bind(start,end),ctx.db.prepare(SQL_UNDO).bind(start,end),ctx.db.prepare(SQL_LEGACY).bind(start,end)])).map((r)=>r.results as Row[]);
  if(pay.length>500||pay.length+ref.length+undo.length+legacy.length>1500)throw new ApiError('conflict', REASON_TEXT.result_too_large, 'result_too_large');
  const merged=new Map<string,Row>(),mkey=(r:Row)=>r.level+'|'+(r.campaign_id??'')+'|'+r.currency;
  for(const r of pay)merged.set(mkey(r),r);
  for(const r of [...ref,...legacy]){const k2=mkey(r),m=merged.get(k2);if(m)m.net-=r.net;else merged.set(k2,{...r,families:0,net:-r.net});}
  for(const r of undo){const k2=mkey(r),m=merged.get(k2);if(m)m.net+=r.net;else merged.set(k2,{...r,families:0,net:r.net});}
  const raw=[...merged.values()];
  const hide=new Set<string>(),key=(r:{level:string;campaign_id:string|null;currency:string})=>r.level+'|'+(r.campaign_id??'')+'|'+r.currency;
  for(const r of raw)if(r.families<k)hide.add(key(r));
  for(const cur of ['USD','EGP']){
    const camps=raw.filter(r=>r.level==='campaign'&&r.currency===cur),hidden=camps.filter(r=>hide.has(key(r)));
    if(hidden.length===1){const next=camps.filter(r=>!hide.has(key(r))).sort((a,b)=>a.families-b.families)[0];if(next)hide.add(key(next));}
  }
  const rate=raw.some(r=>r.currency==='EGP')?await effectiveRate(ctx.db,end.slice(0,10)):null;
  const rows:RevenueRow[]=raw.map(r=>{const h=hide.has(key(r));return {level:r.level,campaign_id:r.campaign_id,currency:r.currency,paying_families:h?null:r.families,small_sample:h,net_minor:h?null:r.net,egp_rate:r.currency==='EGP'&&rate?{rate_scaled:rate.rate_scaled,effective_date:rate.effective_date}:null};});
  return {month,timezone:CAIRO_TZ,min_families:k,rows,note:'net = payments minus refunds by paid_at (Cairo); USD and EGP are never summed'};
}
