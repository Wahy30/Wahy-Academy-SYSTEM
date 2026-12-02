// علامة «خروج معلّق»: لو الطلب فشل أو التاب اتقفل قبل ما الخروج ينجح، أول تحميل بعدها بيحاول يخرّج الأول قبل عرض أي بيانات.
const KEY = 'wahy.logoutPending';
export const markLogoutPending = () => { try { sessionStorage.setItem(KEY, '1'); } catch { /* التخزين مش متاح */ } };
export const clearLogoutPending = () => { try { sessionStorage.removeItem(KEY); } catch { /* التخزين مش متاح */ } };
export const hasLogoutPending = () => { try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; } };
