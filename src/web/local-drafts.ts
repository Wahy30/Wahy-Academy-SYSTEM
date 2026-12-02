// مسودات محلية للفورمات (طلب أحمد ٢): الرفرش ميبوظش شغل نص مكتوب.
// القواعد (افتراضات أحمد المعتمدة): مسودة لكل مستخدم + لكل سجل؛ بتتمسح عند الحفظ/الإلغاء الناجح وعند الخروج؛
// مسودة أقدم من ٧ أيام بتتساقط (D9)؛ مخطط مختلف بعد ديبلوي بيتساقط بأمان (D13)؛ تخزين مقفول/مليان ← الفورم يشتغل عادي من غير مسودة (D11).
// ممنوع تخزين أي سر هنا (كلمات سر، TOTP، بيانات كروت، رقم قومي) — المسودات لحقول شغل عادية بس (D12).
const PREFIX = 'wahy.draft.';
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function loadLocalDraft<T extends { v: number; at: string }>(key: string, valid?: (x: unknown) => boolean): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    if (!parsed || parsed.v !== 1 || typeof parsed.at !== 'string') { localStorage.removeItem(key); return null; }
    const at = Date.parse(parsed.at);
    if (!Number.isFinite(at) || Date.now() - at > DRAFT_TTL_MS) { localStorage.removeItem(key); return null; }
    if (valid && !valid(parsed)) { localStorage.removeItem(key); return null; } // شكل الحقول اتغير بعد ديبلوي (طراز قديم) ← بتتساقط بأمان مش بتكسر الفورم (مراجعة UX: M9/D13)
    return parsed;
  } catch { return null; }
}
export function storeLocalDraft(key: string, value: Record<string, unknown> & { v: 1; at: string }): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* التخزين مش متاح */ }
}
export function dropLocalDraft(key: string): void {
  try { localStorage.removeItem(key); } catch { /* التخزين مش متاح */ }
}
/** الخروج الصريح بيمسح كل المسودات: مستخدم تاني على نفس الجهاز ميشوفش مسودة غيره أبدًا (D3). انتهاء الجلسة مش بيمسح (قرار أحمد M3) — المفتاح لكل مستخدم. */
export function dropAllLocalDrafts(): void {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k); } catch { /* التخزين مش متاح */ }
}
