// M44: FX source settings. Owner only, audited. The source list is fixed in code (fx-rate-sources.ts); only on/off is stored. Test connection is one live fetch and writes nothing.
import type { Ctx } from './service';
import { fields,ledgerAuth,ledgerReadAuth,guardActor } from './ledger-common';
import { invalid,conflict } from './validation';
import { FX_SOURCES } from './fx-rate-sources';
import { fetchOne } from '../../integrations/fx-rates';
import { cairoToday } from '../../shared/time';
interface Row{code:string;enabled:number;updated_at:string;updated_by:string}
const known=(v:unknown)=>typeof v==='string'&&FX_SOURCES.some(s=>s.code===v)?v:invalid('unknown rate source');
/** The fixed list with each source's on/off state, plus the newest automatic rate facts. Owner or admin read. */
export async function listFxSources(ctx:Ctx){
  await ledgerReadAuth(ctx);
  const rows=(await ctx.db.prepare('SELECT code,enabled,updated_at,updated_by FROM fx_source_settings').all<Row>()).results,by=new Map(rows.map(r=>[r.code,r]));
  const last=await ctx.db.prepare("SELECT effective_date,rate_scaled,status,source FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND status<>'held' ORDER BY effective_date DESC,id DESC LIMIT 1").first();
  return {sources:FX_SOURCES.map(s=>{const r=by.get(s.code);return {code:s.code,label:s.label,url:s.url,attribution:s.attribution??null,enabled:r?r.enabled===1:false,updated_at:r?.updated_at??null,updated_by:r?.updated_by??null};}),last_rate:last??null};
}
export async function setFxSourceEnabled(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx,true),v=fields(input,['code','enabled','expected_updated_at']),code=known(v.code);
  if(typeof v.enabled!=='boolean')return invalid('enabled must be boolean');
  const old=await ctx.db.prepare('SELECT code,enabled,updated_at,updated_by FROM fx_source_settings WHERE code=?1').bind(code).first<Row>();
  if(!old||old.updated_at!==v.expected_updated_at)return conflict('rate source changed');
  if((old.enabled===1)===v.enabled)return {code,enabled:v.enabled};
  if(!v.enabled&&((await ctx.db.prepare('SELECT COUNT(*) AS n FROM fx_source_settings WHERE enabled=1 AND code<>?1').bind(code).first<{n:number}>())?.n??0)<2)return conflict('at least two rate sources must stay enabled');
  guardActor(ctx,actor);ctx.tx.assert('SELECT 1 FROM fx_source_settings WHERE code=?1 AND updated_at=?2 AND enabled=?3',[code,old.updated_at,old.enabled], 'fx_settings_changed');
  const at=ctx.now.toISOString();
  ctx.tx.run('UPDATE fx_source_settings SET enabled=?2,updated_at=?3,updated_by=?4 WHERE code=?1',[code,v.enabled?1:0,at,ctx.tx.actor],{entity:'fx_source_settings',entityId:code,action:'update',before:{enabled:old.enabled===1},after:{enabled:v.enabled}});
  try{await ctx.tx.commit();}catch(e){if(/fx_sources_minimum/.test(String(e)))return conflict('at least two rate sources must stay enabled');throw e;}
  return {code,enabled:v.enabled};
}
/** One live fetch of one fixed source from the Worker. No DB write. */
export async function testFxSource(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx,true);const v=fields(input,['code']),code=known(v.code),s=FX_SOURCES.find(x=>x.code===code)!;
  const r=await fetchOne(s,cairoToday(ctx.now));return {code,ok:r.ok,rate_scaled:r.rate_scaled,error:r.error??null};
}
export async function enabledFxCodes(db:D1Database):Promise<string[]>{
  return (await db.prepare('SELECT code FROM fx_source_settings WHERE enabled=1').all<{code:string}>()).results.map(r=>r.code);
}
