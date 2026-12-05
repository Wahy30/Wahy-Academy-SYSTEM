// الدور الفعلي من role_key (قرار المحاسب 5 ديسمبر): كود كان بيقرا users.role القديم بيشوف المحاسب «منسّق».
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { getUserRef } from '../src/modules/core/queries';
import { resolveAssignee } from '../src/modules/tasks/service';
import { FALLBACK_ASSIGNEE, FALLBACK_COORDINATOR_SETTING } from '../src/modules/tasks/keys';
import { call } from './support/harness';
import { frt } from './support/families-harness';

const at = '2026-12-05T07:00:00.000Z';
async function user(role: string, roleKey: string) {
  const id = ulid();
  await env.DB.prepare("INSERT INTO users(id,name,username,email,password_hash,role,role_key,active,created_at,updated_at) VALUES(?1,'اسم تجريبي',?2,?3,'x',?4,?5,1,?6,?6)")
    .bind(id, 'u_' + id.slice(-10).toLowerCase(), id.slice(-6) + '@example.test', role, roleKey, at).run();
  return id;
}
const setFallback = (id: string) => env.DB.prepare("INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4) ON CONFLICT(key) DO UPDATE SET value_json=?3")
  .bind(ulid(), FALLBACK_COORDINATOR_SETTING, JSON.stringify(id), at).run();

describe('الدور الفعلي من role_key', () => {
  it('getUserRef بيرجع accountant للمحاسب مش coordinator', async () => {
    const id = await user('coordinator', 'accountant');
    expect((await getUserRef(env.DB, id))?.role).toBe('accountant');
  });
  it('المحاسب مبيتحولش لمسؤول كروت حتى لو متسجل كمنسّق احتياطي', async () => {
    const acct = await user('coordinator', 'accountant');
    await setFallback(acct);
    expect(await resolveAssignee(env.DB, null)).toBe(FALLBACK_ASSIGNEE);
  });
  it('المنسّق الحقيقي لسه بيتحول لمسؤول كروت زي الأول', async () => {
    const coord = await user('coordinator', 'coordinator');
    await setFallback(coord);
    expect(await resolveAssignee(env.DB, null)).toBe(coord);
  });
});

describe('المحاسب — تقرير مسموح له', () => {
  // /reports/hours بيطلب باراميترات، فالرد 400 معناه إن البوابة عدّت — المهم إنه مش 403.
  it('بيعدي بوابة تقرير الساعات (مش 403) زي أي دور عنده reports.read بنطاق all', async () => {
    expect((await call(frt, 'GET', '/api/reports/hours', { role: 'accountant' })).status).not.toBe(403);
  });
  it('دور مالوش الصلاحية لسه بيترفض من نفس المسار', async () => {
    expect((await call(frt, 'GET', '/api/reports/hours', { role: 'teacher' })).status).toBe(403);
  });
});
