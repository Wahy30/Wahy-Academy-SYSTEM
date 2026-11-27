// Isolated scratch DDL only. Never drop or change any installed application object.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import { base,sql,run,type Row } from './support/reports-mutation-oracles';
const inventory:readonly [string,number,number][]=[
 ['progress_report_versions',2,2],['progress_reports',1,7],['referral_asks',0,3],['referral_contact_preferences',0,2],['testimonial_consents',0,4],['audience_contact_preferences',0,3],['segments',0,0],['ad_analytics_dimensions',2,0],['ad_analytics_fixture_monthly',1,1],['assistant_draft_history',1,2],['assistant_weekly_fixtures',1,0],['assistant_weekly_release_ledger',1,1],['assistant_weekly_summary_history',1,3],['assistant_priority_history',1,2],['family_reschedule_warnings',0,2],['family_absence_warnings',0,2],['family_satisfaction_followups',1,2]
];
function pieces(ddl:string){
 const result:string[]=[];let depth=0,quote=false,start=ddl.indexOf('(')+1;
 for(let i=start;i<ddl.length;i++){const c=ddl[i];if(c==="'"){if(quote&&ddl[i+1]==="'"){i++;continue;}quote=!quote;}else if(!quote){if(c==='(')depth++;else if(c===')'){if(depth===0){result.push(ddl.slice(start,i).trim());return result;}depth--;}else if(c===','&&depth===0){result.push(ddl.slice(start,i).trim());start=i+1;}}}throw Error('unbalanced table definition');
}
const cols=(s:string)=>s.split(',').map(x=>x.trim());
const fields=(r:Row)=>Object.keys(r).map(k=>k+' TEXT').join(',');
const insert=(table:string,r:Row)=>env.DB.prepare('INSERT INTO '+table+'('+Object.keys(r).join(',')+') VALUES('+Object.keys(r).map(()=>'?').join(',')+')').bind(...Object.values(r)).run();
const t='reports_mutation_unique_copy',parent='reports_mutation_fk_parent',child='reports_mutation_fk_child',idx='reports_mutation_index_copy';
async function uniqueCopy(row:Row,key:string|null,where:string|null,blocked:boolean,index=false){
 await run('CREATE TABLE '+t+'('+fields(row)+(key&&!index?', UNIQUE('+key+')':'')+')');
 try{if(key&&index)await run('CREATE UNIQUE INDEX '+idx+' ON '+t+'('+key+')'+(where?' WHERE '+where:''));
  await insert(t,row);if(blocked)await expect(insert(t,row)).rejects.toThrow(/UNIQUE constraint failed/i);else await insert(t,row);
  const result=await env.DB.prepare('SELECT COUNT(*) n FROM '+t).first<{n:number}>();expect(result?.n).toBe(blocked?1:2);
 }finally{await run('DROP TABLE '+t);}
}
async function fkCopy(local:string[],remote:string[],withFk:boolean){
 const p=Object.fromEntries(remote.map((c,i)=>[c,'demo_'+i])),good=Object.fromEntries(local.map((c,i)=>[c,'demo_'+i]));
 await run('CREATE TABLE '+parent+'('+fields(p)+', UNIQUE('+remote.join(',')+'))');
 try{await run('CREATE TABLE '+child+'('+fields(good)+(withFk?', FOREIGN KEY('+local.join(',')+') REFERENCES '+parent+'('+remote.join(',')+')':'')+')');
  try{await insert(parent,p);await insert(child,good);
   for(const c of local){const bad={...good,[c]:'demo_missing'};if(withFk)await expect(insert(child,bad)).rejects.toThrow(/FOREIGN KEY constraint failed/i);else await insert(child,bad);}
   const result=await env.DB.prepare('SELECT COUNT(*) n FROM '+child).first<{n:number}>();expect(result?.n).toBe(withFk?1:1+local.length);
  }finally{await run('DROP TABLE '+child);}
 }finally{await run('DROP TABLE '+parent);}
}
for(const [table,u,f] of inventory){
 it('RM-U '+table+' table UNIQUE declarations',async()=>{
  const keys=pieces(await sql(table)).flatMap(p=>{const group=p.match(/^UNIQUE\s*\(([^)]+)\)/i);if(group)return [group[1]!];return /\bUNIQUE\b/i.test(p)?[p.split(/\s+/)[0]!]:[];});
  expect(keys).toHaveLength(u);
  for(const key of keys){const row=Object.fromEntries(cols(key).map((c,i)=>[c,'demo_'+i]));await uniqueCopy(row,key,null,true);await uniqueCopy(row,null,null,false);await uniqueCopy(row,key,null,true);}
 },120000);
 it('RM-F '+table+' foreign key declarations',async()=>{
  const refs=pieces(await sql(table)).flatMap(p=>{const m=p.match(/\bREFERENCES\s+(\w+)\s*\(([^)]+)\)/i);if(!m)return [];const group=p.match(/^FOREIGN KEY\s*\(([^)]+)\)/i);return [{local:cols(group?group[1]!:p.split(/\s+/)[0]!),remote:cols(m[2]!)}];});
  expect(refs).toHaveLength(f);
  for(const ref of refs){expect(ref.local).toHaveLength(ref.remote.length);await fkCopy(ref.local,ref.remote,true);await fkCopy(ref.local,ref.remote,false);await fkCopy(ref.local,ref.remote,true);}
 },120000);
}
const indexes:readonly [string,string,Row,Row[]][]=[
 ['idx_referral_asks_open','referral_asks',{},[{status:'closed'},{deleted_at:'2026-11-16T12:00:00.000Z'}]],
 ['idx_referral_asks_report','referral_asks',{referral_trigger_ref_id:'demo_report',referral_report_version:1},[{referral_trigger_ref_id:null}]],
 ['idx_referral_preferences_current','referral_contact_preferences',{},[{deleted_at:'2026-11-16T12:00:00.000Z'}]],
 ['idx_testimonial_active','testimonial_consents',{},[{withdrawn_at:'2026-11-16T12:00:00.000Z'},{deleted_at:'2026-11-16T12:00:00.000Z'},{testimonial_scope_key:null}]],
 ['uq_audience_active','audience_contact_preferences',{},[{audience_consent_state:'withdrawn'},{deleted_at:'2026-11-16T12:00:00.000Z'}]],
 ['uq_reschedule_warning_pending','family_reschedule_warnings',{},[{reschedule_warning_status:'reviewed'}]],
 ['uq_absence_warning_pending','family_absence_warnings',{},[{absence_warning_status:'reviewed'}]]
];
for(const [name,table,patch,outside] of indexes)it('RM-I '+name+' partial UNIQUE and WHERE scope',async()=>{
 const ddl=await sql(name,'index'),m=ddl.match(/^CREATE UNIQUE INDEX\s+\w+\s+ON\s+(\w+)\s*\(([^)]+)\)\s+WHERE\s+([\s\S]+)$/i);
 expect(m?.[1]).toBe(table);if(!m)throw Error('missing partial unique index definition '+name);
 const key=m[2]!,where=m[3]!.replace(/;$/,''),row={...base(table),...patch};
 await uniqueCopy(row,key,where,true,true);await uniqueCopy(row,null,null,false,true);await uniqueCopy(row,key,where,true,true);
 await uniqueCopy(row,key,'NOT ('+where+')',false,true);
 for(const change of outside){
  const out={...row,...change};await uniqueCopy(out,key,where,false,true);
  // NULL keys do not collide even without WHERE; inversion cannot make them collide either.
  if(cols(key).every(c=>out[c]!==null)){await uniqueCopy(out,key,null,true,true);await uniqueCopy(out,key,'NOT ('+where+')',true,true);}
 }
},120000);
