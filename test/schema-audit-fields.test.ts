// Standing rule (Ahmed, 1 Dec 2026): every record carries who and when it was created and last changed.
// A table must have created_at and created_by; a table that can be updated also needs updated_at and updated_by.
// Append-only tables (a BEFORE UPDATE trigger that aborts) need only the created_* pair: a correction is a new row.
// LEGACY lists the tables that predate the rule with the fields they still lack (plan item M50 removes entries).
// A NEW table, or a new gap on an existing one, fails here: add the columns in its migration, never to this list.
import { env } from 'cloudflare:test';
import { describe,expect,it } from 'vitest';
import legacy from './support/audit-fields-legacy.json';

const ALIASES:Record<string,string[]>={created_at:['created_at'],created_by:['created_by','created_by_user_id','actor','cancelled_by'],updated_at:['updated_at'],updated_by:['updated_by','last_updated_by','last_edited_by']};
async function violations(){
  const tables=(await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf%' AND name NOT LIKE 'd1_%' ORDER BY name").all<{name:string}>()).results.map(t=>t.name);
  const out:Record<string,string[]>={};
  for(const t of tables){
    const cols=new Set((await env.DB.prepare(`SELECT name FROM pragma_table_info('${t}')`).all<{name:string}>()).results.map(c=>c.name));
    const appendOnly=!!await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND tbl_name=?1 AND upper(sql) LIKE '%BEFORE UPDATE%' AND sql LIKE '%RAISE(ABORT%'").bind(t).first();
    const need=appendOnly?['created_at','created_by']:['created_at','created_by','updated_at','updated_by'];
    const missing=need.filter(f=>!ALIASES[f]!.some(a=>cols.has(a)));
    if(missing.length)out[t]=missing;
  }
  return out;
}
describe('audit fields on every table',()=>{
  it('no new table or new gap: only the listed legacy gaps remain',async()=>{
    const v=await violations(),known=legacy as Record<string,string[]>;
    const fresh=Object.entries(v).flatMap(([t,m])=>m.filter(f=>!(known[t]??[]).includes(f)).map(f=>`${t}.${f}`));
    expect(fresh).toEqual([]);
  });
  it('the legacy list only shrinks: nothing in it is already fixed',async()=>{
    const v=await violations(),stale=Object.entries(legacy as Record<string,string[]>).flatMap(([t,m])=>m.filter(f=>!(v[t]??[]).includes(f)).map(f=>`${t}.${f}`));
    expect(stale).toEqual([]);
  });
});
