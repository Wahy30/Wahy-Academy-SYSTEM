import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { base,evaluate,rel,sql,whens,type Row } from './support/reports-mutation-oracles';
import { resetFreshFamilyDb } from './support/fresh-family-db';
const table='assistant_priority_history',stamp='2026-11-16T13:00:00.000Z',policy=(n:number)=>JSON.stringify({demo:n});
const proposal=(patch:Row={}):Row=>({...base(table),id:'demo_priority_1',priority_creator_id:'u_owner',priority_actor_id:'u_owner',created_by:'user:u_owner',...patch});
const next=(p:Row,patch:Row={}):Row=>({...p,id:'demo_priority_'+(Number(p.priority_revision)+1),priority_revision:Number(p.priority_revision)+1,priority_version:Number(p.priority_version)+1,priority_action:'regenerated',priority_policy_json:policy(Number(p.priority_revision)+1),created_at:stamp,updated_at:stamp,...patch});
const prepared=(row:Row)=>env.DB.prepare('INSERT INTO '+table+'('+Object.keys(row).join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').bind(...Object.values(row));
const put=(row:Row)=>prepared(row).run();
const snapshot=async()=> (await env.DB.prepare('SELECT * FROM '+table+' ORDER BY priority_fixture_key,priority_revision').all<Row>()).results;
beforeEach(resetFreshFamilyDb,60000);
async function rejected(row:Row){
 const before=await snapshot();await expect(put(row)).rejects.toThrow(/priority transition/);expect(await snapshot()).toEqual(before);
}
async function accepted(row:Row){
 const before=await snapshot();await put(row);const after=await snapshot();expect(after).toHaveLength(before.length+1);expect(after).toContainEqual(row);
}
it('RM-PG-01 blocked outcome cannot regenerate',async()=>{
 const p=proposal({priority_fixture_key:'demo_optout',priority_outcome:'blocked',priority_reason_key:'contact_blocked',priority_score:null,priority_value:null,priority_status:'blocked'});
 await put(p);await rejected(next(p));
 const good=proposal({id:'demo_hot_1'});await accepted(good);await accepted(next(good,{id:'demo_hot_2'}));
});
it('RM-PG-02 revision 100 reserved for a decision',async()=>{
 let p=proposal();await put(p);const chain:Row[]=[];
 for(let i=2;i<=99;i++){p=next(p);chain.push(p);}
 for(let i=0;i<chain.length;i+=20)await env.DB.batch(chain.slice(i,i+20).map(prepared));
 expect(await snapshot()).toHaveLength(99);expect(p.priority_revision).toBe(99);
 await rejected(next(p));await accepted(next(p,{priority_action:'approved',priority_status:'approved',priority_version:p.priority_version!,priority_policy_json:p.priority_policy_json!}));
},120000);
it('RM-PG-03 regeneration preserves retain_until',async()=>{
 const p=proposal();await put(p);await rejected(next(p,{priority_retain_until:'2026-12-17T12:00:00.000Z'}));await accepted(next(p));
});
it('RM-PG-04 regeneration preserves creator',async()=>{
 const p=proposal();await put(p);await rejected(next(p,{priority_creator_id:'u_admin'}));await accepted(next(p));
});
// Counterfactual witnesses for masked predicates: evaluate installed SQL, not a real table insert.
async function isolated(candidate:Row,history:Row[]){
 const ps=whens(await sql('priority_history_insert_guard','trigger'));expect(ps).toHaveLength(4);
 return evaluate(ps[3]!,{candidate:rel(candidate),[table]:rel(history[0]!,...history.slice(1))});
}
it('RM-PG-05 isolated engine equality rejects counterfactual engine mismatch',async()=>{
 const p=proposal(),good=next(p);
 expect(await isolated(good,[p])).toBe(0);
 expect(await isolated({...good,priority_engine_key:'demo_other_engine'},[p])).toBe(1);
});
it('RM-PG-06 isolated latest predecessor rejects counterfactual history gap',async()=>{
 const p=proposal(),good=next(p),future={...next(good),priority_revision:3};
 expect(await isolated(good,[p])).toBe(0);
 expect(await isolated(good,[p,future])).toBe(1);
});
