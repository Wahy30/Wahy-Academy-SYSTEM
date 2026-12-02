// علامة «خروج معلّق»: لو الطلب فشل أو التاب اتقفل قبل ما الخروج ينجح، أول تحميل بعدها بيحاول يخرّج الأول قبل عرض أي بيانات.
// لكل جلسة علامتها: الموظفين (staff) والبوابة (portal) جلستين مختلفتين على نفس الـ origin — علامة واحدة كانت بتتستهلك غلط.
export type LogoutScope = 'staff' | 'portal';
const key = (scope: LogoutScope) => 'wahy.logoutPending.' + scope;
export const markLogoutPending = (scope: LogoutScope) => { try { sessionStorage.setItem(key(scope), '1'); } catch { /* التخزين مش متاح */ } };
export const clearLogoutPending = (scope: LogoutScope) => { try { sessionStorage.removeItem(key(scope)); } catch { /* التخزين مش متاح */ } };
export const hasLogoutPending = (scope: LogoutScope) => { try { return sessionStorage.getItem(key(scope)) === '1'; } catch { return false; } };
