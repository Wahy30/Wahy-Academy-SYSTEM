// أداء: كاش قصير العمر لنتائج useResource اللي طلبت staleMs صراحة. الافتراضي صفر = من غير كاش (السلوك القديم).
// قرار 5 ديسمبر (الأب): مفتاح الكاش لازم يشمل المستخدم والصلاحيات، مش نص الشاشة بس — ده منع تسريب مش تحسين أداء:
// مستخدم بصلاحيات أقل ميشوفش نتيجة اتحسبت لصلاحيات أعلى على نفس الجهاز/الجلسة.
// كل مدخل بيتسجّل باسم <نطاق الجلسة>::<مفتاح الشاشة>، والنطاق بيتغيّر مع تغيير المستخدم أو الصلاحيات (وبيتفضى معاه).
let scope = '';
const entries = new Map<string, { at: number; data: unknown }>();
export function setResourceScope(next: string) {
  if (next === scope) return;
  scope = next; entries.clear();
}
export const resourceScope = () => scope;
const scoped = (key: string) => scope + '::' + key;
export function readFresh<T>(key: string, staleMs: number): { data: T } | undefined {
  if (staleMs <= 0) return undefined;
  const hit = entries.get(scoped(key));
  return hit && Date.now() - hit.at < staleMs ? { data: hit.data as T } : undefined;
}
/** أي نسخة مخزنة (طازة أو منتهية) بوقت حفظها — لقرار م٤: الرجوع لسجل قديم بيرسم فورًا من الكاش. */
export function readAny<T>(key: string): { data: T; at: number } | undefined {
  const hit = entries.get(scoped(key));
  return hit ? { data: hit.data as T, at: hit.at } : undefined;
}
export function writeFresh(key: string, staleMs: number, data: unknown) { if (staleMs > 0) entries.set(scoped(key), { at: Date.now(), data }); }
export function dropFresh(key: string) { entries.delete(scoped(key)); const live = inflight.get(scoped(key)); if (live) { inflight.delete(scoped(key)); live.controller.abort(); } }
// منع التكرار (قرار 5 ديسمبر بعد قياس الـQA): أول تحميل بارد كان بيعمل نفس النداء 3 مرات لأن الشاشة بتترمي
// وتترجع قبل ما أول رد يوصل، والكاش بيتكتب بعد النجاح بس. الطلبات الجارية بتتشارك بنفس المفتاح والنطاق.
// منع التكرار (قرار 5 ديسمبر بعد قياس الـQA): أول تحميل بارد كان بيعمل نفس النداء 3 مرات لأن الشاشة بتترمي
// وتترجع قبل ما أول رد يوصل، والكاش بيتكتب بعد النجاح بس. الطلبات الجارية بتتشارك بنفس المفتاح والنطاق،
// وكل شاشة بتحرّر حصتها عند الخروج: آخر واحد بيسيب الطلب هو اللي بيلغيه (فإلغاء القراءة على الخروج/سحب
// الصلاحية زي ما هو بالظبط، ومش بنلغي طلب شاشة تانية لسه محتاجاه).
type Shared = { controller: AbortController; promise: Promise<unknown>; waiters: number };
const inflight = new Map<string, Shared>();
export function acquireRequest<T>(key: string, run: (signal: AbortSignal) => Promise<T>): { promise: Promise<T>; release: () => void } {
  const k = scoped(key);
  let entry = inflight.get(k);
  if (!entry) {
    const controller = new AbortController();
    const created: Shared = { controller, waiters: 0, promise: Promise.resolve() };
    created.promise = (async () => { try { return await run(controller.signal); } finally { if (inflight.get(k) === created) inflight.delete(k); } })();
    inflight.set(k, created);
    entry = created;
  }
  const shared = entry;
  shared.waiters++;
  let released = false;
  return {
    promise: shared.promise as Promise<T>,
    release: () => { if (released) return; released = true; shared.waiters--; if (shared.waiters <= 0) { shared.controller.abort(); if (inflight.get(k) === shared) inflight.delete(k); } },
  };
}
export function clearResourceCache() { entries.clear(); inflight.clear(); }
