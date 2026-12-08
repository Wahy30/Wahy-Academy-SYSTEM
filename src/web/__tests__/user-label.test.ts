import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { readableName, userLabel } from '../labels';

it('الاسم اللي كله رموز مش اسم — «@@@» و«---» و«» كلهم «بدون اسم»', () => {
  expect(readableName('@@@')).toBe('بدون اسم');
  expect(readableName('---')).toBe('بدون اسم');
  expect(readableName('   ')).toBe('بدون اسم');
  expect(readableName(null)).toBe('بدون اسم');
  expect(readableName(undefined)).toBe('بدون اسم');
  expect(readableName('أحمد')).toBe('أحمد');
  expect(readableName('Ahmed 2')).toBe('Ahmed 2');
  expect(readableName('[REDACTED]')).toBe('مخفي بطلب صاحبه');
});

it('الملصق فيه معرّف فريد — حسابين «بدون اسم» مستحيل يتشابهوا', () => {
  const a = userLabel({ name: '@@@', username: 'dev.ahmed.2000', email: null, id: 'u_1' });
  const b = userLabel({ name: '@@@', username: 'ahmed2', email: null, id: 'u_2' });
  expect(a).toBe('بدون اسم · dev.ahmed.2000');
  expect(b).toBe('بدون اسم · ahmed2');
  expect(a).not.toBe(b);
});

it('البديل لو اسم المستخدم فاضي: الإيميل، وبعده الـid', () => {
  expect(userLabel({ name: 'منى', username: '', email: 'mona@example.test', id: 'u_3' })).toBe('منى · mona@example.test');
  expect(userLabel({ name: 'منى', username: '  ', email: null, id: 'u_4' })).toBe('منى · u_4');
});

/** حارس: نصوص التأكيد مبقتش تحط الاسم خام. الاستثناء الوحيد المتعمّد: منتقي الدور (اسم حقل، مش تأكيد). */
it('شاشة المستخدمين: التأكيدات بتقرا من userLabel، والاسم الخام فضل في منتقي الدور بس', () => {
  const src = readFileSync(`${process.cwd()}/src/modules/core/ui/Users.tsx`, 'utf8');
  expect(src).toMatch(/userLabel/);
  // الحوار بيستخدم `roleEditUser.name` — نفس الموضع الوحيد المسموح (منتقي الدور)، فالعدّ بيشمل الاسمين.
  const raw = src.match(/\$\{(?:u|roleEditUser)\.name\}/g) ?? [];
  expect(raw).toHaveLength(1);
});
