// ٨ ديسمبر ٢٠٢٦ — core/notifications: ٧ مواضع كانت بترمي خطأ من غير سبب (الفلتر، التصنيف،
// مؤشر الصفحة، اختيار الإشعارات، وصلاحية الإشعارات للمالك والإدارة).
// ملاحظة على التغطية: تحقّق الفلتر/التصنيف/المؤشر/الاختيار واقع بعد بوابة «إشعارات السيستم
// للمالك والإدارة بس»، والهارنس مابيسجّلش مستخدم في الجدول، فالبوابة بتردّ ٤٠٣ قبل ما نوصل
// للتحقق. اللي بيتقاس هنا البوابة؛ والمواضع الأربعة التانية اتشالت من البيسلاين وغطّاها
// الحارس (اتأكدت إنه بيفشل لو رجّعت واحد منهم — مكتوب في التقرير).
import { expect, it } from 'vitest';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const hit = async (method: string, path: string, body?: unknown, role: string | null = 'owner') => {
  const res = await call(frt, method, '/api' + path, { role: role as any, body });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;

it('إشعارات السيستم لمستخدم مش في الجدول ← not_permitted بسبب مفهوم', async () => {
  const r = await hit('GET', '/system/notifications');
  expect(r.status).toBe(403);
  expect(reason(r)).toBe('not_permitted');
});
