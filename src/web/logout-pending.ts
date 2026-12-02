// علامة «خروج معلّق»: لو الطلب فشل أو التاب اتقفل قبل ما الخروج ينجح، أول تحميل بعدها بيحاول يخرّج الأول قبل عرض أي بيانات.
// لكل جلسة علامتها: الموظفين (staff) والبوابة (portal) جلستين مختلفتين على نفس الـ origin — علامة واحدة كانت بتتستهلك غلط.
export type LogoutScope = 'staff' | 'portal';
const key = (scope: LogoutScope) => 'wahy.logoutPending.' + scope;
// المفتاح القديم المشترك (قبل فصل النطاقين): بتتنسخ للنطاقين معًا وبعدين بتتشال (مراجعة R5) — نسخها لنطاق واحد كان ممكن يضيّع نية خروج البوابة لو الموظفين فتحوا الأول.
const LEGACY = 'wahy.logoutPending';
const migrateLegacy = (_scope: LogoutScope) => { try { if (sessionStorage.getItem(LEGACY) === '1') { sessionStorage.setItem(key('staff'), '1'); sessionStorage.setItem(key('portal'), '1'); sessionStorage.removeItem(LEGACY); } } catch { /* التخزين مش متاح */ } };
export const markLogoutPending = (scope: LogoutScope) => { try { sessionStorage.setItem(key(scope), '1'); } catch { /* التخزين مش متاح */ } };
export const clearLogoutPending = (scope: LogoutScope) => { try { sessionStorage.removeItem(key(scope)); } catch { /* التخزين مش متاح */ } };
export const hasLogoutPending = (scope: LogoutScope) => { migrateLegacy(scope); try { return sessionStorage.getItem(key(scope)) === '1'; } catch { return false; } };
