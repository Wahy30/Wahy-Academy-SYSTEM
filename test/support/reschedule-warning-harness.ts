import { env } from 'cloudflare:test';
import type { ActorRef,Role } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { def } from '../../src/modules/assistant/module';
import { resetFreshFamilyDb } from './fresh-family-db';
import { ulid } from '../../src/shared/ulid';
import { onWarningFamilyMerged,onWarningFamilyAnonymized } from '../../src/modules/assistant/reschedule-warning-privacy';
export const time=(day:string)=>day+'T12:00:00.000Z';
export const NOW=time('2026-11-03');
export const local=()=>({APP_ENV:'local' as const,DB:env.DB});
export const input=(fixture_key='demo_a')=>({fixture_key});
export async function resetWarnings(){
 await resetFreshFamilyDb();
 await env.DB.batch(['rw_demo_a','rw_demo_b','rw_demo_c','rw_demo_inactive'].map(id=>env.DB.prepare("INSERT INTO families(id,source_key,next_step,next_step_at,assignee_id,created_at,updated_at) VALUES(?1,'other','Fake step',?2,'u_admin',?2,?2)").bind(id,time('2026-10-01'))));
}
export async function rows<T=Record<string,unknown>>(sql:string,...params:unknown[]){return (await env.DB.prepare(sql).bind(...params).all<T>()).results;}
export async function setting(key:string,value:unknown){await env.DB.prepare("INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,'user:u_admin',?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,deleted_at=NULL").bind(ulid(),key,JSON.stringify(value),NOW).run();}
export function ctx(at=NOW,role:Role='owner',userId='u_'+role){
 const now=new Date(at),actor:ActorRef=`user:${userId}`,auth=authorize({kind:'user',role,userId},role==='teacher'||role==='coordinator'?'account.self':'reports.read')!;
 return {db:env.DB,auth,now,tx:new TxImpl({db:env.DB,module:def,actor,userId,now:()=>now})};
}
export async function markMerge(src:string,target:string,at=NOW){await env.DB.prepare('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1').bind(src,target,at).run();}
export async function mergeHandler(src:string,target:string,at=NOW){
 const now=new Date(at),tx=new TxImpl({db:env.DB,module:def,actor:'user:u_admin',userId:'u_admin',runtimeCommitOnly:true,now:()=>now});
 await onWarningFamilyMerged({id:ulid(),name:'family.merged',payload:{sourceFamilyId:src,targetFamilyId:target},emittedBy:'user:u_admin',at,attempts:0},{env,tx,now});await tx.commitByRuntime();
}
export async function eraseHandler(id:string,at=NOW){
 const now=new Date(at),tx=new TxImpl({db:env.DB,module:def,actor:'user:u_admin',userId:'u_admin',runtimeCommitOnly:true,now:()=>now});
 await onWarningFamilyAnonymized({id:ulid(),name:'family.anonymized',payload:{familyId:id},emittedBy:'user:u_admin',at,attempts:0},{env,tx,now});await tx.commitByRuntime();
}
