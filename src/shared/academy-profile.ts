// قواعد بيانات الأكاديمية (صافية، من غير اعتماد على السيرفر) علشان الواجهة والسيرفر يستخدموا نفس التحقق.
export const ACADEMY_PROFILE_KEY = 'academy.profile';
export interface AcademyProfile { name: string; name_en: string; logo_url: string; whatsapp: string; email: string; website: string; address: string; payment_details: string; invoice_notes: string; logo_has_name: boolean }
export const EMPTY_PROFILE: AcademyProfile = { name: '', name_en: '', logo_url: '/logo.png', whatsapp: '', email: '', website: '', address: '', payment_details: '', invoice_notes: '', logo_has_name: true };
const KEYS = (k: string) => k === 'logo_has_name' || (FIELDS as readonly string[]).includes(k);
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
export function cleanProfile(input: unknown): AcademyProfile | null { return mergeProfile(EMPTY_PROFILE, input); }
/**
 * PATCH = دمج جزئي: بيبدأ من البروفايل المحفوظ، والحقل الغائب بيفضل زي ما هو.
 * (استبدال كامل كان بيمسح الاسم والتواصل واللوجو لما أي عميل يبعت حقل واحد بس، ويرجّع 200.)
 */
export function patchProfile(base: AcademyProfile, input: unknown): AcademyProfile | null { return mergeProfile(base, input); }
function mergeProfile(base: AcademyProfile, input: unknown): AcademyProfile | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  if (Object.keys(raw).some(k => !KEYS(k))) return null;
  const out = { ...base };
  if (raw.logo_has_name !== undefined) { if (typeof raw.logo_has_name !== 'boolean') return null; out.logo_has_name = raw.logo_has_name; }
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
/** اسم أول حقل غير صالح (للرسالة)، أو null لو كله سليم. بيشتغل في السيرفر والواجهة بنفس القواعد. */
export function profileProblem(input: unknown): keyof AcademyProfile | 'shape' | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return 'shape';
  const raw = input as Record<string, unknown>;
  if (Object.keys(raw).some(k => !KEYS(k))) return 'shape';
  if (raw.logo_has_name !== undefined && typeof raw.logo_has_name !== 'boolean') return 'logo_has_name';
  for (const f of FIELDS) {
    const one = cleanProfile({ [f]: raw[f] });
    if (raw[f] !== undefined && one === null) return f;
  }
  return cleanProfile(raw) ? null : 'shape';
}
