// بيانات الأكاديمية (الاسم، الشعار، التواصل) محفوظة في settings وكل المستندات بتقراها من هنا.
import type { RouteHandler } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { boundedBody, commitStage, invalid } from '../imports/common';
import { assertOwner, ownerId } from '../imports/old-chat-policy';
export { ACADEMY_PROFILE_KEY } from '../../shared/academy-profile';
import { ACADEMY_PROFILE_KEY, cleanProfile, EMPTY_PROFILE, type AcademyProfile } from '../../shared/academy-profile';
export { cleanProfile, EMPTY_PROFILE };
export type { AcademyProfile };
export async function readAcademyProfile(db: D1Database): Promise<AcademyProfile> {
  const row = await db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(ACADEMY_PROFILE_KEY).first<{ value_json: string }>();
  if (!row) return { ...EMPTY_PROFILE };
  try { return cleanProfile(JSON.parse(row.value_json)) ?? { ...EMPTY_PROFILE }; } catch { return { ...EMPTY_PROFILE }; }
}
export const academyProfileGet: RouteHandler = async c => c.json(await readAcademyProfile(c.env.DB));
export const academyProfileSet: RouteHandler = async c => {
  const id = ownerId(c.var.auth, 'settings.manage'), input = cleanProfile(await boundedBody(c));
  if (!input) throw invalid();
  const before = await readAcademyProfile(c.env.DB), at = new Date().toISOString(), tx = c.var.tx;
  assertOwner(tx, id);
  tx.run('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL',
    [ulid(), ACADEMY_PROFILE_KEY, JSON.stringify(input), at, tx.actor], { entity: 'settings', entityId: ACADEMY_PROFILE_KEY, action: 'update', before, after: input });
  await commitStage(tx);
  return c.json(input);
};
