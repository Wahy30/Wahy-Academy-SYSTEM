import { Hono, type Context } from 'hono';
import type { Env } from './env';
import { API_ERROR_STATUS, API_PREFIX, ApiError, type ApiErrorBody, type ApiErrorCode, type Principal } from '../contracts/api';
import { CSRF_EXEMPT_GUARDS, RUN_AFTER_COMMIT_JOBS, type AppEnv } from '../contracts/module';
import { runJobBatch } from './jobs';
import { ERROR_CODE_TEXT, REASON_TEXT, reasonText, serverMessageText } from '../shared/error-text';
import { countsText } from '../shared/reason-text';
import { PUBLIC_GUARDED } from '../contracts/permissions';
import type { ActorRef } from '../contracts/types';
import type { Runtime } from './registry';
import { authorize } from './rbac';
import { assertSameOrigin } from './csrf';
import { TxImpl, TxError, auditStatement } from './tx';
import { dispatchEvent } from './outbox';
import { ulid } from '../shared/ulid';
import { BodyTooLarge, MAX_REQUEST_BODY_BYTES, capBody, readJson, readJsonObject, requireMedia, bodyKindMax, type BodyKind} from '../shared/body';

/**
 * مين بيكلم الـ API. التنفيذ الحقيقي (كوكي الجلسة + Bearer api_tokens) في `modules/core/auth.ts`
 * وبيتمرر من `index.ts`. الافتراضي هنا (اختبارات الوحدة): محدش داخل ← كل route محمي بيرجع 401.
 */
export type PrincipalResolver = (req: Request, env: Env) => Promise<Principal | null>;
const noAuth: PrincipalResolver = async () => null;

export interface AppOptions {
  resolvePrincipal?: PrincipalResolver;
  now?: () => Date;
}

/** سقف طول التفصيل التقني في `details.detail` (رسالة استثناء طويلة ما تتسربش زي ما هي). */
const DETAIL_MAX = 500;
/** أنماط تقنية ممنوعة في `details.detail`: SQL وأسماء جداول وأثر استثناءات. */
const TECHNICAL_DETAIL = /(constraint failed|sqlite|no such table|syntax error|\bselect\b|\binsert\b|\bupdate\b|\bdelete from\b|TypeError|at Object\.|\bundefined\b)/i;

function errorBody(code: ApiErrorBody['error']['code'], message: string, reason?: ApiErrorBody['error']['reason'], field?: string, details?: Record<string, string>, rows?: number[], counts?: ApiErrorBody['error']['counts']): ApiErrorBody {
  // قرار أحمد 4 Dec 2026 + قرار المالك 7 Dec 2026 (الخطوات الخمس، نهائي): الجسم بياخد عربي **دائمًا**،
  // وممنوع رسالة السيرفر الإنجليزية الخام تطلع للمستخدم. الترتيب:
  //   ١. النص المفصّل اللي المسار بعته (فيه اسم الموظف أو اسم المصدر) — عربي ومحدّد، فبيكسب.
  //   ٢. نص السبب من القاموس الواحد (`reasonText`)، وبيقدر يستخدم اسم الخانة.
  //   ٣. رسالة السيرفر الإنجليزية المعروفة (`serverMessageText`) — الـ٩٤٪ اللي بتبعت `new ApiError` من غير `reason`.
  //   ٤. النص العربي العام لكود الخطأ (`ERROR_CODE_TEXT`).
  //   ٥. مفيش خطوة خامسة: `ERROR_CODE_TEXT` مغطّي كل `ApiErrorCode` بالـtype، فمفيش طريق للإنجليزي.
  // الرسالة الأصلية تفضل للسجلات بس (logRejected).
  const detailed = /[\u0600-\u06FF]/.test(message ?? '');
  const base = detailed
    ? message
    : reason !== undefined ? (reasonText(reason) ?? serverMessageText(message) ?? ERROR_CODE_TEXT[code]) : (serverMessageText(message) ?? ERROR_CODE_TEXT[code]);
  // الأعداد المتأثرة بتيجي في `counts` والجملة العربية بتتركّب منها هنا، مش رقم مكتوب بإيد في نص.
  const countsClause = countsText(counts);
  const shown = countsClause === '' ? base : `${base} المتأثر بالمنع: ${countsClause}.`;
  // التفصيل التقني ما يضيعش: لما الرسالة الأصلية إنجليزي ومش هي اللي بتتعرض، بتتحفظ في `details.detail`.
  // سقف ٥٠٠ حرف، وممنوع أي أثر تقني (SQL/جدول/استثناء) يتسرّب: دي تفاصيل بتتسجل، مش بتتعرض.
  const keepDetail = !detailed && reason === undefined && message !== '' && message !== base && !TECHNICAL_DETAIL.test(message);
  const detailsOut = details !== undefined ? details : keepDetail ? { detail: message.slice(0, DETAIL_MAX) } : undefined;
  const extra = { ...(detailsOut === undefined ? {} : { details: detailsOut }), ...(rows === undefined ? {} : { rows }), ...(counts === undefined ? {} : { counts }) };
  return { error: reason === undefined ? { code, message: shown, ...extra } : { code, message: shown, reason, ...(field === undefined ? {} : { field }), ...extra } };
}

function actorOf(p: Principal | null): ActorRef {
  if (!p) return 'user:anonymous';
  return p.kind === 'user' ? `user:${p.userId}` : `service:${p.tokenId}`;
}

/** رفض دخول/صلاحية/أصل/rate limit — بيتسجل log. */
const REJECTION_CODES = new Set<ApiErrorCode>(['unauthorized', 'forbidden', 'csrf', 'rate_limited']);

/**
 * structured log في الـ Worker (Workers Logs) — مش D1، عشان مهاجم ميخلّصش حد الكتابة اليومي.
 * من غير بيانات شخصية: method + path من غير query + السبب + request_id بس (مفيش actor ولا رسالة الخطأ).
 */
function logRejected(req: Request, reason: ApiErrorCode, requestId: string) {
  console.warn(
    JSON.stringify({ type: 'request_rejected', method: req.method, path: new URL(req.url).pathname, reason, request_id: requestId }),
  );
}

/** قرار المنسق ٧ ديسمبر ٢٠٢٦: سبب الخطأ الداخلي بيفرق بين قراءة وكتابة — راوت قراءة مستحيل يقول
 *  «ممكن تكون اتسجلت». القراءة (GET/HEAD) بتاخد `read_failed` اللي بيطمّن إن مفيش حاجة اتغيّرت. */
export const internalReason = (method: string) => (method === 'GET' || method === 'HEAD' ? 'read_failed' : 'unexpected');

export function createApp(rt: Runtime, opts: AppOptions = {}) {
  const resolvePrincipal = opts.resolvePrincipal ?? noAuth;
  const now = opts.now ?? (() => new Date());
  const app = new Hono<AppEnv>();
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const registeredJobNames = [...rt.jobs.keys()].sort();

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      if (REJECTION_CODES.has(err.code)) logRejected(c.req.raw, err.code, c.get('requestId') ?? ulid());
      return c.json(errorBody(err.code, err.message, err.reasonCode, err.field, err.details, err.rows, err.counts), err instanceof BodyTooLarge ? 413 : API_ERROR_STATUS[err.code]);
    }
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // D1 overload (٧ ديسمبر ٢٠٢٦، من live tail على الستيدج): الداتابيز بترفض **كل** استعلام لمدة ~١٠ ثواني بعد
    // ما ميزانية الـ١٠ ثواني تتعدّى، والرفض بيوصل لأي راوت حتى `resolvePrincipal`. ده مش خطأ برمجي ولا بيانات،
    // فـ503 + `Retry-After` أصدق من 500 عام، ومفيش retry جوه الطلب: النافذة ١٠ ثواني فالـretry هيفشل برضه.
    if (/D1 DB is overloaded|Too many resources consumed/i.test(String((err as Error)?.message ?? err)))
      return c.json(errorBody('unavailable', 'الداتابيز مشغولة دلوقتي، جرّب تاني بعد ١٠ ثواني.', internalReason(c.req.method)), 503, { 'Retry-After': '10' });
    if(c.req.path.startsWith('/api/imports/old-chats')||c.req.path==='/api/settings/old-chats')console.error('old chat request failed');
    else console.error('unhandled', err);
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: راوت قراءة مستحيل يقول «ممكن تكون اتسجلت». GET/HEAD بياخدوا سبب قراءة
    // صريح بيطمّن إن مفيش أي حاجة اتغيّرت؛ الكتابة بتفضل على الرسالة العامة اللي بتحذّر من إعادة المحاولة.
    return c.json(errorBody('internal', 'internal error', internalReason(c.req.method)), 500);
  });
  // 7 Dec 2026: `app.notFound` كان بيبعت «not found» إنجليزي من غير `reason`، فالمسار ده كان بيسرّب إنجليزي.
  // بقى يبعت كود الخطأ، والقاموس هو اللي بيتكلم (`ERROR_CODE_TEXT.not_found`).
  app.notFound((c) => c.json(errorBody('not_found', 'not found'), 404));

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (c.req.path === API_PREFIX || c.req.path.startsWith(API_PREFIX + '/')) c.header('Cache-Control', 'no-store');
    if (/^text\/html(?:\s*;|$)/i.test(c.res.headers.get('Content-Type') ?? '')) c.header('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' data: blob:");
  });

  for (const { module, route } of rt.routes) {
    const impl = module.api[route.handler]!;
    const fullPath = API_PREFIX + route.path;
    app.on(route.method, fullPath, async (c: Context<AppEnv>) => {
      const requestId = ulid();
      c.set('requestId', requestId);
      const principal = await resolvePrincipal(c.req.raw, c.env);
      const guard = route.guard ? rt.guards.get(route.guard)! : null;
      const csrfExempt = route.guard !== undefined && CSRF_EXEMPT_GUARDS.includes(route.guard);
      // webhook بتوقيع: الـ guard (التحقق من التوقيع) هو الحماية بدل الـ CSRF، فبيشتغل الأول.
      if (guard && csrfExempt) await guard(c);
      if (!csrfExempt) assertSameOrigin(c.req.raw, principal);
      const auth = authorize(principal, route.permission);

      const tx = new TxImpl({
        db: c.env.DB,
        module: module.def,
        prepareCommit: module.def.prepareCommit,
        actor: actorOf(principal),
        userId: principal?.kind === 'user' ? principal.userId : null,
        requestId,
        now,
        readOnly: route.method === 'GET',
        onCommitted: (ids) => {
          // بعد الرد: ممنوع أي اتصال خارجي جوه طلب المستخدم — الـ handlers بتشتغل هنا أو من الـ Cron.
          const work = (async () => {
            for (const id of ids) await dispatchEvent(c.env, rt, id, now());
          })().catch((e) => console.error('dispatch', e));
          try {
            c.executionCtx.waitUntil(work);
          } catch {
            /* مفيش executionCtx (اختبار وحدة) — الـ Cron هيلمها */
          }
        },
        onJobsCommitted: (jobs) => {
          // Short provider jobs (one Google/Meta request) start right after the reply instead of waiting for the 5-minute Cron.
          // Still outside the user's request; the lease makes a parallel Cron run skip it.
          const kick = jobs.filter((j) => RUN_AFTER_COMMIT_JOBS.includes(j.type));
          if (!kick.length) return;
          const work = (async () => { for (const j of kick) await runJobBatch(c.env, rt, j.id, now()); })().catch((e) => console.error('job kick', e));
          try { c.executionCtx.waitUntil(work); } catch { /* unit test: the Cron picks it up */ }
        },
      });
      c.set('principal', principal);
      c.set('auth', auth);
      c.set('tx', tx);
      c.set('registeredJobNames', registeredJobNames);
      c.set('runtime', rt);
      if (guard && !csrfExempt) await guard(c);
      // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
      // Keep guard precedence (contracts/module.ts:94; public-guarded.test.ts:73-114).
      // Bodyless actions need no media header; guarded routes declare their own media when needed.
      const req=c.req.raw, hasBody=req.body!==null||Number(req.headers.get('content-length'))>0;
      if(route.method!=='GET'&&hasBody){
        const media=route.bodyMedia??(route.permission===PUBLIC_GUARDED?undefined:route.path==='/meta/spend/import'?'text/csv':'application/json');
        // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
        // An actual zero-byte stream is bodyless on every route (a browser POST without a body still arrives as an
        // empty stream, e.g. /auth/2fa/enroll); never trust Content-Length alone. Handlers that need a body reject it.
        const length=req.headers.get('content-length'),allowEmpty=length===null||/^0+$/.test(length);
        if(media&&!allowEmpty)requireMedia(req,media);
        // Guards that inspect a body must use the shared bounded reader, not consume the raw stream.
        // سياسة الحجم بتتبع المسار، بس السقف الصلب (413) يفضل العام 64KB إلا لو المسار سامح بأكتر (اللوجو 768KB).
        // تجاوز حد السياسة الأصغر (payment 16KB مثلًا) بيفضل 400 من readJson زي ما كان — مفيش تغيير في دلالات الأخطاء.
        const bodyKind:BodyKind=route.path==='/settings/academy/logo'?'image':route.path==='/meta/spend'?'meta':(route.path==='/imports'||route.path.startsWith('/imports/'))?'import':route.path.startsWith('/billing/')?'payment':'general';
        let bytes:Uint8Array|null;
        // ٨ ديسمبر ٢٠٢٦: السقف الصلب (413) بقى يسمّي سببه في مسار JSON؛ مسار الصور سايب زي ما هو عن قصد.
        try{bytes=await capBody(req,Math.max(MAX_REQUEST_BODY_BYTES,bodyKindMax(bodyKind)),bodyKind==='image'?undefined:'body_too_large');}catch(e){if(e instanceof ApiError)throw e;throw new ApiError('validation',REASON_TEXT.client_out_of_date, 'client_out_of_date');}
        const emptyLogout=allowEmpty&&bytes?.byteLength===0;
        if(media&&allowEmpty&&!emptyLogout)requireMedia(req,media);
        if(media==='application/json'&&req.body&&!emptyLogout){
          if(route.path==='/billing/exchange-rates/manual')await readJson(req); // a rate has decimals; the handler checks scale and range
          else if(route.path.startsWith('/billing/'))await readJson(req,'payment');
          else if(route.path==='/meta/spend')await readJson(req,'meta'); // الهاندلر بيتحقق من الشكل برسائله هو
          else await readJsonObject(req,bodyKind);
        }
      }

      let res: Response;
      try {
        res = await impl(c);
      } catch (e) {
        if (e instanceof TxError) throw new Error(`[${module.def.name}] ${e.message}`);
        throw e;
      }
      if (tx.pending > 0) throw new Error(`[${module.def.name}] ${route.method} ${route.path}: uncommitted writes`);

      // audit middleware: أي طلب كتابة نجح من غير ما يسجل audit عن طريق tx بيتسجل على مستوى الطلب.
      if (route.method !== 'GET' && res.status < 400 && tx.auditCount === 0) {
        await auditStatement(c.env.DB, {
          actor: actorOf(principal),
          userId: principal?.kind === 'user' ? principal.userId : null,
          requestId,
          at: now().toISOString(),
          entity: 'request',
          entityId: requestId,
          action: `${route.method} ${fullPath}`,
          after: { status: res.status, path: new URL(c.req.url).pathname },
        }).run();
      }
      return res;
    });
  }
  return app;
}
