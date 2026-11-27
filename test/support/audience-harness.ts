import { env } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
import type { Permission } from '../../src/contracts/permissions';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { def as families } from '../../src/modules/families/module';
import { def as conversations } from '../../src/modules/conversations/module';
import type { Ctx } from '../../src/modules/families/service';
import { ulid } from '../../src/shared/ulid';
import { resetFreshFamilyDb } from './fresh-family-db';
import { createCard,req } from './families-harness';
import { rows,setting,token } from './referral-asks-harness';
import { grantAudienceConsent } from '../../src/modules/families/audience-consent-service';
export {rows,setting,token,req};
export const resetAudience=resetFreshFamilyDb;
export const NOW='2026-11-20T12:00:00.000Z';
export function ctx(role:Role='admin',permission:Permission='families.write',userId='u_'+role):Ctx{
 const now=new Date(NOW),auth=authorize({kind:'user',role,userId},permission)!;
 return {db:env.DB,auth,now,tx:new TxImpl({db:env.DB,module:permission.startsWith('broadcasts.')?conversations:families,actor:`user:${userId}`,now:()=>now})};
}
export const grantInput={purpose:'marketing_audience',method:'form',evidence_ref:'fake_evidence',previous_id:null,previous_revision:0,lineage_count:1};
export async function family(phone='+447700900100',over:Record<string,unknown>={},grant=true){
 const f=(await createCard(phone,over)).family.id;if(grant)await grantAudienceConsent(ctx(),f,grantInput);return f;
}
export async function seedFamilies(n:number,offset=0,over:Record<string,unknown>={}){
 const ids:string[]=[];
 // Bulk fictional fixture inserts, then real consent service; no raw child data.
 for(let i=0;i<n;i++){const f=ulid(),phone='+447700900'+String(offset+i).padStart(3,'0'),at=NOW;
  await env.DB.batch([env.DB.prepare("INSERT INTO families(id,source_key,stage_key,next_step,next_step_at,assignee_id,created_at,updated_at) VALUES(?1,?2,?3,'Fake step',?4,'u_sales',?4,?4)").bind(f,over.source_key??'whatsapp_ad',over.stage_key??'qualified',at),env.DB.prepare("INSERT INTO family_contacts(id,family_id,phone_e164,relation,created_at,updated_at) VALUES(?1,?2,?3,'mother',?4,?4)").bind(ulid(),f,phone,at)]);
  await grantAudienceConsent(ctx(),f,grantInput);ids.push(f);
 }return ids;
}
