// علامة «خروج معلّق»: لو الطلب فشل أو التاب اتقفل قبل ما الخروج ينجح، أول تحميل بعدها (حتى في تاب جديد أو بعد إعادة تشغيل المتصفح) بيحاول يخرّج الأول قبل عرض أي بيانات.
// التخزين في localStorage (مش sessionStorage اللي مرتبط بتاب واحد). بتتشال بعد نجاح الخروج أو انتهاء الجلسة.
// لكل جلسة علامتها: الموظفين (staff) والبوابة (portal) جلستين مختلفتين على نفس الـ origin — علامة واحدة كانت بتتستهلك غلط.
export type LogoutScope = 'staff' | 'portal';
const key = (scope: LogoutScope) => 'wahy.logoutPending.' + scope;
// المفتاح القديم المشترك (قبل فصل النطاقين): بتتنسخ للنطاقين معًا وبعدين بتتشال (مراجعة R5) — نسخها لنطاق واحد كان ممكن يضيّع نية خروج البوابة لو الموظفين فتحوا الأول.
const LEGACY = 'wahy.logoutPending';
const migrateLegacy = () => {
  try {
    if (sessionStorage.getItem(LEGACY) === '1') { localStorage.setItem(key('staff'), '1'); localStorage.setItem(key('portal'), '1'); sessionStorage.removeItem(LEGACY); }
    for (const scope of ['staff', 'portal'] as const) {
      if (sessionStorage.getItem(key(scope)) === '1') { localStorage.setItem(key(scope), '1'); sessionStorage.removeItem(key(scope)); }
    }
  } catch { /* التخزين مش متاح */ }
};
export const markLogoutPending = (scope: LogoutScope) => { try { localStorage.setItem(key(scope), '1'); } catch { try { sessionStorage.setItem(key(scope), '1'); } catch { /* التخزين مش متاح */ } } };
export const clearLogoutPending = (scope: LogoutScope) => { try { localStorage.removeItem(key(scope)); } catch { /* التخزين مش متاح */ } try { sessionStorage.removeItem(key(scope)); } catch { /* التخزين مش متاح */ } };
export const hasLogoutPending = (scope: LogoutScope) => { migrateLegacy(); try { return localStorage.getItem(key(scope)) === '1'; } catch { try { return sessionStorage.getItem(key(scope)) === '1'; } catch { return false; } } };
