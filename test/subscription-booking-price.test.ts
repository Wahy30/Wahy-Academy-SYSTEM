// D1 (٩ ديسمبر ٢٠٢٦): فورم الاشتراك كان مفيهوش سعر خالص. قرار المالك: السعر **للعرض بس** من قائمة الأسعار،
// من غير أي خانة تعديل — وقرار أحمد ٢٩ نوفمبر إن السعر ثابت شهري من قائمة الأسعار.
// التست ده بيثبّت عقد الراوت: بيرجّع نفس السطر اللي الإنشاء هيستخدمه (باقة + عملة + تاريخ البداية)،
// ومبيسرّبش أي مبلغ لمين معندوش billing.read.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../src/shared/time';
import { req, resetFamilies } from './support/families-harness';

const PKG = 'pkg_m30_w2';
const D = addDays(localDate(new Date()), 1);
const PATH = '/subscriptions/booking/price';

beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n')).run();
});

const seededPrice = () =>
  env.DB
    .prepare("SELECT amount, effective_from FROM price_list WHERE package_id = ?1 AND currency = 'USD' AND deleted_at IS NULL ORDER BY effective_from DESC LIMIT 1")
    .bind(PKG)
    .first<{ amount: number; effective_from: string }>();

describe('GET /subscriptions/booking/price — السعر للعرض بس (D1)', () => {
  it('المالك بياخد نفس سطر قائمة الأسعار الساري في تاريخ البداية', async () => {
    const row = (await seededPrice())!;
    const r = await req('GET', `${PATH}?package_id=${PKG}&currency=USD&start_date=${D}`, 'owner');
    expect(r.status).toBe(200);
    expect(r.json.price).toEqual({ id: expect.any(String), amount: row.amount, currency: 'USD', effective_from: row.effective_from });
  });

  it('من غير start_date بيرجّع السعر الساري النهارده', async () => {
    const row = (await seededPrice())!;
    const r = await req('GET', `${PATH}?package_id=${PKG}&currency=USD`, 'owner');
    expect(r.status).toBe(200);
    expect(r.json.price.amount).toBe(row.amount);
  });

  it.each(['teacher', 'coordinator', 'sales'] as const)('%s من غير billing.read: مفيش سعر خالص، ومفيش مبلغ في الرد', async (role) => {
    const r = await req('GET', `${PATH}?package_id=${PKG}&currency=USD&start_date=${D}`, role);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ price: null });
    expect(JSON.stringify(r.json)).not.toContain(String((await seededPrice())!.amount));
  });

  it('مفيش سعر للعملة دي أو قبل أول سعر ساري ← null، مش تخمين', async () => {
    // الـseed بيحط أسعار USD بس — مفيش سطر EGP، فالرد لازم يكون null مش تخمين.
    const egp = await req('GET', `${PATH}?package_id=${PKG}&currency=EGP&start_date=${D}`, 'owner');
    expect(egp.status).toBe(200);
    expect(egp.json).toEqual({ price: null });
    const before = await req('GET', `${PATH}?package_id=${PKG}&currency=USD&start_date=2025-12-31`, 'owner');
    expect(before.json).toEqual({ price: null });
  });

  it('طلب ناقص أو غلط بيترفض برسالة مفهومة، مش سعر', async () => {
    const missing = await req('GET', `${PATH}?currency=USD`, 'owner');
    expect(missing.status).toBe(400);
    const badCurrency = await req('GET', `${PATH}?package_id=${PKG}&currency=EUR`, 'owner');
    expect(badCurrency.status).toBe(400);
  });
});
