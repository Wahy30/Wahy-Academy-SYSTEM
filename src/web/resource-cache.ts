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
export function dropFresh(key: string) { entries.delete(scoped(key)); }
export function clearResourceCache() { entries.clear(); }
