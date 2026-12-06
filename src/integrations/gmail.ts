// المرحلة ٤ — الإيميل عن طريق Gmail API (مجاني، حساب الأكاديمية). كل الكلام مع Gmail هنا بس، وبيتنادى من jobs بعد الطلب بس.
// الربط OAuth من شاشة الإعدادات (قاعدة v2.3) بصلاحية gmail.send بس (مبيقراش أي إيميل).
// مبنرجعش أي نص من جوجل في الأخطاء — أكواد ثابتة بس.

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

export class GmailError extends Error {
  constructor(readonly code: string, readonly retryable: boolean, readonly deliveryUncertain = false) { super(code); }
}
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
export interface GmailCredential { clientId: string; clientSecret: string; refreshToken: string }
export interface OutgoingEmail { fromAddress: string; fromName: string | null; to: string; subject: string; text: string; listUnsubscribe?: string | null }

export const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})+$/;

export function gmailConsentUrl(clientId: string, redirectUri: string, state: string): string {
  return AUTH_URL + '?' + new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: GMAIL_SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state });
}

async function call(fetcher: Fetcher, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let r: Response;
  try { r = await fetcher(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(20_000) }); } catch { throw new GmailError('network', true); }
  if (r.status >= 300 && r.status < 400) throw new GmailError('redirect', false);
  const text = await r.text().catch(() => '');
  let json: Record<string, unknown> = {};
  try { json = text ? JSON.parse(text) : {}; } catch { if (r.ok) throw new GmailError('invalid_response', true); }
  if (r.ok) return json;
  if (r.status === 400 && json.error === 'invalid_grant') throw new GmailError('invalid_grant', false);
  if (r.status === 400 || r.status === 401) throw new GmailError('unauthorized', false);
  if (r.status === 403) throw new GmailError('permission', false);
  if (r.status === 429) throw new GmailError('rate_limited', true);
  if (r.status >= 500) throw new GmailError('provider_' + r.status, true);
  throw new GmailError('rejected_' + r.status, false);
}

export async function gmailExchangeCode(clientId: string, clientSecret: string, code: string, redirectUri: string, fetcher: Fetcher = (u, i) => fetch(u, i)): Promise<string> {
  const r = await call(fetcher, TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' }).toString() });
  if (typeof r.refresh_token !== 'string' || !r.refresh_token) throw new GmailError('refresh_token_missing', false);
  if (typeof r.scope === 'string' && !r.scope.split(' ').includes(GMAIL_SCOPE)) throw new GmailError('scope_missing', false);
  return r.refresh_token;
}

/** هيدر RFC 2047 للعناوين اللي فيها حروف مش ASCII. */
const encodeHeader = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(new TextEncoder().encode(s)) + '?=';
function b64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const noCrlf = (s: string) => { if (/[\r\n]/.test(s)) throw new GmailError('invalid_header', false); return s; };

/** رسالة نص بسيط UTF-8. أي header فيه سطر جديد بيترفض (header injection). */
export function buildMime(m: OutgoingEmail): string {
  if (!EMAIL_RE.test(m.to) || !EMAIL_RE.test(m.fromAddress)) throw new GmailError('invalid_address', false);
  const from = m.fromName ? `${encodeHeader(noCrlf(m.fromName.replace(/["\\]/g, '')))} <${m.fromAddress}>` : m.fromAddress;
  const lines = [
    'From: ' + from,
    'To: ' + m.to,
    'Subject: ' + encodeHeader(noCrlf(m.subject)),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];
  if (m.listUnsubscribe) lines.push('List-Unsubscribe: <' + noCrlf(m.listUnsubscribe) + '>');
  const body = b64(new TextEncoder().encode(m.text.replace(/\r?\n/g, '\r\n'))).replace(/.{1,76}/g, '$&\r\n');
  return lines.join('\r\n') + '\r\n\r\n' + body;
}

export interface GmailClient { send(m: OutgoingEmail): Promise<{ id: string | null }> }

export function gmailClient(cred: GmailCredential, fetcher: Fetcher = (u, i) => fetch(u, i)): GmailClient {
  let token: string | null = null;
  async function accessToken() {
    if (token) return token;
    const r = await call(fetcher, TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: cred.clientId, client_secret: cred.clientSecret, refresh_token: cred.refreshToken, grant_type: 'refresh_token' }).toString() });
    if (typeof r.access_token !== 'string' || !r.access_token) throw new GmailError('invalid_response', true);
    token = r.access_token;
    return token;
  }
  return {
    async send(m) {
      const raw = b64(new TextEncoder().encode(buildMime(m))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const access = await accessToken();
      let r: Record<string, unknown>;
      try { r = await call(fetcher, SEND_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' }, body: JSON.stringify({ raw }) }); }
      catch (e) {
        if (e instanceof GmailError && e.retryable && e.code !== 'rate_limited') throw new GmailError(e.code, e.retryable, true);
        throw e;
      }
      return { id: typeof r.id === 'string' && /^[A-Za-z0-9]{1,64}$/.test(r.id) ? r.id : null };
    },
  };
}
