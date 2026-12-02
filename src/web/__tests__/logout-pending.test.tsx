// PR39-c: علامتا «خروج معلّق» منفصلتان — علامة الموظفين مبتتستهلكش من البوابة والعكس.
import { describe, expect, it, beforeEach } from 'vitest';
import { markLogoutPending, clearLogoutPending, hasLogoutPending } from '../logout-pending';

describe('logout-pending scopes', () => {
  beforeEach(() => { sessionStorage.clear(); });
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
});
