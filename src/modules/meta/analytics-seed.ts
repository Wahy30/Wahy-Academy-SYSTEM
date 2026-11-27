import type { Env } from '../../worker/env';
import type { Ctx } from './service';
import { ulid } from '../../shared/ulid';
import { analyticsActor,fields,month,conflict } from './analytics-validation';
import { CATALOG,FIXTURE,DIM_FIELDS,ACADEMY_FIELDS,fixtureAcademy,matchesDimension,matchesAcademy,type StoredDimension,type StoredAcademy } from './analytics-fixtures';
// Local seed of known synthetic aggregates only; never writes ad_spend_daily.
export async function seedAdAnalytics(env:Pick<Env,'APP_ENV'|'DB'>,ctx:Ctx,input:unknown){
 await analyticsActor(env,ctx,true);const m=month(fields(input,['month']).month),at=ctx.now.toISOString();
 const [dr,ar]=await ctx.db.batch([
  ctx.db.prepare('SELECT id,'+DIM_FIELDS.join(',')+',deleted_at FROM ad_analytics_dimensions WHERE analytics_fixture_key=?1').bind(FIXTURE),
  ctx.db.prepare('SELECT id,analytics_dimension_id,analytics_fixture_key,analytics_month,analytics_currency,'+ACADEMY_FIELDS.join(',')+',deleted_at FROM ad_analytics_fixture_monthly WHERE analytics_fixture_key=?1 AND analytics_month=?2').bind(FIXTURE,m),
 ]);
 const dimensions=(dr?.results??[]) as unknown as StoredDimension[],academies=(ar?.results??[]) as unknown as StoredAcademy[];
 if(dimensions.length>CATALOG.length||academies.length>CATALOG.length||dimensions.some(r=>!CATALOG.some(d=>matchesDimension(r,d)))||academies.some(r=>!dimensions.some(d=>matchesAcademy(r,d,m))))return conflict('fictional analytics fixture changed');
 let inserted=0;
 // Guard all observed fixture sets before inserts; concurrent changes cause conflict rather than duplicated audits.
 const guard=(table:string,cols:readonly string[],rows:readonly object[],period:boolean)=>{
  const sorted=[...rows].sort((a,b)=>String((a as {id:string}).id).localeCompare(String((b as {id:string}).id)));
  const values=sorted.map(r=>cols.map(k=>(r as Record<string,unknown>)[k]));
  const where='analytics_fixture_key=?1'+(period?' AND analytics_month=?2':'');
  const token=period?'?3':'?2';
  ctx.tx.assert('SELECT 1 WHERE (SELECT json_group_array(json_array('+cols.join(',')+')) FROM (SELECT '+cols.join(',')+' FROM '+table+' WHERE '+where+' ORDER BY id))='+token,[FIXTURE,...(period?[m]:[]),JSON.stringify(values)]);
 };
 guard('ad_analytics_dimensions',['id',...DIM_FIELDS,'deleted_at'],dimensions,false);
 guard('ad_analytics_fixture_monthly',['id','analytics_dimension_id','analytics_fixture_key','analytics_month','analytics_currency',...ACADEMY_FIELDS,'deleted_at'],academies,true);
 for(const d of CATALOG){
  let stored=dimensions.find(r=>matchesDimension(r,d));
  if(!stored){stored={...d,id:ulid(),deleted_at:null};const id=stored.id,cols=['id',...DIM_FIELDS,'created_at','created_by','updated_at'],args=[id,...DIM_FIELDS.map(k=>d[k]),at,ctx.tx.actor,at];
   ctx.tx.run('INSERT INTO ad_analytics_dimensions('+cols.join(',')+') VALUES('+args.map((_,i)=>'?'+(i+1)).join(',')+')',args,{entity:'ad_analytics_dimensions',entityId:id,action:'seed_fixture',after:{count:1}});inserted++;
  }
  if(!academies.some(r=>matchesAcademy(r,stored!,m))){
   const id=ulid(),v=fixtureAcademy(d,m),cols=['id','analytics_dimension_id','analytics_fixture_key','analytics_month','analytics_currency',...ACADEMY_FIELDS,'created_at','created_by','updated_at'],args=[id,stored.id,FIXTURE,m,d.analytics_currency,...ACADEMY_FIELDS.map(k=>v[k]),at,ctx.tx.actor,at];
   ctx.tx.run('INSERT INTO ad_analytics_fixture_monthly('+cols.join(',')+') VALUES('+args.map((_,i)=>'?'+(i+1)).join(',')+')',args,{entity:'ad_analytics_fixture_monthly',entityId:id,action:'seed_fixture',after:{count:1}});inserted++;
  }
 }
 if(inserted)await ctx.tx.commit();return {inserted,fixture:FIXTURE,month:m};
}
