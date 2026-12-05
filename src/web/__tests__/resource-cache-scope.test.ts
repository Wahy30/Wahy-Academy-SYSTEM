import { describe, expect, it, beforeEach } from 'vitest';
import { clearResourceCache, dropFresh, readFresh, setResourceScope, writeFresh } from '../resource-cache';

// قرار 5 ديسمبر (الأب): كاش الشاشات مربوط بالمستخدم والصلاحيات — نفس مفتاح الشاشة لمستخدمين مختلفين
// مايتلاقوش، وأي تغيير صلاحيات أو خروج بيفضي الكاش.
describe('نطاق كاش الشاشات (مستخدم + صلاحيات)', () => {
  beforeEach(() => { clearResourceCache(); setResourceScope(''); });
  it('نفس المفتاح لمستخدمين مختلفين مابيتلاقاش', () => {
    const key = JSON.stringify([{ list: 'invoices' }]);
    setResourceScope('user-a|["admin",["billing.read"]]');
    writeFresh(key, 30_000, { rows: ['secret-of-a'] });
    setResourceScope('user-b|["viewer",[]]');
    expect(readFresh(key, 30_000)).toBeUndefined();
    writeFresh(key, 30_000, { rows: ['b-of-b'] });
    expect(readFresh(key, 30_000)).toEqual({ data: { rows: ['b-of-b'] } });
  });
  it('تغيير صلاحيات نفس المستخدم بيفضي الكاش', () => {
    const key = 'invoices';
    setResourceScope('user-a|["accountant",["billing.read","billing.write"]]');
    writeFresh(key, 30_000, { rows: [1] });
    expect(readFresh(key, 30_000)).toEqual({ data: { rows: [1] } });
    setResourceScope('user-a|["viewer",["billing.read"]]');
    expect(readFresh(key, 30_000)).toBeUndefined();
  });
  it('الخروج (نطاق فاضي) بيفضي الكاش', () => {
    const key = 'families';
    setResourceScope('user-a|["admin",[]]');
    writeFresh(key, 30_000, { rows: [1] });
    setResourceScope('');
    expect(readFresh(key, 30_000)).toBeUndefined();
  });
  it('الإبطال الصريح بعد الكتابة بيشيل النسخة المخزنة في نفس النطاق', () => {
    const key = 'invoices';
    setResourceScope('user-a|["admin",[]]');
    writeFresh(key, 30_000, { rows: [1] });
    dropFresh(key);
    expect(readFresh(key, 30_000)).toBeUndefined();
  });
  it('زمن الصلاحية صفر = مفيش كاش حتى داخل نفس النطاق', () => {
    setResourceScope('user-a|["admin",[]]');
    writeFresh('x', 0, { rows: [1] });
    expect(readFresh('x', 0)).toBeUndefined();
  });
});
