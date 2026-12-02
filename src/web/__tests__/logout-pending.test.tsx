// PR39-c: علامتا «خروج معلّق» منفصلتان — علامة الموظفين مبتتستهلكش من البوابة والعكس.
import { describe, expect, it, beforeEach } from 'vitest';
import { markLogoutPending, clearLogoutPending, hasLogoutPending } from '../logout-pending';

describe('logout-pending scopes', () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });
  it('staff marker is invisible to the portal and vice versa', () => {
    expect(hasLogoutPending('staff')).toBe(false);
    expect(hasLogoutPending('portal')).toBe(false);
    markLogoutPending('staff');
    expect(hasLogoutPending('staff')).toBe(true);
    expect(hasLogoutPending('portal')).toBe(false); // خروج موظف فاشل ميبطلش نية خروج البوابة
    markLogoutPending('portal');
    clearLogoutPending('portal'); // البوابة بتشيل علامتها بس
    expect(hasLogoutPending('portal')).toBe(false);
    expect(hasLogoutPending('staff')).toBe(true); // علامة الموظف فضلت لحد ما خروجه ينجح
    clearLogoutPending('staff');
    expect(hasLogoutPending('staff')).toBe(false);
  });
  it('R5: a legacy shared marker is copied to BOTH scopes, then removed (no scope can lose it)', () => {
    sessionStorage.setItem('wahy.logoutPending', '1');
    expect(hasLogoutPending('staff')).toBe(true); // الموظفين فتحوا الأول
    expect(sessionStorage.getItem('wahy.logoutPending')).toBeNull(); // القديم اتشال
    expect(hasLogoutPending('portal')).toBe(true); // ونية خروج البوابة مضاعتش
  });
  it('audit-29 م٩: العلامة بتفضل بعد قفل التاب (localStorage) وعلامة session القديمة بتتنقل ليه', () => {
    markLogoutPending('staff');
    sessionStorage.clear(); // تاب جديد/إعادة تشغيل المتصفح
    expect(hasLogoutPending('staff')).toBe(true);
    expect(hasLogoutPending('portal')).toBe(false);
    clearLogoutPending('staff');
    expect(localStorage.getItem('wahy.logoutPending.staff')).toBeNull();
    sessionStorage.setItem('wahy.logoutPending.portal', '1'); // علامة اتكتبت بنسخة أقدم
    expect(hasLogoutPending('portal')).toBe(true);
    expect(localStorage.getItem('wahy.logoutPending.portal')).not.toBeNull();
    expect(sessionStorage.getItem('wahy.logoutPending.portal')).toBeNull();
  });
  it('Gemini ٣٩ N2: العلامة بتنتهي بعد ٧ أيام (خروج بيفشل على طول مبيلفش للأبد)', () => {
    localStorage.setItem('wahy.logoutPending.staff', String(Date.now() - 8 * 24 * 60 * 60 * 1000));
    expect(hasLogoutPending('staff')).toBe(false);
    expect(localStorage.getItem('wahy.logoutPending.staff')).toBeNull();
    localStorage.setItem('wahy.logoutPending.staff', String(Date.now() - 24 * 60 * 60 * 1000));
    expect(hasLogoutPending('staff')).toBe(true);
  });
  it('Gemini ٤٠ N4: علامة قديمة بقيمة 1 من غير تاريخ بتتعامل كمنتهية', () => {
    localStorage.setItem('wahy.logoutPending.staff', '1');
    expect(hasLogoutPending('staff')).toBe(false);
    expect(localStorage.getItem('wahy.logoutPending.staff')).toBeNull();
  });
});
