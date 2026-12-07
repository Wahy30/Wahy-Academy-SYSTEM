// قرار ٧ ديسمبر ٢٠٢٦ (بند أحمد ٢): الإشعار لازم يفتح **مستنده** مش أول شاشة.
// الـ API بيحوّل مفتاح التكرار لمستنده (فاتورة/دفعة) وبيجيب الأسرة بتاعته عشان الواجهة تبني لينك
// كشف الحساب. المستند اللي اتمسح مبيطلعش مستند، فالإشعار بيفتح صفحته بدل لينك ميت.
import { beforeAll, it } from 'vitest';
import { listNotifications } from '../src/modules/core/notifications';
import { SYSTEM_NOTIFICATION_UPSERT } from '../src/shared/system-notifications';
import { ulid } from '../src/shared/ulid';
import { env, expect, resetFamilies, ctx, stmt, invoice, receipt, active } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { createCard } from './support/families-harness';

const at = '2026-03-10T12:00:00.000Z';
const notify = (key: string) => stmt(SYSTEM_NOTIFICATION_UPSERT).bind(ulid(), key, 'تنبيه تجريبي', at, 'user:u_owner').run();

beforeAll(resetFamilies, 120000);

it('الإشعار بيرجع مستنده وأسرته، والمستند الممسوح بيرجع null', async () => {
  await active('invoice', 'payment');
  const f = (await createCard('+12025559977')).family.id;
  const i = (await invoice(f, 'USD', false)).id;
  const p = (await record(ctx(), { ...receipt(f, i, 100), paid_at: at })).payment_id;

  await notify('invoice_cancelled:' + i);
  await notify('payment_reversed:' + p);
  await notify('invoice_amount_changed:inv_does_not_exist');
  await notify('cron_5m_failed:2026-03-10');

  const page = await listNotifications(env.DB, 'u_owner', 'all', null);
  const doc = (kind: 'invoice' | 'payment', id: string) => page.items.find(n => n.document?.kind === kind && n.document.id === id)?.document ?? null;
  expect(doc('invoice', i), 'الفاتورة بترجع بأسرتها').toEqual({ kind: 'invoice', id: i, family_id: f });
  expect(doc('payment', p), 'الدفعة بترجع بأسرتها').toEqual({ kind: 'payment', id: p, family_id: f });
  // المفتاح اللي مستنده مش موجود: مفيش لينك ميت.
  expect(page.items.filter(n => n.title === 'تنبيه تجريبي').length).toBe(4);
  expect(page.items.filter(n => n.document === null).length, 'المستند الممسوح + الإشعار اللي ملهوش مستند').toBe(2);
});
