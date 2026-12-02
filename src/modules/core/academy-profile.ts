// بيانات الأكاديمية (الاسم، الشعار، التواصل) محفوظة في settings وكل المستندات بتقراها من هنا.
import type { RouteHandler } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { boundedBody, commitStage, invalid } from '../imports/common';
import { assertOwner, ownerId } from '../imports/old-chat-policy';
export const ACADEMY_PROFILE_KEY = 'academy.profile';
export interface AcademyProfile { name: string; name_en: string; logo_url: string; whatsapp: string; email: string; website: string; address: string; payment_details: string; invoice_notes: string }
export const EMPTY_PROFILE: AcademyProfile = { name: '', name_en: '', logo_url: '/logo.png', whatsapp: '', email: '', website: '', address: '', payment_details: '', invoice_notes: '' };
const FIELDS = ['name', 'name_en', 'logo_url', 'whatsapp', 'email', 'website', 'address', 'payment_details', 'invoice_notes'] as const;
const LIMITS: Record<(typeof FIELDS)[number], number> = { name: 80, name_en: 80, logo_url: 200, whatsapp: 24, email: 120, website: 120, address: 200, payment_details: 400, invoice_notes: 300 };
const SHAPE: Record<(typeof FIELDS)[number], RegExp | null> = {
  name: null, name_en: null,
  logo_url: /^\/[A-Za-z0-9_\-./]*$/,
  whatsapp: /^\+?[0-9 ]{6,22}$/,
  email: /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/,
  website: /^[A-Za-z0-9.\-]+(\/[A-Za-z0-9_\-./]*)?$/,
  address: null, payment_details: null, invoice_notes: null,
};
/** يرجّع null لو القيمة غير صالحة. القيمة الفاضية مسموحة (الحقل مش هيظهر في المستندات). */
export function cleanProfile(input: unknown): AcademyProfile | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  if (Object.keys(raw).some(k => !(FIELDS as readonly string[]).includes(k))) return null;
  const out = { ...EMPTY_PROFILE };
  for (const f of FIELDS) {
    if (raw[f] === undefined) continue;
    if (typeof raw[f] !== 'string') return null;
    const v = (raw[f] as string).trim();
    if (v.length > LIMITS[f] || /[\u0000-\u0009\u000b-\u001f]/.test(v)) return null;
    const shape = SHAPE[f];
    if (v && shape && !shape.test(v)) return null;
    if (f === 'logo_url' && (v.startsWith('//') || v.split('/').includes('..'))) return null;
    out[f] = v;
  }
  if (!out.logo_url) out.logo_url = EMPTY_PROFILE.logo_url;
  return out;
}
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
