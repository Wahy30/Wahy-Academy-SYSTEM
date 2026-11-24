// عميل الـ API: same-origin /api بس (قرار المالك) — الكوكي HttpOnly، الواجهة مبتلمسهوش.
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  if (!res.ok) throw new HttpError(res.status, data?.error?.code ?? 'internal', data?.error?.message ?? res.statusText);
  return data as T;
}

export type Role = 'owner' | 'admin' | 'marketing' | 'sales' | 'coordinator' | 'teacher';
export const ROLE_LABELS: Record<Role, string> = {
  owner: 'المالك',
  admin: 'الإدارة',
  marketing: 'التسويق',
  sales: 'المبيعات والمتابعة',
  coordinator: 'التنسيق',
  teacher: 'المدرس',
};

export interface Me {
  user: { id: string; name: string; username: string; role: Role; totp_enabled: boolean; mfa_required: boolean };
  permissions: string[];
}

/** رسالة عربي لأي خطأ. */
export function errorText(e: unknown): string {
  if (e instanceof HttpError) {
    if (e.code === 'rate_limited') return 'محاولات غلط كتير. استنى ١٥ دقيقة وجرّب تاني.';
    if (e.code === 'unauthorized') return 'البيانات غلط.';
    if (e.code === 'forbidden') return 'مش مسموحلك.';
    if (e.code === 'conflict') return 'البيانات اتغيرت أو موجودة قبل كده. حدّث الصفحة.';
    if (e.code === 'validation') return `البيانات مش مظبوطة: ${e.message}`;
  }
  return 'حصلت مشكلة. جرّب تاني.';
}
