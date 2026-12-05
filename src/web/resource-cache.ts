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
export function writeFresh(key: string, staleMs: number, data: unknown) { if (staleMs > 0) entries.set(scoped(key), { at: Date.now(), data }); }
export function dropFresh(key: string) { entries.delete(scoped(key)); pending.delete(scoped(key)); tokens.delete(scoped(key)); }
// منع التكرار (قرار 5 ديسمبر بعد قياس الـQA): أول تحميل بارد كان بيعمل نفس النداء 3 مرات لأن الشاشة بتترمي
// وتترجع قبل ما أول رد يوصل، والكاش بيتكتب بعد النجاح بس. الطلبات الجارية بتتشارك بنفس المفتاح والنطاق.
const pending = new Map<string, Promise<unknown>>();
const tokens = new Map<string, number>();
let ticket = 0;
export function shareRequest<T>(key: string, run: () => Promise<T>): Promise<T> {
  const k = scoped(key);
  const existing = pending.get(k);
  if (existing) return existing as Promise<T>;
  const mine = ++ticket;
  tokens.set(k, mine);
  const promise = (async () => {
    try { return await run(); } finally { if (tokens.get(k) === mine) { pending.delete(k); tokens.delete(k); } }
  })();
  pending.set(k, promise);
  return promise;
}
export function clearResourceCache() { entries.clear(); pending.clear(); tokens.clear(); }
