// توكن التحديث (expected_updated_at) الناقص: رسالة واحدة وسبب واحد لكل المسارات.
// 7 ديسمبر 2026 (ميوس): كان كل مسار بيرمي نص إنجليزي داخلي، وبعدها استخدمت field_unknown اللي نصها واجهة.
import { ApiError } from '../contracts/api';
import { REASON_TEXT } from './reason-text';

export function requireExpectedUpdatedAt(v: unknown, field = 'expected_updated_at'): string {
  if (typeof v !== 'string' || !v) throw new ApiError('validation', REASON_TEXT.expected_updated_at_required, 'expected_updated_at_required', field);
  return v;
}
