// ميتا — Conversions API (CAPI) والجماهير (المرحلة ٣ — CLAUDE.md §١٠). كل الكلام مع ميتا للتحويلات والجماهير هنا بس.
// بيتنادى من jobs بعد الطلب بس — مفيش اتصال جوه طلب المستخدم.
// البيانات اللي بتطلع: رقم وإيميل ولي الأمر مُطبَّعين ومشفرين SHA-256 + ctwa_clid (معرّف الضغطة على الإعلان) + قيمة الدفع وعملته.
// **ممنوع أي بيانات عن الطفل** — الـ builder هنا مبياخدش غير الحقول دي، والتيست بيتأكد من شكل الـ payload بالظبط.
// TODO(أول إرسال حقيقي): أسماء الأحداث القياسية لقناة business_messaging من وثائق ميتا العامة؛ أول تشغيل يتعمل بـ test_event_code
// من Events Manager عشان نتأكد إن الأحداث بتتقبل قبل التشغيل الفعلي.
import { sha256Hex } from '../shared/crypto';

export const META_CAPI_DEFAULT_VERSION = 'v21.0';
export const META_GRAPH_BASE = 'https://graph.facebook.com/';

export class MetaCapiError extends Error {
  constructor(readonly code: string, readonly retryable: boolean) { super(code); }
}

/** مفاتيح ثابتة في الكود (CLAUDE.md §٤ قواعد التوسع) — الاسم اللي بيتبعت لميتا من settings مع قيمة افتراضية. */
export const CAPI_EVENT_KEYS = ['qualified', 'trial_booked', 'trial_attended', 'paid'] as const;
export type CapiEventKey = (typeof CAPI_EVENT_KEYS)[number];
export const DEFAULT_CAPI_EVENT_NAMES: Record<CapiEventKey, string> = {
  qualified: 'QualifiedLead',
  trial_booked: 'Schedule',
  trial_attended: 'CompleteRegistration',
  paid: 'Purchase',
};

/** تطبيع ميتا: الإيميل trim + lowercase؛ الرقم أرقام بس بكود الدولة (من غير +). */
export function normalizeEmail(email: string | null | undefined): string | null {
  const e = (email ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}
export function normalizePhoneForMeta(e164: string | null | undefined): string | null {
  const d = (e164 ?? '').replace(/[^0-9]/g, '');
  return d.length >= 7 && d.length <= 15 && !d.startsWith('0') ? d : null;
}
export async function hashedIdentity(input: { email: string | null; phoneE164: string | null }): Promise<{ em: string | null; ph: string | null }> {
  const e = normalizeEmail(input.email), p = normalizePhoneForMeta(input.phoneE164);
  return { em: e ? await sha256Hex(e) : null, ph: p ? await sha256Hex(p) : null };
}

/** كل اللي الـ builder بياخده — مفيش حقل لطفل أو اسم أو ملاحظة. */
export interface CapiEventInput {
  eventId: string;
  eventName: string;
  eventTime: Date;
  em: string | null;
  ph: string | null;
  ctwaClid: string | null;
  /** WhatsApp Business Account ID — مطلوب مع ctwa_clid لقناة business_messaging. */
  wabaId: string | null;
  valueMinor: number | null;
  currency: string | null;
}

export function buildCapiEvent(e: CapiEventInput): Record<string, unknown> {
  const user_data: Record<string, unknown> = {};
  if (e.em) user_data.em = [e.em];
  if (e.ph) user_data.ph = [e.ph];
  const messaging = !!(e.ctwaClid && e.wabaId);
  if (messaging) { user_data.ctwa_clid = e.ctwaClid; user_data.whatsapp_business_account_id = e.wabaId; }
  const out: Record<string, unknown> = {
    event_name: e.eventName,
    event_time: Math.floor(e.eventTime.getTime() / 1000),
    event_id: e.eventId,
    action_source: messaging ? 'business_messaging' : 'system_generated',
    user_data,
  };
  if (messaging) out.messaging_channel = 'whatsapp';
  if (e.valueMinor !== null && e.currency) out.custom_data = { value: e.valueMinor / 100, currency: e.currency.toUpperCase() };
  return out;
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface MetaCapiCredential { accessToken: string; datasetId: string; graphVersion: string }

export interface MetaCapiClient {
  /** فحص الـ dataset والتوكن (GET على الـ dataset). */
  testDataset(): Promise<void>;
  sendEvents(events: Record<string, unknown>[], testEventCode: string | null): Promise<{ eventsReceived: number; traceId: string | null }>;
  /** استبدال كامل لأعضاء جمهور (usersreplace) على دفعات في session واحدة. */
  replaceAudienceBatch(audienceId: string, rows: [string, string][], session: { id: number; seq: number; last: boolean; estimatedTotal: number }): Promise<{ received: number }>;
  /** إزالة أعضاء من الجمهور: DELETE على users edge بنفس شكل الحمولة (hashes بس). */
  removeAudienceBatch(audienceId: string, rows: [string, string][]): Promise<{ received: number }>;
}

const ID = /^[0-9]{1,32}$/;
export const validGraphVersion = (v: unknown): v is string => typeof v === 'string' && /^v[1-9][0-9]{0,2}\.0$/.test(v);

export function metaCapiClient(cred: MetaCapiCredential, fetcher: Fetcher = (u, i) => fetch(u, i)): MetaCapiClient {
  if (!ID.test(cred.datasetId) || !validGraphVersion(cred.graphVersion)) throw new MetaCapiError('invalid_config', false);
  const base = META_GRAPH_BASE + cred.graphVersion + '/';
  async function call(method: 'GET' | 'POST' | 'DELETE', path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
    let res: Response;
    try {
      // التوكن في الـ body/الهيدر مش في الـ URL (عشان ميتسجلش في أي log).
      res = await fetcher(base + path, {
        method,
        redirect: 'manual',
        headers: { Authorization: 'Bearer ' + cred.accessToken, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new MetaCapiError('network', true);
    }
    let json: Record<string, unknown> = {};
    const text = await res.text().catch(() => '');
    if (text.length > 64 * 1024) throw new MetaCapiError('invalid_response', true);
    try { json = text ? JSON.parse(text) : {}; } catch { if (res.ok) throw new MetaCapiError('invalid_response', true); }
    if (res.status >= 300 && res.status < 400) throw new MetaCapiError('redirect', false);
    if (!res.ok) {
      const err = (json.error && typeof json.error === 'object' ? json.error : {}) as Record<string, unknown>;
      const code = Number.isSafeInteger(err.code) ? (err.code as number) : null;
      // 190 = توكن منتهي/ملغي · 10/200 = صلاحيات · 100 = باراميتر غلط · 4/17/32/613 = rate limit.
      if (code === 190 || res.status === 401) throw new MetaCapiError('unauthorized', false);
      if (code === 10 || (code !== null && code >= 200 && code < 300) || res.status === 403) throw new MetaCapiError('permission', false);
      if (code === 4 || code === 17 || code === 32 || code === 613 || res.status === 429) throw new MetaCapiError('rate_limited', true);
      if (res.status >= 500) throw new MetaCapiError('provider_' + res.status, true);
      throw new MetaCapiError('rejected' + (code === null ? '' : '_' + code), false);
    }
    return json;
  }
  // تأكيد صريح بس (مراجعة 28 H2 + مراجعة 29 H1): لازم num_received رقم صحيح من نوع number مطابق لحجم الدفعة بالظبط.
  // null بيعدي كـ 0 والنص بيعدي كرقم مع Number()، والعدد الأعلى من الدفعة غامض برضه — كله invalid_response قابل لإعادة المحاولة والدليل بيفضل.
  const exactAck = (r: Record<string, unknown>, batchSize: number): { received: number } => {
    const n = r.num_received;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n !== batchSize) throw new MetaCapiError('invalid_response', true);
    return { received: n };
  };
  return {
    async testDataset() {
      const r = await call('GET', cred.datasetId + '?fields=id');
      if (String(r.id ?? '') !== cred.datasetId) throw new MetaCapiError('dataset_mismatch', false);
    },
    async sendEvents(events, testEventCode) {
      if (!events.length) return { eventsReceived: 0, traceId: null };
      const r = await call('POST', cred.datasetId + '/events', { data: events, ...(testEventCode ? { test_event_code: testEventCode } : {}) });
      const n = Number(r.events_received);
      if (!Number.isSafeInteger(n)) throw new MetaCapiError('invalid_response', true);
      return { eventsReceived: n, traceId: typeof r.fbtrace_id === 'string' ? r.fbtrace_id.slice(0, 64) : null };
    },
    async replaceAudienceBatch(audienceId, rows, session) {
      if (!ID.test(audienceId)) throw new MetaCapiError('invalid_audience', false);
      const r = await call('POST', audienceId + '/usersreplace', {
        payload: { schema: ['EMAIL', 'PHONE'], data: rows },
        session: { session_id: session.id, batch_seq: session.seq, last_batch_flag: session.last, estimated_num_total: session.estimatedTotal },
      });
      return exactAck(r, rows.length);
    },
    async removeAudienceBatch(audienceId, rows) {
      if (!ID.test(audienceId)) throw new MetaCapiError('invalid_audience', false);
      const r = await call('DELETE', audienceId + '/users', { payload: { schema: ['EMAIL', 'PHONE'], data: rows } });
      return exactAck(r, rows.length);
    },
  };
}
