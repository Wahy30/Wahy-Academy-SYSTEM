// أداء: كاش قصير العمر لنتائج useResource اللي طلبت staleMs صراحة. الافتراضي صفر = من غير كاش (السلوك القديم).
// بيتفضى عند تغيير الجلسة (advanceApiSession) وعند أي reload() صريح، فمفيش بيانات مستخدم بتعدّي لمستخدم تاني.
const entries = new Map<string, { at: number; data: unknown }>();
export function readFresh<T>(key: string, staleMs: number): { data: T } | undefined {
  if (staleMs <= 0) return undefined;
  const hit = entries.get(key);
  return hit && Date.now() - hit.at < staleMs ? { data: hit.data as T } : undefined;
}
export function writeFresh(key: string, staleMs: number, data: unknown) { if (staleMs > 0) entries.set(key, { at: Date.now(), data }); }
export function dropFresh(key: string) { entries.delete(key); }
export function clearResourceCache() { entries.clear(); }
