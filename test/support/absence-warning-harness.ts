import { env } from 'cloudflare:test';
import { TxImpl } from '../../src/worker/tx';
import { def,module } from '../../src/modules/assistant/module';
import { ulid } from '../../src/shared/ulid';
import { resetFreshFamilyDb } from './fresh-family-db';
import { time,ctx,local,rows,setting,markMerge } from './reschedule-warning-harness';
export {time,ctx,local,rows,setting,markMerge};
export const NOW=time('2026-11-03');
export const input=(fixture_key='demo_a_main')=>({fixture_key});
export async function resetAbsences(){
 await resetFreshFamilyDb();
 await env.DB.batch(['aw_demo_a','aw_demo_b','aw_demo_c','aw_demo_inactive'].map(id=>env.DB.prepare("INSERT INTO families(id,source_key,next_step,next_step_at,assignee_id,created_at,updated_at) VALUES(?1,'other','Fake step',?2,'u_admin',?2,?2)").bind(id,time('2026-10-01'))));
}
export async function mergeAbsences(src:string,target:string,at=NOW){
 const now=new Date(at),tx=new TxImpl({db:env.DB,module:def,actor:'user:u_admin',userId:'u_admin',runtimeCommitOnly:true,now:()=>now});
 await module.handlers!.onFamilyMerged!({id:ulid(),name:'family.merged',payload:{sourceFamilyId:src,targetFamilyId:target},emittedBy:'user:u_admin',at,attempts:0},{env,tx,now});await tx.commitByRuntime();
}
export async function eraseAbsences(id:string,at=NOW){
 const now=new Date(at),tx=new TxImpl({db:env.DB,module:def,actor:'user:u_admin',userId:'u_admin',runtimeCommitOnly:true,now:()=>now});
 await module.handlers!.onFamilyAnonymized!({id:ulid(),name:'family.anonymized',payload:{familyId:id},emittedBy:'user:u_admin',at,attempts:0},{env,tx,now});await tx.commitByRuntime();
}
