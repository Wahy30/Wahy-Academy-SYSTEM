// بيانات الأكاديمية (الاسم، الشعار، التواصل) محفوظة في settings وكل المستندات بتقراها من هنا.
import type { RouteHandler } from '../../contracts/module';
import { REASON_TEXT } from '../../shared/reason-text';
import { ulid } from '../../shared/ulid';
import { boundedBody, commitStage, invalid } from '../imports/common';
import { assertOwner, ownerId } from '../imports/old-chat-policy';
export { ACADEMY_PROFILE_KEY } from '../../shared/academy-profile';
import { ACADEMY_PROFILE_KEY, cleanProfile, patchProfile, EMPTY_PROFILE, type AcademyProfile } from '../../shared/academy-profile';
export { cleanProfile, patchProfile, EMPTY_PROFILE };
export type { AcademyProfile };
export async function readAcademyProfile(db: D1Database): Promise<AcademyProfile> {
  const row = await db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(ACADEMY_PROFILE_KEY).first<{ value_json: string }>();
  if (!row) return { ...EMPTY_PROFILE };
  try { return cleanProfile(JSON.parse(row.value_json)) ?? { ...EMPTY_PROFILE }; } catch { return { ...EMPTY_PROFILE }; }
}
export const academyProfileGet: RouteHandler = async c => c.json(await readAcademyProfile(c.env.DB));
export const academyProfileSet: RouteHandler = async c => {
  const id = ownerId(c.var.auth, 'settings.manage'), before = await readAcademyProfile(c.env.DB);
  // PATCH = دمج جزئي فوق المحفوظ. الحقل الغائب بيفضل زي ما هو، واللوجو مش بيتصفّر لو مش مبعوت.
  const input = patchProfile(before, await boundedBody(c));
  if (!input) throw invalid('field_invalid_format');
  const at = new Date().toISOString(), tx = c.var.tx;
  assertOwner(tx, id);
  tx.run('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL',
    [ulid(), ACADEMY_PROFILE_KEY, JSON.stringify(input), at, tx.actor], { entity: 'settings', entityId: ACADEMY_PROFILE_KEY, action: 'update', before, after: input });
  await commitStage(tx);
  return c.json(input);
};

// ===== رفع لوجو الأكاديمية من الإعدادات (تعليمات أحمد ٣ ديسمبر) =====
// المالك بس. PNG/JPG/WebP بفحص المحتوى نفسه (magic bytes)، حد 512KB، التخزين D1 (قاعدة v2.2: ممنوع R2)،
// والمسار المتسجل في بيانات الأكاديمية بيقراه كل النظام (الفاتورة، الهيدر، صفحة دخول البوابة). كل تغيير ليه audit.
import { readJsonObject } from '../../shared/body';
import { ApiError } from '../../contracts/api';

const LOGO_MAX_BYTES = 512 * 1024;
function sniffImage(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

export const academyLogoUpload: RouteHandler = async (c) => {
  const id = ownerId(c.var.auth, 'settings.manage');
  const b = await readJsonObject(c.req.raw, 'image');
  if (Object.keys(b).some((k) => k !== 'data_base64')) throw invalid('field_invalid_format');
  const b64 = (b as Record<string, unknown>).data_base64;
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/=\r\n]+$/.test(b64) || b64.length > LOGO_MAX_BYTES * 2) throw invalid('field_invalid_format');
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)); } catch { throw invalid('field_invalid_format'); }
  const mime = sniffImage(bytes);
  if (!mime) throw new ApiError('validation', REASON_TEXT.media_type_unsupported, 'media_type_unsupported');
  if (!bytes.byteLength || bytes.byteLength > LOGO_MAX_BYTES) throw new ApiError('validation', REASON_TEXT.body_too_large, 'body_too_large');
  const assetId = ulid(), at = new Date().toISOString(), tx = c.var.tx;
  assertOwner(tx, id);
  tx.run('INSERT INTO academy_assets (id, kind, mime, bytes, byte_size, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?6)',
    [assetId, 'logo', mime, bytes, bytes.byteLength, at, tx.actor],
    { entity: 'academy_assets', entityId: assetId, action: 'upload', after: { kind: 'logo', mime, byte_size: bytes.byteLength } });
  const before = await readAcademyProfile(c.env.DB), after = { ...before, logo_url: '/api/assets/academy-logo/' + assetId };
  tx.run('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL',
    [ulid(), ACADEMY_PROFILE_KEY, JSON.stringify(after), at, tx.actor], { entity: 'settings', entityId: ACADEMY_PROFILE_KEY, action: 'update', before, after });
  await commitStage(tx);
  return c.json(after);
};

/** عام (صفحة دخول البوابة بتقراه من غير جلسة): يقدّم بايتات اللوجو من D1. المسار فيه الـ id فمفيش كاش قديم بعد تغيير اللوجو. */
export const academyLogoServe: RouteHandler = async (c) => {
  const id = c.req.param('id') ?? '';
  const r = /^[0-9A-HJKMNP-TV-Z]{26}$/.test(id)
    ? await c.env.DB.prepare("SELECT mime, bytes FROM academy_assets WHERE id = ?1 AND kind = 'logo' AND deleted_at IS NULL").bind(id).first<{ mime: string; bytes: unknown }>()
    : null;
  if (!r) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  // D1 بيرجع الـ BLOB ArrayBuffer أو Uint8Array أو مصفوفة أرقام حسب الطبقة — نوحّدها هنا.
  const raw = r.bytes;
  const bytes = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw instanceof Uint8Array ? raw : Array.isArray(raw) ? Uint8Array.from(raw as number[]) : null;
  if (!bytes || !bytes.byteLength) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return new Response(bytes, { headers: { 'content-type': r.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" } });
};
