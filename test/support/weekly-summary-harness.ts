import { env } from 'cloudflare:test';
import type { ActorRef,Role } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { def } from '../../src/modules/assistant/module';
import { resetFreshFamilyDb } from './fresh-family-db';
import { rows,setting } from './referral-asks-harness';
export {rows,setting};
export const resetWeekly=resetFreshFamilyDb;
export const NOW='2026-11-27T12:00:00.000Z';
export const local=()=>({APP_ENV:'local' as const,DB:env.DB});
export function ctx(role:Role='owner',userId='u_'+role,at=NOW){
 const actor:ActorRef=`user:${userId}`,now=new Date(at),auth=authorize({kind:'user',role,userId},role==='teacher'||role==='coordinator'?'account.self':'reports.read')!;
 return {db:env.DB,auth,now,tx:new TxImpl({db:env.DB,module:def,actor,userId,now:()=>now})};
}
export const WEEK='2026-11-02',NEXT='2026-11-09',THIRD='2026-11-16';
export const input=(week=WEEK,language='en')=>({week_start:week,language});
