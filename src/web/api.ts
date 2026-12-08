// Same-origin /api; the HttpOnly session cookie is never read by the client.
import { clearResourceCache } from './resource-cache';
import { API_ERROR_CODES, type ApiErrorCode, type ApiErrorCounts } from '../contracts/api';
// صياغة الأعداد المتأثرة مصدرها واحد (`countsText`) — نفس الجملة اللي السيرفر بيركّبها في نص الخطأ.
import { countsText } from '../shared/reason-text';
import type { Permission, Scope } from '../contracts/permissions';
import { errorText as coreErrorText, FORBIDDEN_TEXT, READ_FAIL_TEXT, READ_OFFLINE_TEXT, reasonText, type ErrorDetails } from './error-text';

// مسار الرسائل انتقل لـ src/web/error-text.ts (مرحلة D) — التصدير من هنا بيفضل زي ما هو للشاشات.
export { FORBIDDEN_TEXT, READ_FAIL_TEXT, READ_OFFLINE_TEXT };
// The one server reason a 403 may map to client text (maker-checker); any other 403 text is never shown.
export const MAKER_CHECKER_REASON = 'المنشئ لا يعتمد بنفسه';
/** exact server text when the payment's recorder tries to reverse it (also reached by voiding a paid invoice) */
export const REVERSAL_SELF_REASON = 'مسجل السداد لا يعكسه بنفسه';
const safeCode = (value: unknown): ApiErrorCode => typeof value === 'string' && (API_ERROR_CODES as readonly string[]).includes(value) ? value as ApiErrorCode : 'internal';
/** الأعداد المتأثرة من `counts`: أرقام موجبة بس؛ أي نوع تاني بيتشال قبل ما يوصل للشاشة. */
const countsFrom = (value: unknown): ApiErrorCounts | undefined => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, number> = {};
  for (const [key, n] of Object.entries(value as Record<string, unknown>)) if (typeof n === 'number' && Number.isFinite(n) && n > 0) out[key] = n;
  return Object.keys(out).length > 0 ? out as ApiErrorCounts : undefined;
};
/** جملة واحدة لكل الشاشات: النص الأصلي + «المتأثر بالمنع: 96 حصة و26 اشتراك.» */
const withCounts = (text: string, counts: ApiErrorCounts | undefined): string => {
  const clause = countsText(counts);
  return clause === '' ? text : `${text} المتأثر بالمنع: ${clause}.`;
};
/**
 * ٤٠٩ «حد تاني عدّل» هو الوحيد اللي بيتعمله إعادة تحميل وتحديث تلقائي.
 * ٤٠٩ بسبب منظم (`teacher_unavailable`، `last_owner`…) منع قاعدة عمل مقصود — نصه بيتعرض زي ما هو، ومفيش حاجة اتغيّرت.
 */
export function isStaleConflict(e: unknown): boolean {
  return e instanceof HttpError && e.status === 409 && (e.reason === undefined || e.reason === 'record_changed');
}

export class HttpError extends Error {
  readonly code: ApiErrorCode;
  constructor(readonly status: number, code: unknown, _ignoredServerMessage?: string, readonly safeConflictMessage?: string, readonly businessText?: string, readonly field?: string, /** سبب السيرفر المنظم (reason) زي ما جه — أدق من كود HTTP، والواجهة بتعرض نصه من السجل. */ readonly reason?: string, /** تفاصيل السيرفر المنظمة (رقم المستند المانع…) — الحقيقة اللي كانت بتضيع قبل كده. */ readonly details?: ErrorDetails, /** الأعداد المتأثرة من `counts` (حصص/اشتراكات/تجارب) — بتركّب منها جملة «المتأثر بالمنع». */ readonly counts?: ApiErrorCounts) {
    const safe = safeCode(code);
    super(businessText ?? coreErrorText({ code: safe })); this.code = safe;
  }
}
// قرار أحمد 4 Dec 2026: نص قاعدة العمل العربي اللي السيرفر بيرجعه (400/409) بيتعرض زي ما هو؛
// الرسالة العامة بتفضل للحالات اللي السيرفر مش بيرجع فيها سبب. أي نص مش عربي (كود داخلي إنجليزي) ميظهرش.
// E-3 (جرد رسائل الخطأ §6): 403 كمان — الرسالة العربية المكتوبة في المسار (مين بس اللي يقدر يعمل الإجراء)
// كانت بتتلغي والواجهة تعرض النص العام. الفلتر العربي وحد الـ300 حرف لسه شغالين.
/** نيّة الطلب: طلب دخول أو تحقق (`/auth/*`)، ولا طلب على جلسة قايمة. */
export type RequestIntent = 'auth' | 'session';
// 8 ديسمبر 2026 (WAHY-QA-001): الحالة لوحدها مش كفاية، لأن نفس الحالة معناها مختلف حسب الطلب.
// 401 على /auth/* معناها «بيانات الدخول غلط» والسيرفر بيبعت نصها العربي للموظف، فبيوصل زي ما هو.
// و401 على أي مسار تاني معناها «الجلسة انتهت» — النص الثابت بتاعها هو الصح، ونص السيرفر فيها مش للموظف.
// 429 كمان: السيرفر بيقول مدة قفل الحساب، والنص العام بيضيّع المدة.
const BUSINESS_MESSAGE_RULES: Record<number, RequestIntent | 'any'> = { 400: 'any', 401: 'auth', 403: 'any', 409: 'any', 429: 'any' };
export function businessMessage(status: number, detail: unknown, intent: RequestIntent = 'session'): string | undefined {
  const rule = BUSINESS_MESSAGE_RULES[status];
  if (rule === undefined || (rule !== 'any' && rule !== intent)) return undefined;
  if (typeof detail !== 'string') return undefined;
  const text = detail.trim();
  if (!text || text.length > 300 || !/[\u0600-\u06FF]/.test(text)) return undefined;
  return text;
}
export class RequestError extends Error {
  constructor() { super('حصلت مشكلة في الاتصال. جرّب تاني.'); }
}
let sessionGeneration = 0;
const expiredListeners = new Set<() => void>();
export function advanceApiSession() { sessionGeneration++; clearResourceCache(); }
export const apiSessionGeneration = () => sessionGeneration;
export function onSessionExpired(listener: () => void) { expiredListeners.add(listener); return () => { expiredListeners.delete(listener); }; }

export async function api<T>(method: string, path: string, body?: unknown, signal?: AbortSignal, conflictMessages?: Readonly<Record<string,string>>): Promise<T> {
  const generation = sessionGeneration;
  let res: Response;
  try {
    // `credentials`/`cache` مش موجودين في RequestInit بتاع العامل (workers-types)، والملف ده بيتقرا من الاتنين
    // (الواجهة والطبقة المشتركة). الكاست بيوصف الشكل اللي بنبعته فعلًا للمتصفح من غير ما نضعّف نوع الرد.
    res = await fetch('/api' + path, {
      method, credentials: 'same-origin', cache: 'no-store', signal,
      // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
      headers: body === undefined && ['GET','HEAD'].includes(method.toUpperCase()) ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    } as RequestInit);
  } catch { throw new RequestError(); }
  const data = await res.json().catch(() => null) as { error?: { code?: unknown; message?: unknown; reason?: unknown; field?: unknown; details?: unknown; counts?: unknown } } | null;
  if (!res.ok) {
    const code = res.status === 401 ? 'unauthorized' : safeCode(data?.error?.code);
    const intent: RequestIntent = path.startsWith('/auth/') ? 'auth' : 'session';
    if (res.status === 401 && intent === 'session' && generation === sessionGeneration && !signal?.aborted) {
      for (const listener of expiredListeners) listener();
    }
    // Optional exact allowlist supplied by the caller; never keep or display the raw server message.
    const detail=data?.error?.message, reasonCode=data?.error?.reason;
    // E-8: السيرفر بقى يبعت سبب منظم، فالمطابقة بتبدأ بالسبب (reason) وبعدها بالنص القديم للتوافق الخلفي — بدل ما نستنى نص إنجليزي قديم مبقاش يوصل.
    const mapKey=(res.status===409&&code==='conflict')||(res.status===403&&code==='forbidden'&&(detail===MAKER_CHECKER_REASON||detail===REVERSAL_SELF_REASON||reasonCode===MAKER_CHECKER_REASON||reasonCode===REVERSAL_SELF_REASON))?[reasonCode,detail,typeof detail==='string'?detail.replace(/\s*\([^)]*\)\s*$/,''):undefined].find(k=>typeof k==='string'&&conflictMessages&&Object.hasOwn(conflictMessages,k)):undefined;
    const mapped=typeof mapKey==='string'&&conflictMessages?conflictMessages[mapKey]:undefined;
    // قرار أحمد 4 Dec 2026: سبب منظم من السيرفر ← نص عربي فيه السبب وخطوة الإصلاح، وبعده النص العربي الحالي، وبعده الرسالة العامة.
    const reason = reasonText(data?.error?.reason, data?.error?.field);
    // QA 5 ديسمبر: رسالة الـAPI المفصّلة (اسم المصدر/اسم الموظف) هي اللي تظهر زي ما هي، والقاموس احتياطي — نفس ترتيب errorBody على السيرفر.
    const detailed = businessMessage(res.status, detail, intent);
    const field = typeof data?.error?.field === 'string' ? data.error.field : undefined;
    // تفاصيل السيرفر (`details`): رقم المستند المانع مثلًا. نصوص بس، وأي نوع تاني بيتشال.
    const rawDetails = data?.error?.details;
    const details = rawDetails !== null && typeof rawDetails === 'object' && !Array.isArray(rawDetails)
      ? Object.fromEntries(Object.entries(rawDetails as Record<string, unknown>).filter(([, value]) => typeof value === 'string')) as Record<string, string>
      : undefined;
    // الأعداد المتأثرة بتتقرا من `counts` وبتتضاف لنفس النص — من غيرها «96 حصة» كانت بتضيع في الطريق للشاشة.
    const counts = countsFrom(data?.error?.counts);
    const mappedText = mapped === undefined ? undefined : withCounts(mapped, counts);
    const businessBase = mapped === undefined ? detailed ?? reason : undefined;
    // السبب المنظم بيتحفظ زي ما جه (مش بس اللي ليه نص في السجل) — عليه بيتحدد تعارض نسخة ولا منع قاعدة عمل.
    const rawReason = typeof data?.error?.reason === 'string' ? data.error.reason : undefined;
    throw new HttpError(res.status, code, undefined, mappedText, businessBase === undefined ? undefined : withCounts(businessBase, counts), field, rawReason, details, counts);
  }
  if (data === null) throw new RequestError();
  return data as T;
}

export type Role = 'owner' | 'admin' | 'accountant' | 'marketing' | 'sales' | 'coordinator' | 'teacher';
export const ROLE_LABELS: Record<Role, string> = {
  owner: 'المالك', admin: 'الإدارة', accountant: 'المحاسب', marketing: 'التسويق', sales: 'المبيعات والمتابعة', coordinator: 'التنسيق', teacher: 'المدرس',
};
export interface Me {
  user: { id: string; name: string; username: string; role: Role; totp_enabled: boolean; mfa_required: boolean };
  permissions: string[];
  /** Effective server scopes; absent only for compatibility with older responses. */
  scopes?: Partial<Record<Permission,Scope>>;
}
/** Never display arbitrary server, transport, or exception text. */
export function errorText(e: unknown): string {
  if (e instanceof HttpError) return coreErrorText({
    status: e.status, code: e.code, businessText: e.businessText, details: e.details,
    screenText: ((e.status === 409 && e.code === 'conflict') || (e.status === 403 && e.code === 'forbidden')) ? e.safeConflictMessage : undefined,
  });
  if (e instanceof RequestError) return coreErrorText({ network: true });
  return coreErrorText({});
}
export function readErrorText(e: unknown): string {
  if (e instanceof HttpError) return coreErrorText({ read: true, status: e.status, code: e.code, businessText: e.businessText, details: e.details });
  if (e instanceof RequestError) return coreErrorText({ read: true, network: true });
  return errorText(e);
}
