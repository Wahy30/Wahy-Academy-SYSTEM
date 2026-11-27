import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { at,later,base,type Row } from './support/reports-mutation-oracles';
import { resetFreshFamilyDb } from './support/fresh-family-db';
const table='assistant_priority_history',stamp='2026-11-16T13:00:00.000Z',changedPolicy='{"demo":2}';
const proposal=(patch:Row={}):Row=>({...base(table),id:'demo_priority_1',priority_creator_id:'u_owner',priority_actor_id:'u_owner',created_by:'user:u_owner',...patch});
const next=(p:Row,patch:Row={}):Row=>({...p,id:'demo_priority_'+(Number(p.priority_revision)+1),priority_revision:Number(p.priority_revision)+1,priority_version:Number(p.priority_version)+1,priority_action:'regenerated',priority_status:'pending',priority_policy_json:changedPolicy,created_at:stamp,updated_at:stamp,...patch});
const put=(row:Row)=>env.DB.prepare('INSERT INTO '+table+'('+Object.keys(row).join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').bind(...Object.values(row)).run();
const snapshot=async()=> (await env.DB.prepare('SELECT * FROM '+table+' ORDER BY priority_fixture_key,priority_revision').all<Row>()).results;
beforeEach(resetFreshFamilyDb,60000);
async function probe(p:Row,bad:Row,good:Row){
 await put(p);const before=await snapshot();expect(before).toEqual([p]);
 await expect(put(bad)).rejects.toThrow(/priority transition/);expect(await snapshot()).toEqual(before);
 await put(good);expect(await snapshot()).toEqual([...before,good]);
}
it('RM-P21-01 predecessor must be the immediately prior revision',async()=>{
 const p=proposal();await probe(p,next(p,{id:'demo_priority_3',priority_revision:3}),next(p));
});
it('RM-P21-02 regeneration preserves manual-review reason',async()=>{
 const p=proposal({priority_fixture_key:'demo_conflict',priority_outcome:'manual_review',priority_reason_key:'conflicting_signals',priority_score:null,priority_value:null});
 await probe(p,next(p,{priority_reason_key:'insufficient_signals'}),next(p));
});
it('RM-P21-03 regeneration increments version from predecessor',async()=>{
 const p=proposal();await probe(p,next(p,{priority_version:1}),next(p));
});
it('RM-P21-04 unexpired regeneration requires changed policy',async()=>{
 const p=proposal();await probe(p,next(p,{priority_policy_json:p.priority_policy_json!}),next(p));
});
it('RM-P21-05 unchanged policy allowed at expiry not one millisecond before',async()=>{
 const p=proposal(),beforeExpiry='2026-11-17T11:59:59.999Z',renewed='2026-11-18T12:00:00.000Z',samePolicy={priority_policy_json:p.priority_policy_json!,priority_valid_until:renewed,priority_day:'2026-11-17'};
 await probe(p,next(p,{...samePolicy,created_at:beforeExpiry,updated_at:beforeExpiry}),next(p,{...samePolicy,created_at:later,updated_at:later}));
});
it('RM-P21-06 creation time cannot precede predecessor',async()=>{
 const p=proposal(),backdated='2026-11-16T11:59:59.999Z';
 await probe(p,next(p,{created_at:backdated,updated_at:backdated}),next(p,{created_at:at,updated_at:at}));
});
it('RM-P21-07 decision cannot use regeneration alternative',async()=>{
 const p=proposal(),decision={priority_action:'approved',priority_status:'approved'};
 await probe(p,next(p,decision),next(p,{...decision,priority_version:p.priority_version!,priority_policy_json:p.priority_policy_json!}));
});
