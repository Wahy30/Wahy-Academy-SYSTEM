// respond.io (CLAUDE.md §١٠): كل الكلام مع respond.io هنا بس. بيتنادى من jobs بعد الطلب — مفيش اتصال جوه طلب المستخدم.
// بيانات الربط (التوكن ومفتاح توقيع الـ webhook) بتيجي من شاشة الإعدادات مشفرة (قاعدة v2.3) — مفيش wrangler secret.
// TODO(أول webhook حقيقي): شكل الحمولة واسم الهيدر مأخوذين من أمثلة منشورة لـ respond.io (developers.respond.io مش متاح من بيئة البناء)؛
// الحالة في شاشة الربط بتقول «آخر webhook اتقبل» عشان يتأكد من أول رسالة حقيقية.
import { fromB64url, timingSafeEqual } from '../shared/crypto';

export const RESPONDIO_API_BASE = 'https://api.respond.io/v2';
export const RESPONDIO_SIGNATURE_HEADER = 'x-webhook-signature';

export class RespondioError extends Error {
  constructor(readonly code: string, readonly retryable: boolean) { super(code); }
}

export interface RespondioCredential { apiToken: string; channelId: number | null }

export type OutgoingMessage =
  | { type: 'text'; text: string }
  | { type: 'whatsapp_template'; name: string; languageCode: string; bodyParams?: string[] };

/** الـ transport بيتحقن في التيستات (fetch وهمي) — الإنتاج بيستخدم fetch العادي. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface RespondioClient {
  listChannels(): Promise<{ id: number; source: string; name: string }[]>;
  sendMessage(phoneE164: string, message: OutgoingMessage): Promise<{ messageId: string | null }>;
  updateLifecycle(phoneE164: string, lifecycleName: string): Promise<void>;
}

const E164 = /^\+[1-9]\d{6,14}$/;

export function respondioClient(cred: RespondioCredential, fetcher: Fetcher = (u, i) => fetch(u, i)): RespondioClient {
  async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    let res: Response;
    try {
      res = await fetcher(RESPONDIO_API_BASE + path, {
        method,
        headers: { Authorization: 'Bearer ' + cred.apiToken, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new RespondioError('network', true);
    }
    if (res.status === 401 || res.status === 403) throw new RespondioError('unauthorized', false);
    if (res.status === 404) throw new RespondioError('not_found', false);
    if (res.status === 429) throw new RespondioError('rate_limited', true);
    if (res.status >= 500) throw new RespondioError('provider_' + res.status, true);
    if (res.status >= 400) throw new RespondioError('rejected_' + res.status, false);
    const text = await res.text();
    if (!text) return null;
    try { return JSON.parse(text); } catch { throw new RespondioError('invalid_response', true); }
  }
  const identifier = (phone: string) => {
    if (!E164.test(phone)) throw new RespondioError('invalid_phone', false);
    return 'phone:' + encodeURIComponent(phone);
  };
  return {
    async listChannels() {
      const r = (await call('GET', '/space/channel?limit=20')) as { items?: { id?: unknown; source?: unknown; name?: unknown }[] } | null;
      return (r?.items ?? []).filter((c) => typeof c?.id === 'number').map((c) => ({ id: c.id as number, source: String(c.source ?? ''), name: String(c.name ?? '') }));
    },
    async sendMessage(phone, message) {
      const msg = message.type === 'text'
        ? { type: 'text', text: message.text }
        : {
            type: 'whatsapp_template',
            template: {
              name: message.name,
              languageCode: message.languageCode,
              ...(message.bodyParams?.length ? { components: [{ type: 'body', parameters: message.bodyParams.map((text) => ({ type: 'text', text })) }] } : {}),
            },
          };
      const r = (await call('POST', `/contact/${identifier(phone)}/message`, { ...(cred.channelId ? { channelId: cred.channelId } : {}), message: msg })) as { messageId?: unknown } | null;
      const id = r?.messageId;
      return { messageId: typeof id === 'number' || typeof id === 'string' ? String(id) : null };
    },
    async updateLifecycle(phone, name) {
      await call('POST', `/contact/${identifier(phone)}/lifecycle/update`, { name });
    },
  };
}

/** HMAC-SHA256 للـ body الخام بمفتاح توقيع الـ webhook، base64 (مقارنة بوقت ثابت). */
export async function verifyRespondioSignature(rawBody: Uint8Array, signature: string | null, signingKey: string): Promise<boolean> {
  if (!signature || signature.length > 200 || !signingKey) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(signingKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, rawBody));
  let given: Uint8Array;
  try {
    const s = signature.trim();
    given = /^[0-9a-f]{64}$/i.test(s) ? Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16))) : base64(s);
  } catch {
    return false;
  }
  return given.length === mac.length && timingSafeEqual(given, mac);
}

function base64(s: string): Uint8Array {
  const url = s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return fromB64url(url);
}

/** للتيستات بس: توقيع body بنفس الطريقة. */
export async function signRespondioBody(rawBody: string, signingKey: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(signingKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  let bin = '';
  for (const b of mac) bin += String.fromCharCode(b);
  return btoa(bin);
}

// ===== شكل الحمولة الداخلة (بيتقرا بحذر — أي حقل ناقص = الحدث بيتسجل ويتخطى) =====
export interface InboundEvent {
  kind: 'message_in' | 'message_out' | 'lifecycle' | 'other';
  eventId: string | null;
  externalMessageId: string | null;
  providerContactId: string | null;
  phone: string | null;
  firstName: string | null;
  channel: 'whatsapp' | 'instagram' | 'messenger' | 'other';
  messageType: string;
  text: string | null;
  at: string | null;
  fromApi: boolean;
  lifecycle: string | null;
  referral: { ctwaClid: string | null; adId: string | null; campaignId: string | null } | null;
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? String(v) : null);

function channelOf(source: unknown): InboundEvent['channel'] {
  const s = String(source ?? '').toLowerCase();
  if (s.includes('whatsapp')) return 'whatsapp';
  if (s.includes('instagram')) return 'instagram';
  if (s.includes('messenger') || s.includes('facebook')) return 'messenger';
  return s ? 'other' : 'whatsapp';
}

function timestamp(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const ms = v < 1e12 ? v * 1000 : v;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof v === 'string' && v) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  return null;
}

/** أي object جوه الرسالة فيه ctwa_clid أو source_id (Click-to-WhatsApp) — مكانه مش مؤكد، فبندور عليه في مكانين. */
function referralOf(...candidates: unknown[]): InboundEvent['referral'] {
  for (const c of candidates) {
    const r = obj(c);
    if (!r) continue;
    const ctwa = str(r.ctwa_clid ?? r.ctwaClid, 500);
    const ad = str(r.source_id ?? r.sourceId ?? r.ad_id ?? r.adId, 64);
    if (ctwa || ad) return { ctwaClid: ctwa, adId: ad, campaignId: str(r.campaign_id ?? r.campaignId, 64) };
  }
  return null;
}

export function parseInbound(payload: unknown): InboundEvent {
  const p = obj(payload) ?? {};
  const type = String(p.event_type ?? p.eventType ?? '');
  const contact = obj(p.contact) ?? {};
  const message = obj(p.message) ?? {};
  const inner = obj(message.message) ?? {};
  const channel = obj(p.channel) ?? {};
  const sender = obj(message.sender) ?? obj(p.sender) ?? {};
  const traffic = String(message.traffic ?? '');
  let kind: InboundEvent['kind'] = 'other';
  if (type === 'message.received' || (type.startsWith('message') && traffic === 'incoming')) kind = 'message_in';
  else if (type === 'message.sent' || (type.startsWith('message') && traffic === 'outgoing')) kind = 'message_out';
  else if (type === 'contact.lifecycle.updated' || type === 'contact.lifecycle_updated') kind = 'lifecycle';
  const lifecycle = obj(p.lifecycle);
  return {
    kind,
    eventId: str(p.event_id ?? p.eventId, 100),
    externalMessageId: str(message.messageId ?? message.id ?? inner.messageId, 100),
    providerContactId: str(contact.id ?? message.contactId, 64),
    phone: str(contact.phone, 32),
    firstName: str(contact.firstName ?? contact.first_name, 120),
    channel: channelOf(channel.source ?? message.channelSource ?? inner.channelSource),
    messageType: str(inner.type, 30) ?? 'text',
    text: str(inner.text, 4000),
    at: timestamp(message.timestamp ?? p.timestamp),
    fromApi: String(sender.source ?? '') === 'api',
    lifecycle: str(lifecycle?.name ?? contact.lifecycle ?? p.lifecycle, 60),
    referral: referralOf(inner.referral, message.referral, obj(inner.context)?.referral, contact.referral),
  };
}
