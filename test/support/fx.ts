// قرار 3 (6 ديسمبر 2026): الاعتماد بيحسب مكافئ الجنيه بسعر صرف مثبّت. الاختبارات اللي بتعتمد عمليات بالدولار
// لازم يكون فيه سعر مسجّل قبل تاريخ العملية — نفس اللي بيحصل في النظام الحقيقي من شاشة أسعار الصرف.
export const TEST_USD_EGP_RATE = 50_000_000; // 50 جنيه للدولار
export async function seedUsdEgpRate(db: D1Database, effective_date = '2025-01-01'): Promise<void> {
  const id = 'fx_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  await db.prepare("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by) VALUES(?1,'USD','EGP',?2,?3,1000000,?4,'2025-01-01T00:00:00.000Z','system:test_seed')")
    .bind(id, effective_date, TEST_USD_EGP_RATE, id).run();
}
