// الحقول الشخصية (CLAUDE.md §١١ «طلب مسح بيانات»: الاسم والأرقام والإيميل ونصوص الرسايل).
// مصدر واحد لـ: إخفاء الهوية (audit_log/events/jobs) + منع البيانات الشخصية في حمولة الأحداث والـ jobs.
// المطابقة بالمفتاح بالظبط، على أي مستوى (متداخل أو جوه مصفوفة).
// أعمدة الجداول الشخصية بتيجي تلقائي من سجل الخصوصية (privacy.ts) — هنا المفاتيح العامة اللي ممكن تظهر في أي payload.
import { REGISTRY_PERSONAL_COLUMNS } from './privacy';

const GENERIC_PERSONAL_KEYS = [
  // أسماء
  'parent_name',
  'name',
  'full_name',
  'first_name',
  'last_name',
  'child_name',
  'teacher_name',
  // أرقام وتواصل
  'email',
  'phone',
  'phone_e164',
  'parent_phone',
  'mobile',
  'whatsapp',
  'address',
  // المدينة/الولاية (مراجعة الأمان نقطة ٤) — مع الاسم بتحدد الشخص
  'state_city',
  // معرّف ميتا للنقرة مربوط بالشخص (مراجعة PR #4 نقطة ٢)
  'ctwa_clid',
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Integration credentials must never become event/job fields.
  'access_token', 'account_ciphertext', 'token_ciphertext', 'credential_ciphertext',
  // نصوص حرة ونصوص الرسايل
  'notes',
  'note',
  'body',
  'text',
  'message',
  'message_text',
  'raw_text',
  'teacher_notes',
  'answer',
  'next_step',
] as const;

export const PERSONAL_FIELDS: readonly string[] = [...new Set<string>([...GENERIC_PERSONAL_KEYS, ...REGISTRY_PERSONAL_COLUMNS])];

const SET = new Set<string>(PERSONAL_FIELDS);

/** أول مسار لمفتاح شخصي جوه القيمة (لأي عمق)، أو null. */
export function findPersonalKey(v: unknown, fields: ReadonlySet<string> = SET, path = '$'): string | null {
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const hit = findPersonalKey(v[i], fields, `${path}[${i}]`);
      if (hit) return hit;
    }
  } else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (fields.has(k)) return `${path}.${k}`;
      const hit = findPersonalKey(x, fields, `${path}.${k}`);
      if (hit) return hit;
    }
  }
  return null;
}
