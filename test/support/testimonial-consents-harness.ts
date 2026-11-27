import { env } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import type { Ctx } from '../../src/modules/families/service';
import { def } from '../../src/modules/families/module';
import { TESTIMONIAL_SETTINGS } from '../../src/modules/families/testimonial-settings';
import { resetReferralFixtures,rows,setting,token } from './referral-asks-harness';
export {rows,setting,token};
export const NOW='2026-11-20T12:00:00.000Z';
export async function resetTestimonials(){
  // Test-only atomic drop/delete/restore. No production trigger changed.
  const names=['testimonial_no_delete','audit_log_no_delete'],ts=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(ts.some(t=>!t?.sql))throw Error('missing test cleanup guard');
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM testimonial_consents'),env.DB.prepare('DELETE FROM audit_log'),...ts.map(t=>env.DB.prepare(t!.sql))]);
  await resetReferralFixtures();
  await env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(Object.values(TESTIMONIAL_SETTINGS))).run();
}
export function ctx(role:Role='sales',write=true,userId='u_'+role):Ctx{
  const now=new Date(NOW),auth=authorize({kind:'user',role,userId},write?'consents.record':'consents.read')!;
  return {db:env.DB,now,auth,tx:new TxImpl({db:env.DB,module:def,actor:('user:'+userId) as `user:${string}`,now:()=>now})};
}
export const payload={scope:'ads',quote:'The classes are helpful.',evidence_ref:'fake_evidence_1',method:'form',consent_given_at:NOW,previous_id:null,previous_revision:0};
