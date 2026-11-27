import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { base,type Row } from './support/reports-mutation-oracles';
import { resetFreshFamilyDb } from './support/fresh-family-db';
const table='assistant_priority_history',reviewAt='2026-11-16T13:00:00.000Z',changedPolicy='{"demo":1}';
const proposal=(patch:Row={}):Row=>({...base(table),id:'demo_priority_1',priority_creator_id:'u_owner',priority_actor_id:'u_owner',created_by:'user:u_owner',...patch});
const decision=(p:Row,action='approved',patch:Row={}):Row=>({...p,id:'demo_priority_'+(Number(p.priority_revision)+1),priority_revision:Number(p.priority_revision)+1,priority_action:action,priority_status:action,created_at:reviewAt,updated_at:reviewAt,...patch});
const insert=(r:Row)=>env.DB.prepare('INSERT INTO '+table+'('+Object.keys(r).join(',')+') VALUES('+Object.keys(r).map(()=>'?').join(',')+')').bind(...Object.values(r)).run();
const snapshot=async()=> (await env.DB.prepare('SELECT * FROM '+table+' ORDER BY priority_revision').all<Row>()).results;
beforeEach(resetFreshFamilyDb,60000);
async function rejectsThenAccepts(bad:Row,good:Row){
 const before=await snapshot();
 await expect(insert(bad)).rejects.toThrow(/priority transition/);
 expect(await snapshot()).toEqual(before);
 await insert(good);expect(await snapshot()).toEqual([...before,good]);
}
async function changedReview(patch:Row,p=proposal(),action='approved'){
 await insert(p);const good=decision(p,action);
 await rejectsThenAccepts({...good,...patch},good);
}
it('RM-PR-01 review branch requires decision action',async()=>{
 const p=proposal();await insert(p);
 await rejectsThenAccepts(decision(p,'regenerated',{priority_status:'pending'}),decision(p));
});
it('RM-PR-02 review requires pending predecessor',async()=>{
 const p=proposal(),approved=decision(p);await insert(p);await insert(approved);
 await rejectsThenAccepts(decision(approved,'rejected'),decision(approved,'regenerated',{priority_status:'pending',priority_version:2,priority_policy_json:changedPolicy}));
});
it('RM-PR-03 review preserves version',()=>changedReview({priority_version:2}));
it('RM-PR-04 review preserves policy',()=>changedReview({priority_policy_json:changedPolicy}));
it('RM-PR-05 review preserves reason',()=>changedReview({priority_reason_key:'insufficient_signals'},proposal({priority_fixture_key:'demo_conflict',priority_outcome:'manual_review',priority_reason_key:'conflicting_signals',priority_score:null,priority_value:null}),'reviewed'));
it('RM-PR-06 review preserves score',()=>changedReview({priority_score:81}));
it('RM-PR-07 review preserves value',()=>changedReview({priority_value:'warm'}));
it('RM-PR-08 review preserves validity deadline',()=>changedReview({priority_valid_until:'2026-11-18T12:00:00.000Z'}));
