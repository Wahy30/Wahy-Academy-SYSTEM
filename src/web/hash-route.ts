// عنوان الهاش هو مصدر الحقيقة للصفحة الحالية: الريفرش بيرجع لنفس الشاشة (طلب أحمد 1)،
// وBack/Forward بيتنقلوا جوه التطبيق بدل ما يخرجوا منه أو يوصلوا لشاشة الدخول (طلب أحمد 3).
import { PAGES, type Page } from './access';

// record = السجل المفتوح على الشاشة (مهمة/أسرة/فاتورة…). الهوية بالـID مش بالاسم، فالرابط بيفتح نفس السجل.
export type PageArgs = { tab?: string; status?: string; basis?: string; draft?: string; sub?: string; month?: string; record?: string; settlement?: string; document?: string };
export type RouteState = { page: Page; familyId?: string; args: PageArgs };
const KNOWN = new Set<string>(PAGES.map((p) => p.key));
/** روابط قديمة/خارجية بتوصل بصفحة مش موجودة بالاسم ده ← الصفحة الصح (QA 5 ديسمبر: /invoices → #/billing). */
// كل alias ممكن يحدد تاب افتراضي: /payments معناه شاشة المدفوعات جوه الحسابات،
// مش تاب الفواتير. أي تاب مكتوب في الرابط نفسه بيكسب على الافتراضي (QA 8 ديسمبر).
const ALIASES: Record<string, { page: string; args?: PageArgs }> = { invoices: { page: 'billing' }, payments: { page: 'billing', args: { tab: 'payments' } } };

/** صفحة غير معروفة أو هاش فاضي ← null (الشل بيرجع للرئيسية). مفيش أي redirect خارجي: الهاش same-origin بالطبيعة. */
export function parseHash(hash: string): RouteState | null {
  const h = hash.replace(/^#\/?/, '');
  if (!h) return null;
  const [pathPart, queryPart] = h.split('?');
  const segs = (pathPart ?? '').split('/').filter(Boolean);
  const alias = ALIASES[segs[0] ?? ''];
  const page = alias?.page ?? segs[0] ?? '';
  if (!KNOWN.has(page)) return null;
  const args: PageArgs = { ...alias?.args };
  const q = new URLSearchParams(queryPart ?? '');
  const tab = q.get('tab'), status = q.get('status');
  if (tab) args.tab = tab;
  if (status) args.status = status;
  if (q.get('basis') === 'first_conversation') args.basis = 'first_conversation';
  // فلاتر تاب الفواتير (قرار أحمد 7 ديسمبر 2026): «صادرة غير مسددة» و«الفواتير الصادرة» لكل واحد رابطه.
  const settlement = q.get('settlement'); if (settlement && /^[a-z_]{3,32}$/.test(settlement)) args.settlement = settlement;
  const document = q.get('document'); if (document === 'issued' || document === 'void') args.document = document;
  const draft = q.get('draft'); if (draft) args.draft = draft; // مسودة محددة في شاشة الإصدار (Gemini 121)
  const sub = q.get('sub'); if (sub) args.sub = sub; // تقرير تقدم جديد: اشتراك الشهر
  const month = q.get('month'); if (month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) args.month = month;
  // كشف حساب الأسرة شاشة مستقلة: #/billing/families/<familyId>/statement
  // عيب ميوس 7 ديسمبر 2026: `#/billing/families/<id>` من غير `/statement` كان بيقع على قايمة الفواتير
  // العامة (المقطع «families» كان بيتقرا كأنه معرّف سجل). الشكلين بيفتحوا كشف الأسرة.
  if (page === 'billing' && segs[1] === 'families' && segs[2] && (segs[3] === undefined || segs[3] === 'statement')) {
    try { const id = decodeURIComponent(segs[2]); return { page: 'billingStatement', familyId: id, args: { ...args, record: id } }; } catch { return null; }
  }
  let familyId: string | undefined;
  if (segs[1]) { try { familyId = decodeURIComponent(segs[1]); } catch { return null; } } // هاش مكسور الترميز (رابط اتقصّ في شات مثلًا) ← null مش URIError وشاشة بيضا (مراجعة UX: H2)
  // السجل المفتوح هوية في المسار (م٤): نفس الـID اللي في الرابط، عشان المسار يعرف يقول «تفاصيل المهمة» مش «المهام».
  if (familyId) args.record = familyId;
  return { page: page as Page, ...(familyId ? { familyId } : {}), args };
}

export function toHash(route: RouteState): string {
  if (route.page === 'billingStatement' && route.familyId) {
    const qs = new URLSearchParams();
    if (route.args.tab) qs.set('tab', route.args.tab);
    const s2 = qs.toString();
    return '#/billing/families/' + encodeURIComponent(route.familyId) + '/statement' + (s2 ? '?' + s2 : '');
  }
  // السجل بيتكتب كجزء من المسار (#/tasks/<id>) مش كباراميتر، فمابيتكررش في الـquery.
  const record = route.args.record ?? route.familyId;
  let h = '#/' + route.page;
  if (record) h += '/' + encodeURIComponent(record);
  const q = new URLSearchParams();
  if (route.args.tab) q.set('tab', route.args.tab);
  if (route.args.status) q.set('status', route.args.status);
  if (route.args.basis) q.set('basis', route.args.basis);
  if (route.args.draft) q.set('draft', route.args.draft);
  if (route.args.sub) q.set('sub', route.args.sub);
  if (route.args.month) q.set('month', route.args.month);
  if (route.args.settlement) q.set('settlement', route.args.settlement);
  if (route.args.document) q.set('document', route.args.document);
  const s = q.toString();
  return s ? h + '?' + s : h;
}
