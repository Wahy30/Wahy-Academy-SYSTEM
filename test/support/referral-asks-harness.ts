import { env } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { def } from '../../src/modules/families/module';
import type { Ctx } from '../../src/modules/families/service';
import { resetProgressFixtures,fixture,progressCtx,sampleContent,REPORT_MONTH,REPORT_NOW } from './progress-reports-harness';
import { createProgressDraft,submitProgressReport,reviewProgressReport } from '../../src/modules/subscriptions/progress-reports';
import { FakeProgressAdapter,simulateProgressDelivery } from '../../src/modules/subscriptions/progress-report-delivery';
import { REFERRAL_SETTINGS } from '../../src/modules/families/referral-ask-settings';
import { ulid } from '../../src/shared/ulid';
export const NOW=REPORT_NOW;
export async function resetReferralFixtures(){await env.DB.batch(['referral_asks','referral_contact_preferences'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetProgressFixtures();await env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(Object.values(REFERRAL_SETTINGS))).run();}
export function referralCtx(role:Role='sales',write=true,userId='u_'+role,clock=NOW):Ctx{
  const now=new Date(clock),auth=authorize({kind:'user',userId,role},write?'families.write':'families.read')!;
  return {db:env.DB,now,auth,tx:new TxImpl({db:env.DB,module:def,actor:('user:'+userId) as `user:${string}`,now:()=>now})};
}
export async function rows<T=Record<string,unknown>>(sql:string,...params:unknown[]){return (await env.DB.prepare(sql).bind(...params).all<T>()).results;}
export async function snapshot(){return Promise.all(['referral_asks','referral_contact_preferences','audit_log','events','tasks'].map(t=>rows('SELECT * FROM '+t+' ORDER BY id')));}
export async function reportFixture(phone='+447700900100',patch:Partial<typeof sampleContent>={},send=true){
  const f=await fixture(phone),d=await createProgressDraft(progressCtx('progressReports.write'),{subscription_id:f.subscriptionId,month:REPORT_MONTH,content:{...sampleContent,...patch}});
  await submitProgressReport(progressCtx('progressReports.write'),d.id,{expected_revision:1});await reviewProgressReport(progressCtx('progressReports.review','coordinator'),d.id,{expected_revision:2});
  if(send)await simulateProgressDelivery(env,progressCtx('progressReports.review','coordinator'),d.id,{expected_revision:3,expected_version:1},new FakeProgressAdapter());
  return {...f,reportId:d.id};
}
export async function seedAsk(familyId:string,reportId:string,at=NOW){
  const key=ulid();await env.DB.prepare("INSERT INTO referral_asks(id,family_id,referral_trigger_key,referral_trigger_ref_id,referral_report_version,referral_outcome,status,created_at,updated_at) VALUES(?1,?2,'good_progress',?3,1,'pending','suggested',?4,?4)").bind(key,familyId,reportId,at).run();return key;
}
export async function token(familyId:string){return (await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(familyId).first<{updated_at:string}>())!.updated_at;}
export async function setting(key:string,value:unknown){await env.DB.prepare('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL').bind(ulid(),key,JSON.stringify(value),NOW,'user:u_owner').run();}
