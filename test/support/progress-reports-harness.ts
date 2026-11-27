import { env } from 'cloudflare:test';
import type { Principal } from '../../src/contracts/api';
import type { Permission } from '../../src/contracts/permissions';
import type { Role } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { def } from '../../src/modules/subscriptions/module';
import type { Ctx } from '../../src/modules/subscriptions/booking';
import { ulid } from '../../src/shared/ulid';
import { PROGRESS_SETTINGS } from '../../src/modules/subscriptions/progress-report-settings';
import { resetFamilies,createCard } from './families-harness';

export const REPORT_NOW='2026-06-26T10:00:00.000Z',REPORT_MONTH='2026-06';
export const sampleContent={memorized_from:'surah:2:1',memorized_to:'surah:2:5',report_level_key:'beginner',rating:4,surah_completed:false,teacher_notes:'Fictional private note'};
export async function clearProgressReportFixtures():Promise<void>{
  const names=['progress_reports_no_delete','progress_report_versions_no_delete'],triggers=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(triggers.some(t=>!t?.sql))throw Error('missing progress report delete guard');
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM progress_reports'),env.DB.prepare('DELETE FROM progress_report_versions'),...triggers.map(t=>env.DB.prepare(t!.sql))]);
}
export async function resetProgressFixtures(){await clearProgressReportFixtures();await resetFamilies();await env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(Object.values(PROGRESS_SETTINGS))).run();}
export async function fixture(phone='+12125550170',teacherUser='u_teacher'){
  const family=await createCard(phone),familyId=family.family.id,childId=ulid(),subscriptionId=ulid(),at=REPORT_NOW;
  const existing=await env.DB.prepare('SELECT id FROM teachers WHERE user_id=?1').bind(teacherUser).first<{id:string}>(),teacherId=existing?.id??ulid();
  await env.DB.batch([
    ...(!existing?[env.DB.prepare("INSERT INTO teachers(id,user_id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,?2,'Fake teacher','male',600,?3,?3)").bind(teacherId,teacherUser,at)]:[]),
    env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake child',?3,?3)").bind(childId,familyId,at),
    env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-05-01','Africa/Cairo',?5,?5)").bind(subscriptionId,childId,familyId,teacherId,at)
  ]);
  return {familyId,childId,teacherId,subscriptionId};
}
export function progressCtx(permission:Permission,role:Role='teacher',userId='u_'+role,clock=REPORT_NOW,db=env.DB):Ctx{
  const principal:Principal={kind:'user',userId,role},now=new Date(clock);
  return {db,auth:authorize(principal,permission)!,now,tx:new TxImpl({db,module:def,actor:`user:${userId}`,now:()=>now})};
}
export async function progressRows<T=Record<string,unknown>>(sql:string,...params:unknown[]):Promise<T[]>{return (await env.DB.prepare(sql).bind(...params).all<T>()).results;}
export async function progressSnapshot():Promise<unknown[]>{return Promise.all(['progress_reports','progress_report_versions','events','audit_log'].map(t=>progressRows('SELECT * FROM '+t+' ORDER BY id')));}

export async function setProgressSetting(key:string,value:unknown):Promise<void>{
  if(!(Object.values(PROGRESS_SETTINGS) as readonly string[]).includes(key))throw Error('not a progress test setting');
  await env.DB.prepare('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL').bind(ulid(),key,JSON.stringify(value),REPORT_NOW,'user:u_owner').run();
}
