// عقد الـ API (CLAUDE.md §٤ قواعد التوسع ٣ و§١١ الدخول).
// قرار المالك: الـ API على نفس دومين الواجهة (same-origin /api) — مفيش CORS خالص.
import type { Role, Ulid } from './types';
import type { Permission, Scope } from './permissions';

/** كل الـ routes تحت البادئة دي. */
export const API_PREFIX = '/api';

/**
 * كوكي الجلسة. `__Host-` بيجبر Secure + Path=/ + من غير Domain (مربوط بنفس الأصل بالظبط).
 * الجلسة نفسها (user_sessions، الانتهاء، rate limit، 2FA) — مهمة ٢.
 */
export const SESSION_COOKIE = {
  name: '__Host-wahy_session',
  httpOnly: true,
  secure: true,
  sameSite: 'Lax',
  path: '/',
} as const;

/** الأدوات الخارجية (respond.io وغيره) بـ `Authorization: Bearer <api_token>` — مش كوكي. */
export const SERVICE_TOKEN_SCHEME = 'Bearer';

/** مين بيكلم الـ API. */
export type Principal =
  | { kind: 'user'; userId: Ulid; role: Role }
  | { kind: 'service'; tokenId: Ulid; scopes: Permission[] };

/** اللي الـ RBAC middleware بيحطه في الـ context لكل طلب مسموح. */
export interface Authorization {
  principal: Principal;
  permission: Permission;
  scope: Scope;
}

/** شكل أي خطأ من الـ API. */
export const API_ERROR_CODES = [
  'unauthorized', // 401 — مفيش دخول
  'forbidden', // 403 — الدور مش مسموحله
  'csrf', // 403 — طلب كتابة من أصل تاني
  'not_found', // 404
  'validation', // 400
  'conflict', // 409
  'rate_limited', // 429
  'internal', // 500
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string };
}

export const API_ERROR_STATUS: Record<ApiErrorCode, 400 | 401 | 403 | 404 | 409 | 429 | 500> = {
  unauthorized: 401,
  forbidden: 403,
  csrf: 403,
  not_found: 404,
  validation: 400,
  conflict: 409,
  rate_limited: 429,
  internal: 500,
};

/** ترميه من أي handler والـ app بيحوله للشكل الموحد. */
export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string = code,
  ) {
    super(message);
  }
}
