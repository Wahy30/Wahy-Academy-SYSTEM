// المرحلة ٤ — لينكات الدفع عن طريق PayPal Invoicing v2. كل الكلام مع PayPal هنا بس، وبيتنادى من jobs بعد الطلب بس.
// ليه Invoicing مش Checkout: الفاتورة عند PayPal ليها صفحة دفع (payer view) من غير ما نحتاج capture من عندنا،
// والدفع بيتأكد بقراءة حالة الفاتورة من PayPal نفسه (مصدر موثوق) — مش من redirect المتصفح ولا من body الـ webhook.
// البيانات اللي بتطلع لـ PayPal: رقم فاتورتنا الداخلي، المبلغ والعملة، ووصف عام. **مفيش اسم ولا إيميل ولا رقم ولا أي بيانات طفل.**
// TODO(أول تشغيل حقيقي): يتجرب على sandbox الأول (الإعداد الافتراضي) قبل live.

export const PAYPAL_BASE = { sandbox: 'https://api-m.sandbox.paypal.com', live: 'https://api-m.paypal.com' } as const;
export type PayPalMode = keyof typeof PAYPAL_BASE;

export class PayPalError extends Error {
  constructor(readonly code: string, readonly retryable: boolean) { super(code); }
}
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
export interface PayPalCredential { clientId: string; secret: string; mode: PayPalMode }

/** حالة الفاتورة عند PayPal زي ما احنا محتاجينها. */
export interface PayPalInvoiceState {
  status: string;
  paid: { amountMinor: number; currency: string; txnId: string | null } | null;
}

export interface PayPalClient {
  test(): Promise<void>;
  /** بيعمل فاتورة draft ويبعتها من غير إيميل (send_to_recipient=false) ويرجع لينك صفحة الدفع. */
  createInvoiceLink(input: { invoiceNumber: string; amountMinor: number; currency: 'USD'; description: string; note: string }): Promise<{ providerInvoiceId: string; url: string }>;
  getInvoice(providerInvoiceId: string): Promise<PayPalInvoiceState>;
  cancelInvoice(providerInvoiceId: string): Promise<void>;
}

const PROVIDER_ID = /^[A-Za-z0-9-]{4,64}$/;
export const validClientId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{20,128}$/.test(v);
export const validSecret = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{20,128}$/.test(v);

/** "120.50" ← 12050. ممنوع float: بنقرا النص بنفسنا. */
export function parseMoney(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{1,9}(\.\d{1,2})?$/.test(v)) return null;
  const [w, f = ''] = v.split('.');
  return Number(w) * 100 + Number(f.padEnd(2, '0'));
}
export const formatMoney = (minor: number) => Math.floor(minor / 100) + '.' + String(minor % 100).padStart(2, '0');

/** اللينك لازم يكون صفحة PayPal نفسها (مفيش لينك لدومين تاني يتبعت لولي الأمر). */
export function trustedPayerUrl(u: unknown, mode: PayPalMode): string | null {
  if (typeof u !== 'string' || u.length > 500) return null;
  try {
    const url = new URL(u);
    const host = mode === 'live' ? 'www.paypal.com' : 'www.sandbox.paypal.com';
    return url.protocol === 'https:' && url.hostname === host && !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}

export function paypalClient(cred: PayPalCredential, fetcher: Fetcher = (u, i) => fetch(u, i)): PayPalClient {
  if (!validClientId(cred.clientId) || !validSecret(cred.secret) || !(cred.mode in PAYPAL_BASE)) throw new PayPalError('invalid_config', false);
  const base = PAYPAL_BASE[cred.mode];
  let token: string | null = null;

  async function raw(url: string, init: RequestInit): Promise<{ status: number; json: Record<string, unknown> }> {
    let res: Response;
    try { res = await fetcher(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(20_000) }); } catch { throw new PayPalError('network', true); }
    if (res.status >= 300 && res.status < 400) throw new PayPalError('redirect', false);
    const text = await res.text().catch(() => '');
    if (text.length > 256 * 1024) throw new PayPalError('invalid_response', true);
    let json: Record<string, unknown> = {};
    try { json = text ? JSON.parse(text) : {}; } catch { if (res.ok) throw new PayPalError('invalid_response', true); }
    return { status: res.status, json };
  }
  function fail(status: number, json: Record<string, unknown>): never {
    // مبنرجعش نص PayPal أبدًا — كود ثابت بس.
    const name = typeof json.name === 'string' && /^[A-Z_]{3,60}$/.test(json.name) ? json.name.toLowerCase() : null;
    if (status === 401) throw new PayPalError('unauthorized', false);
    if (status === 403) throw new PayPalError('permission', false);
    if (status === 404) throw new PayPalError('not_found', false);
    if (status === 429) throw new PayPalError('rate_limited', true);
    if (status >= 500) throw new PayPalError('provider_' + status, true);
    throw new PayPalError('rejected' + (name ? '_' + name.slice(0, 60) : '_' + status), false);
  }
  async function accessToken(): Promise<string> {
    if (token) return token;
    const r = await raw(base + '/v1/oauth2/token', {
      method: 'POST',
      headers: { Authorization: 'Basic ' + btoa(cred.clientId + ':' + cred.secret), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: 'grant_type=client_credentials',
    });
    if (r.status !== 200) fail(r.status, r.json);
    if (typeof r.json.access_token !== 'string' || !r.json.access_token) throw new PayPalError('invalid_response', true);
    token = r.json.access_token;
    return token;
  }
  async function call(method: 'GET' | 'POST', path: string, body?: unknown, prefer = false) {
    const t = await accessToken();
    const r = await raw(base + path, {
      method,
      headers: { Authorization: 'Bearer ' + t, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(prefer ? { Prefer: 'return=representation' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (r.status < 200 || r.status >= 300) fail(r.status, r.json);
    return r.json;
  }
  const id = (v: string) => { if (!PROVIDER_ID.test(v)) throw new PayPalError('invalid_invoice', false); return encodeURIComponent(v); };

  return {
    async test() { await accessToken(); },
    async createInvoiceLink(input) {
      if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new PayPalError('invalid_amount', false);
      const draft = await call('POST', '/v2/invoicing/invoices', {
        detail: { invoice_number: input.invoiceNumber, currency_code: input.currency, note: input.note.slice(0, 200) },
        items: [{ name: input.description.slice(0, 200), quantity: '1', unit_amount: { currency_code: input.currency, value: formatMoney(input.amountMinor) } }],
        configuration: { allow_tip: false, partial_payment: { allow_partial_payment: false } },
      }, true);
      let invoiceId = typeof draft.id === 'string' ? draft.id : null;
      if (!invoiceId && Array.isArray(draft.links)) {
        const self = (draft.links as { rel?: unknown; href?: unknown }[]).find((l) => l.rel === 'self');
        const m = typeof self?.href === 'string' ? /\/v2\/invoicing\/invoices\/([A-Za-z0-9-]{4,64})$/.exec(self.href) : null;
        invoiceId = m?.[1] ?? null;
      }
      if (!invoiceId || !PROVIDER_ID.test(invoiceId)) throw new PayPalError('invalid_response', true);
      const sent = await call('POST', '/v2/invoicing/invoices/' + id(invoiceId) + '/send', { send_to_invoicer: false, send_to_recipient: false });
      let url = trustedPayerUrl(sent.href, cred.mode);
      if (!url && Array.isArray(sent.links)) url = trustedPayerUrl((sent.links as { rel?: unknown; href?: unknown }[]).find((l) => l.rel === 'payer-view')?.href, cred.mode);
      if (!url) {
        const full = await call('GET', '/v2/invoicing/invoices/' + id(invoiceId));
        const meta = (full.detail && typeof full.detail === 'object' ? (full.detail as Record<string, unknown>).metadata : null) as Record<string, unknown> | null;
        url = trustedPayerUrl(meta?.recipient_view_url, cred.mode);
      }
      if (!url) throw new PayPalError('no_payer_link', true);
      return { providerInvoiceId: invoiceId, url };
    },
    async getInvoice(providerInvoiceId) {
      const r = await call('GET', '/v2/invoicing/invoices/' + id(providerInvoiceId));
      const status = typeof r.status === 'string' && /^[A-Z_]{3,30}$/.test(r.status) ? r.status : 'UNKNOWN';
      let paid: PayPalInvoiceState['paid'] = null;
      const payments = (r.payments && typeof r.payments === 'object' ? r.payments : null) as Record<string, unknown> | null;
      if (payments) {
        const amt = (payments.paid_amount && typeof payments.paid_amount === 'object' ? payments.paid_amount : null) as Record<string, unknown> | null;
        const minor = parseMoney(amt?.value), currency = typeof amt?.currency_code === 'string' ? amt.currency_code : null;
        const txs = Array.isArray(payments.transactions) ? payments.transactions as Record<string, unknown>[] : [];
        // دفع عن طريق PayPal فعلًا = عملية ليها payment_id. «MARKED_AS_PAID» من غير عملية = حد علّمها يدوي عند PayPal (مش فلوس عن طريقنا).
        const tx = txs.find((t) => typeof t.payment_id === 'string' && PROVIDER_ID.test(t.payment_id));
        if (minor !== null && currency) paid = { amountMinor: minor, currency, txnId: tx ? (tx.payment_id as string) : null };
      }
      return { status, paid };
    },
    async cancelInvoice(providerInvoiceId) {
      await call('POST', '/v2/invoicing/invoices/' + id(providerInvoiceId) + '/cancel', { send_to_invoicer: false, send_to_recipient: false });
    },
  };
}
