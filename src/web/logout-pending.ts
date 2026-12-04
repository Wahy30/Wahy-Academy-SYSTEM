// علامة «خروج معلّق»: لو الطلب فشل أو التاب اتقفل قبل ما الخروج ينجح، أول تحميل بعدها (حتى في تاب جديد أو بعد إعادة تشغيل المتصفح) بيحاول يخرّج الأول قبل عرض أي بيانات.
// التخزين في localStorage (مش sessionStorage اللي مرتبط بتاب واحد). بتتشال بعد نجاح الخروج أو انتهاء الجلسة.
// لكل جلسة علامتها: الموظفين (staff) والبوابة (portal) جلستين مختلفتين على نفس الـ origin — علامة واحدة كانت بتتستهلك غلط.
export type LogoutScope = 'staff' | 'portal';
const key = (scope: LogoutScope) => 'wahy.logoutPending.' + scope;
// المفتاح القديم المشترك (قبل فصل النطاقين): بتتنسخ للنطاقين معًا وبعدين بتتشال (مراجعة R5) — نسخها لنطاق واحد كان ممكن يضيّع نية خروج البوابة لو الموظفين فتحوا الأول.
const LEGACY = 'wahy.logoutPending';
// انتهاء العلامة: خروج بيفشل على طول مبيفضلش يلف عبر إعادة تشغيل المتصفح للأبد (7 أيام) — بعدها بتتشال والجلسة بتنتهي من السيرفر أصلًا.
export const LOGOUT_PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const stamp = () => String(Date.now());
const migrateLegacy = () => {
  try {
    if (sessionStorage.getItem(LEGACY) === '1') { localStorage.setItem(key('staff'), stamp()); localStorage.setItem(key('portal'), stamp()); sessionStorage.removeItem(LEGACY); }
    for (const scope of ['staff', 'portal'] as const) {
      if (sessionStorage.getItem(key(scope)) === '1') { localStorage.setItem(key(scope), stamp()); sessionStorage.removeItem(key(scope)); }
    }
  } catch { /* التخزين مش متاح */ }
};
export const markLogoutPending = (scope: LogoutScope) => { try { localStorage.setItem(key(scope), stamp()); } catch { try { sessionStorage.setItem(key(scope), '1'); } catch { /* التخزين مش متاح */ } } };
export const clearLogoutPending = (scope: LogoutScope) => { try { localStorage.removeItem(key(scope)); } catch { /* التخزين مش متاح */ } try { sessionStorage.removeItem(key(scope)); } catch { /* التخزين مش متاح */ } };
const fresh = (raw: string | null): boolean => {
  if (raw === null) return false;
  const t = Number(raw);
  return raw !== '1' && (Number.isFinite(t) && Date.now() - t < LOGOUT_PENDING_TTL_MS && t <= Date.now() + 60_000);
};
export const hasLogoutPending = (scope: LogoutScope) => {
  migrateLegacy();
  try {
    const raw = localStorage.getItem(key(scope));
    if (raw !== null && !fresh(raw)) { localStorage.removeItem(key(scope)); return false; }
    return raw !== null;
  } catch { try { return sessionStorage.getItem(key(scope)) === '1'; } catch { return false; } }
};
