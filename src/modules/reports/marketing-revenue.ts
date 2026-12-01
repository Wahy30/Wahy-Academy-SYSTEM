// QA-I31 (ruling relayed by the parent): aggregate-only revenue view for marketing (and owner/admin).
// Revenue = payments minus refunds, dated by paid_at in Cairo time. USD and EGP stay separate; the effective EGP rate is shown next to EGP rows.
// The response never carries a family, invoice or payment identifier or a per-family amount. Any month or campaign with fewer than 20 paying
// families returns small_sample with no amount; when exactly one campaign of a currency is hidden, the next smallest is hidden too so the hidden
// one cannot be recovered by subtracting from the month total.
import { ApiError } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import { CAIRO_TZ,zonedToUtc } from '../../shared/time';
import { getUserRef } from '../core/queries';
import { firstTouchCte } from './acquisition';
import { monthParam,type Ctx } from './service';
import { effectiveRate } from '../billing/ratio-currency';
import { smallSampleK } from './small-sample';
export const MIN_FAMILIES=20; // default; the live threshold comes from settings (floor 10), see small-sample.ts
export interface RevenueRow{level:'month'|'campaign';campaign_id:string|null;currency:'USD'|'EGP';paying_families:number|null;small_sample:boolean;net_minor:number|null;egp_rate:{rate_scaled:number;effective_date:string}|null}
const SQL=firstTouchCte()+`,pay AS (SELECT r.family_id AS root,p.currency,p.kind,p.amount,COALESCE(t.campaign_id,'unattributed') AS campaign FROM payments p JOIN family_roots r ON r.id=p.family_id LEFT JOIN first_touch t ON t.family_id=r.family_id WHERE p.deleted_at IS NULL AND p.paid_at>=?1 AND p.paid_at<?2)
SELECT 'month' AS level,NULL AS campaign_id,currency,COUNT(DISTINCT CASE WHEN kind='payment' THEN root END) AS families,SUM(CASE kind WHEN 'payment' THEN amount ELSE -amount END) AS net FROM pay GROUP BY currency
UNION ALL SELECT 'campaign',campaign,currency,COUNT(DISTINCT CASE WHEN kind='payment' THEN root END),SUM(CASE kind WHEN 'payment' THEN amount ELSE -amount END) FROM pay GROUP BY campaign,currency ORDER BY 1,3,2 LIMIT 501`;
export async function requireReportsReader(ctx:Ctx){
  const a=ctx.auth,p=a.principal;
  if(a.permission!=='reports.read'||p.kind!=='user'||!['owner','admin','marketing'].includes(p.role)||!scopeFor(p.role,'reports.read'))throw new ApiError('forbidden','التقرير غير متاح لهذا الدور');
  const u=await getUserRef(ctx.db,p.userId);
  if(!u?.active||u.role!==p.role)throw new ApiError('forbidden','التقرير غير متاح لهذا الدور');
}
export async function marketingRevenue(ctx:Ctx,q:Record<string,string[]|undefined>){
  await requireReportsReader(ctx);
  const k=await smallSampleK(ctx.db);
  const month=monthParam(q),[y,m]=month.split('-').map(Number),next=m===12?`${y!+1}-01`:`${y}-${String(m!+1).padStart(2,'0')}`;
  const start=zonedToUtc(month+'-01','00:00',CAIRO_TZ).toISOString(),end=zonedToUtc(next+'-01','00:00',CAIRO_TZ).toISOString();
  const raw=(await ctx.db.prepare(SQL).bind(start,end).all<{level:'month'|'campaign';campaign_id:string|null;currency:'USD'|'EGP';families:number;net:number}>()).results;
  if(raw.length>500)throw new ApiError('conflict','النتيجة كبيرة');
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
