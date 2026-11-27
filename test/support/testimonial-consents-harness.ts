import { env } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import type { Ctx } from '../../src/modules/families/service';
import { def } from '../../src/modules/families/module';
import { rows,setting,token } from './referral-asks-harness';
import { resetFreshFamilyDb } from './fresh-family-db';
export {rows,setting,token};
export const NOW='2026-11-20T12:00:00.000Z';
export const resetTestimonials=resetFreshFamilyDb;
export function ctx(role:Role='sales',write=true,userId='u_'+role):Ctx{
  const now=new Date(NOW),auth=authorize({kind:'user',role,userId},write?'consents.record':'consents.read')!;
  return {db:env.DB,now,auth,tx:new TxImpl({db:env.DB,module:def,actor:('user:'+userId) as `user:${string}`,now:()=>now})};
}
export const payload={scope:'ads',quote:'The classes are helpful.',evidence_ref:'fake_evidence_1',method:'form',consent_given_at:NOW,previous_id:null,previous_revision:0};
