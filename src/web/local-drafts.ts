// مسودات محلية للفورمات (طلب أحمد 2): الرفرش ميبوظش شغل نص مكتوب.
// القواعد (افتراضات أأمن لحد قرار المالك): مسودة لكل مستخدم + لكل سجل؛ بتتمسح عند الحفظ/الإلغاء الناجح وعند أي خروج؛
// مسودة أقدم من 7 أيام بتتساقط (D9)؛ مخطط مختلف بعد ديبلوي بيتساقط بأمان (D13)؛ تخزين مقفول/مليان ← الفورم يشتغل عادي من غير مسودة (D11).
// ممنوع تخزين أي سر هنا (كلمات سر، TOTP، بيانات كروت، رقم قومي) — المسودات لحقول شغل عادية بس (D12).
const PREFIX = 'wahy.draft.';
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function loadLocalDraft<T extends { v: number; at: string }>(key: string, valid?: (x: unknown) => boolean, ttlMs: number = DRAFT_TTL_MS): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    if (!parsed || parsed.v !== 1 || typeof parsed.at !== 'string') { localStorage.removeItem(key); return null; }
    const at = Date.parse(parsed.at);
    if (!Number.isFinite(at) || Date.now() - at > ttlMs || at > Date.now() + 5 * 60 * 1000) { localStorage.removeItem(key); return null; } // تاريخ في المستقبل (ساعة الجهاز اتظبطت غلط) بيتساقط برضه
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
/** أي خروج — صريح أو انتهاء جلسة — يمسح كل المسودات المحلية (الافتراضي الأأمن لحد قرار المالك): المسودة فيها بيانات أسر ومبالغ، ومستخدم تاني على نفس الجهاز ميلاقيش حاجة (D3). */
export function dropAllLocalDrafts(): void {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k); } catch { /* التخزين مش متاح */ }
}
