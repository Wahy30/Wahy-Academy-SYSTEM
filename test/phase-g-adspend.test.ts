// Phase G: الصرف الإعلاني — سياسة واحدة (contracts/ad-spend-access)، مصدر واحد للصرف، وترحيل مايتلفّش.
// بيانات وهمية بس. كل اختبار هنا بيقابل واحد من الستة اللي المالك طلبها قبل الدمج.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { resetFamilies } from './support/families-harness';
import { http, ok, run, setSource, wipe, LEDGER_GUARDS, uuid } from './support/finance-routes';
import { ctx, admin } from './support/accounting-review-2';
import { createAdSpendAccount, ingestAdSpend } from '../src/modules/billing/ad-spend';
import { AD_SPEND_CATEGORY_KEY } from '../src/modules/billing/ad-spend-ledger';
import { ACCOUNTING_REASONS } from '../src/modules/billing/accounting-reasons';

const DAY = '2026-10-14';
const TABLES = ['ad_spend_postings', 'ad_spend_entries', 'ad_spend_observations', 'ad_spend_account_history', 'ad_spend_accounts'];
const GUARDS = ['billing_ad_spend_postings_no_delete', 'billing_ad_spend_entries_no_delete', 'billing_ad_spend_observations_no_delete', 'billing_ad_spend_account_history_no_delete', 'billing_ad_spend_accounts_no_delete'];
async function cleanup() {
  const found = (await env.DB.prepare('SELECT name FROM sqlite_master WHERE type=?1 AND name IN (?2,?3,?4,?5,?6)').bind('trigger', ...GUARDS).all<{ name: string }>()).results.map((r) => r.name);
  await wipe([...LEDGER_GUARDS, ...found], [...TABLES, 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks'], [env.DB.prepare('DELETE FROM settings WHERE key=?1').bind(AD_SPEND_CATEGORY_KEY)]);
}
// المحاسب مخزّن role='coordinator' + role_key='accountant' (0156) — بدون السيد ده مسارات القراءة بترجّع 403.
// ٨ ديسمبر ٢٠٢٦: الهارنس المشترك (`test/support/families-harness.ts:112`) بيدخل نفس الصف (`u_accountant`)
// جوّا `resetFamilies()` قبلنا، فالإدخال التاني كان بيخبط `UNIQUE constraint failed: users.username`.
async function seedAccountant() {
  if (await env.DB.prepare("SELECT 1 FROM users WHERE id='u_accountant' OR username='u_accountant'").first()) return;
  await run('INSERT INTO users(id,name,username,email,password_hash,role,role_key,active,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,1,?8,?8)', 'u_accountant', 'Fake accountant', 'u_accountant', 'u_accountant@example.test', 'x', 'coordinator', 'accountant', new Date().toISOString());
}
beforeEach(async () => { await cleanup(); await resetFamilies(); await seedAccountant(); await setSource('ad_spend', true); });
afterEach(cleanup);

const count = async (sql: string, ...args: unknown[]) => (await env.DB.prepare(sql).bind(...args).first<{ n: number }>())!.n;
const account = async (sync: string | null = null, cur = 'USD') => (await createAdSpendAccount(ctx(admin, env.DB, new Date()), { platform: 'meta', platform_account_id: 'fake_' + ulid(), currency: cur, sync_start_date: sync, active: true })).account_id;
// قفل الشهر: إدخال مباشر لصف القفل — changePeriodLock بيرفض الإقفال لو فيه مستندات مش مطابقة، وده مش موضوع الاختبارين دول.
const lockPeriod = (period = '2026-10') => run('INSERT INTO period_locks(id,period,created_at,created_by) VALUES(?1,?2,?3,?4)', ulid(), period, new Date().toISOString(), 'user:u_owner');
const manual = (account_id: string, amount: number, over: Record<string, unknown> = {}) => ({ account_id, day: DAY, campaign_key: 'account', currency: 'USD', amount, kind: 'base', reason_code: null, idempotency_key: uuid(), ...over });
const observation = (account_id: string, amount: number) => ({ account_id, day: DAY, campaign_key: 'account', currency: 'USD', amount, observed_at: '2026-10-15T09:00:00.000Z', idempotency_key: uuid() });
const entryRows = async (id: string) => env.DB.prepare('SELECT * FROM ad_spend_entries WHERE id=?1').bind(id).first<Record<string, unknown>>();

describe('Phase G — الصرف الإعلاني', () => {
  // 1) الاعتراف المزدوج: نفس الصرف مايتسجلش مرتين من مسارين، والدفتر ينتهي بقيد واحد.
  it('G1: نفس الصرف من المسار اليدوي ومن مسار المنصة مايعملش استحقاقين، والترحيل بيسيب قيد واحد', async () => {
    const manualOnly = await account(null);
    const entry = await ok<{ entry_id: string }>(http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(manualOnly, 1000) }));
    // نفس الصرف من مسار المنصة على نفس اليوم: مرفوض (اليوم ده يدوي بس)
    await expect(ingestAdSpend(ctx(admin, env.DB, new Date()), [observation(manualOnly, 1000)])).rejects.toMatchObject({ code: 'conflict' });
    // والعكس: حساب منصة عليه يوم من المنصة مايقبلش أساس يدوي
    const platform = await account('2026-10-01');
    await ingestAdSpend(ctx(admin, env.DB, new Date()), [observation(platform, 1000)]);
    const refused = await http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(platform, 1000) });
    expect([400, 409]).toContain(refused.status);
    // مستند واحد للصرف ده، وقيد واحد في الدفتر بعد الترحيل
    expect(await count("SELECT COUNT(*) AS n FROM ad_spend_entries WHERE account_id=?1 AND day=?2 AND campaign_key='account'", manualOnly, DAY)).toBe(1);
    await ok(http('POST', '/billing/ad-spend/entries/' + entry.entry_id + '/post', { role: 'owner' }));
    expect(await count("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='ad_spend' AND source_id=?1 AND status='posted'", entry.entry_id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='ad_spend' AND status='posted'")).toBe(1);
  });

  // 2) التكرار: نفس الطلب مرتين، إعادة محاولة، وطلبين متزامنين — حركة واحدة وقيد واحد.
  it('G2: نفس الطلب مرتين وإعادة المحاولة وطلبين متزامنين = حركة واحدة وقيد واحد', async () => {
    const a = await account(null);
    const body = manual(a, 700);
    const first = await ok<{ entry_id: string }>(http('POST', '/billing/ad-spend/manual', { role: 'owner', body }));
    const replay = await ok<{ entry_id: string }>(http('POST', '/billing/ad-spend/manual', { role: 'owner', body }));
    expect(replay.entry_id).toBe(first.entry_id);
    expect(await count('SELECT COUNT(*) AS n FROM ad_spend_entries WHERE account_id=?1', a)).toBe(1);
    const path = '/billing/ad-spend/entries/' + first.entry_id + '/post';
    const [r1, r2] = await Promise.all([http('POST', path, { role: 'owner' }), http('POST', path, { role: 'owner' })]);
    expect([r1.status, r2.status].sort()).toEqual([200, 200]);
    expect(await count('SELECT COUNT(*) AS n FROM ad_spend_postings WHERE id=?1', first.entry_id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='ad_spend' AND source_id=?1", first.entry_id)).toBe(1);
  });

  // 3) قفل الفترة: الترحيل العادي مرفوض، والتأجيل بيرحّل ويحفظ يوم الصرف الأصلي.
  it('G3: الترحيل في فترة مقفولة مرفوض، والتأجيل بيرحّل بيوم الصرف الأصلي محفوظ', async () => {
    const a = await account(null);
    const { entry_id } = await ok<{ entry_id: string }>(http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(a, 500) }));
    await lockPeriod();
    const refused = await http('POST', '/billing/ad-spend/entries/' + entry_id + '/post', { role: 'owner' });
    expect(refused.status).toBe(409);
    // الرسالة بتسمّي الشهر المقفول بالاسم (من القفل نفسه)، مش بتسيب المستخدم يحسبه من يوم الصرف.
    const refusal = (await refused.json() as { error: { reason?: string; message?: string } }).error;
    expect(refusal.reason).toBe('period_locked');
    expect(refusal.message).toContain('أكتوبر 2026');
    expect((await ok<{ period_locked: boolean }>(http('GET', '/billing/ad-spend/entries/' + entry_id, { role: 'owner' }))).period_locked).toBe(true);
    expect(await count('SELECT COUNT(*) AS n FROM ad_spend_postings WHERE id=?1', entry_id)).toBe(0);
    const deferred = await ok<{ journal_id: string }>(http('POST', '/billing/ad-spend/entries/' + entry_id + '/defer', { role: 'owner', body: { reason_code: 'late_ad_spend' } }));
    expect(deferred.journal_id).toBeTruthy();
    const row = await entryRows(entry_id);
    expect(row!.day).toBe(DAY); // يوم الصرف الأصلي ما اتغيّرش
    const posting = await env.DB.prepare('SELECT posting_date,reason_code FROM ad_spend_postings WHERE id=?1').bind(entry_id).first<{ posting_date: string; reason_code: string }>();
    expect(posting!.posting_date).not.toBe(DAY); // القيد في فترة مفتوحة
    expect(posting!.reason_code).toBe('late_ad_spend');
    // تقرير اليوم لسه بيعدّ المبلغ على يوم الصرف الأصلي
    const day = await ok<Record<string, unknown>>(http('GET', '/billing/ad-spend/day?account_id=' + a + '&day=' + DAY, { role: 'owner' }));
    expect(JSON.stringify(day)).toContain('500');
  });

  // 4) المسار العام للترحيل مايبقاش باب خلفي للصرف الإعلاني.
  it('G4: /billing/ledger/post-missing-journal مايترحّلش صرف إعلاني بره السياسة', async () => {
    const a = await account(null);
    const { entry_id } = await ok<{ entry_id: string }>(http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(a, 400) }));
    const body = { source_type: 'ad_spend', source_id: entry_id, reason: 'fictional repair' };
    for (const role of ['admin', 'accountant', 'marketing'] as const) {
      const r = await http('POST', '/billing/ledger/post-missing-journal', { role, body });
      expect(r.status, role).toBe(403);
    }
    // وحتى المالك: نفس قواعد الصرف الإعلاني بتتطبق (فترة مقفولة = مرفوض) — مفيش تحايل على القفل
    await lockPeriod();
    const owner = await http('POST', '/billing/ledger/post-missing-journal', { role: 'owner', body });
    expect(owner.status).toBe(409);
    expect(await count("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='ad_spend' AND source_id=?1", entry_id)).toBe(0);
  });

  // 5) العملة: وحدات صغيرة صحيحة، كل صف بعملته، مفيش جمع بين عملتين ومفيش تحويل ضمني.
  it('G5: المبالغ وحدات صغيرة صحيحة بعملتها، ومفيش جمع بين عملتين ولا تحويل', async () => {
    const usd = await account(null, 'USD'), egp = await account(null, 'EGP');
    await ok(http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(usd, 1234) }));
    await ok(http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(egp, 5678, { currency: 'EGP' }) }));
    // عملة مخالفة للحساب مرفوضة (مفيش تحويل ضمني)
    const wrong = await http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(usd, 100, { currency: 'EGP' }) });
    expect([400, 409]).toContain(wrong.status);
    // مبلغ مش صحيح (كسر عشري) مرفوض
    const fractional = await http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(usd, 12.5) });
    expect([400, 409]).toContain(fractional.status);
    const list = await ok<{ entries: Record<string, unknown>[] }>(http('GET', '/billing/ad-spend/entries?limit=50', { role: 'owner' }));
    expect(list.entries.every((e) => Number.isSafeInteger(e.amount))).toBe(true);
    expect(list.entries.map((e) => e.currency).sort()).toEqual(['EGP', 'USD']);
    expect(list).not.toHaveProperty('total');
    // تقرير اليوم لكل حساب بعملته بس
    for (const [id, cur] of [[usd, 'USD'], [egp, 'EGP']] as const) {
      const day = await ok<Record<string, unknown>>(http('GET', '/billing/ad-spend/day?account_id=' + id + '&day=' + DAY, { role: 'accountant' }));
      const text = JSON.stringify(day);
      // تقرير الحساب بعملته بس: مفيش عملة تانية ظاهرة ومفيش إجمالي مجمّع عبر العملات
      expect(text).toContain(cur);
      expect(text).not.toContain(cur === 'USD' ? 'EGP' : 'USD');
    }
  });

  // قراءة الأدوار: المالك والأدمن والمحاسب والتسويق يقرأوا، والمبيعات لأ (على مستوى المسار).
  it('G6-server: المسارات بتفتح للمالك والأدمن والمحاسب والتسويق وترفض المبيعات', async () => {
    for (const role of ['owner', 'admin', 'accountant', 'marketing'] as const) {
      const r = await http('GET', '/billing/ad-spend/entries?limit=10', { role });
      expect(r.status, role).toBe(200);
    }
    const sales = await http('GET', '/billing/ad-spend/entries?limit=10', { role: 'sales' });
    expect(sales.status).toBe(403);
    // والكتابة للمالك بس
    for (const role of ['admin', 'accountant', 'marketing', 'sales'] as const) {
      const r = await http('POST', '/billing/ad-spend/entries/' + ulid() + '/post', { role });
      expect(r.status, role).toBe(403);
    }
  });
  // 7) أسباب التأجيل: القايمة اللي الشاشة بتعرضها هي بالحرف اللي السيرفر بيقبله — والاسم المعروض للحساب واحد في القايمة والتفاصيل.
  it('G7: أسباب التأجيل من السيرفر كلها مقبولة، والحساب الإعلاني واحد في القايمة والتفاصيل', async () => {
    const a = await account(null);
    const reasons = await ok<{ reasons: { code: string; label: string }[] }>(http('GET', '/billing/ad-spend/defer-reasons', { role: 'marketing' }));
    expect(reasons.reasons.map((r) => r.code)).toEqual([...ACCOUNTING_REASONS.ad_defer]);
    expect(reasons.reasons.every((r) => r.label.trim().length > 0 && /[\u0600-\u06FF]/.test(r.label))).toBe(true);
    // مستند لكل سبب + واحد زيادة للكود اللي مش في القايمة، كلهن قبل قفل الشهر (الإدخال اليدوي بيرفض شهر مقفول).
    const ids: string[] = [];
    for (let i = 0; i < reasons.reasons.length + 1; i++) {
      const day = '2026-10-' + String(10 + i).padStart(2, '0');
      ids.push((await ok<{ entry_id: string }>(http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(a, 500, { day }) }))).entry_id);
    }
    await lockPeriod('2026-10');
    for (let i = 0; i < reasons.reasons.length; i++) {
      const posted = await ok<{ journal_id: string }>(http('POST', '/billing/ad-spend/entries/' + ids[i] + '/defer', { role: 'owner', body: { reason_code: reasons.reasons[i]!.code } }));
      expect(posted.journal_id).toBeTruthy();
    }
    // كود مش في القايمة (سبب عكس مصروف) مرفوض — يعني مفيش كود الشاشة تقدر تبعته والسيرفر يرفضه
    const bogus = await http('POST', '/billing/ad-spend/entries/' + ids[ids.length - 1] + '/defer', { role: 'owner', body: { reason_code: 'expense_cancelled' } });
    expect(bogus.status).toBe(400);
    // الاسم المعروض للحساب بييجي من السيرفر ونفسه في القايمة والتفاصيل، ومفتاح الحملة مش هو الاسم
    const list = await ok<{ entries: { id: string; account_label: string; campaign_key: string }[] }>(http('GET', '/billing/ad-spend/entries?limit=25', { role: 'marketing' }));
    const row = list.entries.find((e) => e.id === ids[0])!;
    expect(row.account_label).toContain('ميتا');
    expect(row.account_label).not.toBe(row.campaign_key);
    const detail = await ok<{ account_label: string }>(http('GET', '/billing/ad-spend/entries/' + ids[0], { role: 'marketing' }));
    expect(detail.account_label).toBe(row.account_label);
  });
  // 8) التأجيل في شهر مفتوح: الإجراء غلط على الحالة، مش «البيانات اتغيّرت» — سبب صريح إن الترحيل العادي هو الصح.
  it('G8: التأجيل في شهر مفتوح بيرجع سبب صريح إن الترحيل عادي، والشاشة بتعرضه زي ما هو', async () => {
    const a = await account(null);
    const { entry_id } = await ok<{ entry_id: string }>(http('POST', '/billing/ad-spend/manual', { role: 'owner', body: manual(a, 800) }));
    expect((await ok<{ period_locked: boolean }>(http('GET', '/billing/ad-spend/entries/' + entry_id, { role: 'owner' }))).period_locked).toBe(false);
    const refused = await http('POST', '/billing/ad-spend/entries/' + entry_id + '/defer', { role: 'owner', body: { reason_code: 'late_ad_spend' } });
    expect(refused.status).toBe(409);
    const refusal = (await refused.json() as { error: { reason?: string; message?: string } }).error;
    expect(refusal.reason).toBe('invalid_state');
    expect(refusal.message).toContain('ترحيل عادي');
    expect(await count('SELECT COUNT(*) AS n FROM ad_spend_postings WHERE id=?1', entry_id)).toBe(0);
    await ok(http('POST', '/billing/ad-spend/entries/' + entry_id + '/post', { role: 'owner' }));
    expect(await count("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='ad_spend' AND source_id=?1 AND status='posted'", entry_id)).toBe(1);
  });
});
