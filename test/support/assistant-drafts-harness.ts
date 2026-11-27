import { env } from 'cloudflare:test';
import type { ActorRef, Role } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { def } from '../../src/modules/assistant/module';
import { resetFreshFamilyDb } from './fresh-family-db';
import { rows,setting } from './referral-asks-harness';
export {rows,setting};
export const resetDrafts=resetFreshFamilyDb;
export const NOW='2026-11-27T12:00:00.000Z';
export const local=()=>({APP_ENV:'local' as const,DB:env.DB});
export function ctx(role:Role='sales',userId='u_'+role,at=NOW){
 const actor:ActorRef=`user:${userId}`;
 const now=new Date(at),auth=authorize({kind:'user',role,userId},'account.self')!;
 return {db:env.DB,auth,now,tx:new TxImpl({db:env.DB,module:def,actor,userId,now:()=>now})};
}
export const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export const input=(n=1)=>({draft_id:id(n),signal:'followup_no_reply',language:'en',style:'standard'});
