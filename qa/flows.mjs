// Daily write flows on the throwaway local DB, each step as the role that does it in real life.
// Every step is recorded (status, error, timing); a failed step does not stop independent later steps.
import { call, uuid } from './client.mjs';
import { userIdFor } from './config.mjs';

const day = (offset = 0) => { const d = new Date(Date.now() + offset * 86400000); return d.toISOString().slice(0, 10); };
const weekday = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
const at = (iso, hhmmUtc) => `${iso}T${hhmmUtc}:00.000Z`;

export async function runFlows() {
  const steps = [], ids = {};
  const step = async (flow, name, role, method, path, body, expect = [200, 201]) => {
    const r = await call(role, method, path, typeof body === 'function' ? body() : body);
    const ok = expect.includes(r.status);
    steps.push({ flow, name, role, method, path, status: r.status, ok, error: ok ? null : r.error, ms: r.ms });
    return ok ? r.json : null;
  };

  // 1. Sales: a new card with source, next step and owner (CLAUDE.md §٧ rule 1)
  const fam = await step('families', 'create family card', 'sales', 'POST', '/families', { parent_name: 'QA Parent One', email: 'qa.parent1@example.test', contacts: [{ phone: '+12125550101', relation: 'mother' }], source_key: 'whatsapp_ad', next_step: 'call back', next_step_at: at(day(1), '15:00'), assignee_id: userIdFor('sales'), timezone: 'America/New_York' });
  ids.family = fam?.family?.id;
  const fam2 = await step('families', 'create second family (owner)', 'owner', 'POST', '/families', { parent_name: 'QA Parent Two', email: 'qa.parent2@example.test', contacts: [{ phone: '+13105550102', relation: 'father' }], source_key: 'whatsapp_ad', next_step: 'send offer', next_step_at: at(day(2), '16:00'), assignee_id: userIdFor('owner'), timezone: 'America/Los_Angeles' });
  ids.family2 = fam2?.family?.id;
  if (ids.family) {
    const ch = await step('families', 'add child', 'sales', 'POST', `/families/${ids.family}/children`, { name: 'QA Child One' });
    ids.child = ch?.children?.[0]?.id;
    await step('families', 'read family as sales (own card)', 'sales', 'GET', `/families/${ids.family}`);
  }
  if (ids.family2) { const ch2 = await step('families', 'add child to second family', 'owner', 'POST', `/families/${ids.family2}/children`, { name: 'QA Child Two' }); ids.child2 = ch2?.children?.[0]?.id; }

  // 2. Admin: teacher profile linked to the teacher account + weekly availability
  const t = await step('teachers', 'create teacher linked to account', 'admin', 'POST', '/teachers', { name: 'QA Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 1200, user_id: userIdFor('teacher') });
  ids.teacher = t?.teacher?.id;
  if (ids.teacher) for (let wd = 0; wd < 7; wd++) await step('teachers', `availability weekday ${wd}`, 'coordinator', 'POST', `/teachers/${ids.teacher}/availability`, { weekday: wd, start_local: '08:00', end_local: '23:30' });

  // 3. Trial: book (sales), attend + report (teacher), offer (sales)
  if (ids.child && ids.teacher) {
    const tr = await step('trials', 'book trial', 'sales', 'POST', '/trials', { child_id: ids.child, teacher_id: ids.teacher, starts_at: at(day(3), '17:00'), duration_min: 30 });
    ids.trial = tr?.trial?.id;
  }

  // 4. Subscription with a weekly schedule (coordinator) and lesson generation
  if (ids.child && ids.teacher) {
    const d1 = day(1), d2 = day(4);
    const sub = await step('subscriptions', 'create subscription + schedule', 'coordinator', 'POST', '/subscriptions', { child_id: ids.child, teacher_id: ids.teacher, package_id: 'pkg_m30_w2', currency: 'USD', tz: 'Africa/Cairo', schedules: [{ weekday: weekday(d1), start_local: '19:00' }, { weekday: weekday(d2), start_local: '19:00' }] });
    ids.subscription = sub?.subscription?.id;
  }
  if (ids.child2 && ids.teacher) {
    const sub2 = await step('subscriptions', 'create second subscription', 'coordinator', 'POST', '/subscriptions', { child_id: ids.child2, teacher_id: ids.teacher, package_id: 'pkg_m45_w3', currency: 'USD', tz: 'Africa/Cairo', schedules: [{ weekday: weekday(day(2)), start_local: '20:00' }, { weekday: weekday(day(5)), start_local: '20:00' }, { weekday: weekday(day(6)), start_local: '20:00' }] });
    ids.subscription2 = sub2?.subscription?.id;
  }
  await step('subscriptions', 'generate lessons (owner/admin only by design)', 'admin', 'POST', '/subscriptions/generate-lessons', {});
  const lessons = await step('subscriptions', 'list lessons (teacher sees own)', 'teacher', 'GET', `/lessons?from=${day(-1)}&to=${day(14)}`);
  ids.lesson = lessons?.lessons?.[0]?.id ?? lessons?.items?.[0]?.id;

  // 5. Billing: owner switches the ledger sources on (a fresh DB ships them all off), then draft → confirm (issue) → payment → statement
  const src = await step('billing', 'list ledger sources', 'owner', 'GET', '/billing/ledger/sources');
  const sources = src?.sources ?? src?.items ?? (Array.isArray(src) ? src : []);
  for (const s of sources.filter((x) => !x.active && ['invoice', 'payment', 'credit_note', 'credit_application', 'payment_reversal', 'refund', 'journal_reversal'].includes(x.code ?? x.source_type)))
    await step('billing', `activate ledger source ${s.code ?? s.source_type}`, 'owner', 'POST', `/billing/ledger/sources/${s.code ?? s.source_type}`, { active: true, expected_updated_at: s.updated_at });
  const month = day(0).slice(0, 7);
  const draftBody = (sub, family, amount) => ({ family_id: family, period_start: `${month}-01`, period_end: day(30), due_date: day(5), invoice_date: day(0), currency: 'USD', discount: { mode: 'bps', value: 0 }, lines: [{ subscription_id: sub, currency: 'USD', amount, discount: { mode: 'amount', value: 0 } }], idempotency_key: uuid() });
  if (ids.subscription && ids.family) {
    const d = await step('billing', 'create invoice draft', 'admin', 'POST', '/billing/invoice-drafts', draftBody(ids.subscription, ids.family, 4000));
    ids.draft = d?.draft_id;
    if (ids.draft) { const c = await step('billing', 'confirm (issue) invoice', 'owner', 'POST', `/billing/invoice-drafts/${ids.draft}/confirm`, {}); ids.invoice = c?.invoice_id ?? c?.invoice?.id; }
  }
  if (ids.subscription2 && ids.family2) {
    const d2 = await step('billing', 'create second invoice draft', 'owner', 'POST', '/billing/invoice-drafts', draftBody(ids.subscription2, ids.family2, 9000));
    if (d2?.draft_id) { const c2 = await step('billing', 'confirm second invoice', 'owner', 'POST', `/billing/invoice-drafts/${d2.draft_id}/confirm`, {}); ids.invoice2 = c2?.invoice_id ?? c2?.invoice?.id; }
  }
  if (ids.invoice) {
    await step('billing', 'invoice page', 'owner', 'GET', `/billing/invoices/${ids.invoice}/page`);
    const pay = (amount, txn_ref = null) => ({ family_id: ids.family, amount, currency: 'USD', paid_at: new Date().toISOString(), idempotency_key: uuid(), txn_ref, allocations: [{ invoice_id: ids.invoice, amount }] });
    // Observations kept as explicit steps (status documented, not counted as product failures): see the report's decisions section.
    await step('billing', 'sales records a payment (CLAUDE.md §١١ says allowed; server refuses)', 'sales', 'POST', '/billing/payments', pay(1500), [403]);
    await step('billing', 'accountant records a payment (grant billing.recordPayment:all; server: owner/admin only)', 'accountant', 'POST', '/billing/payments', pay(1500), [403]);
    await step('billing', 'payment with a realistic gateway reference (server accepts UUID only)', 'admin', 'POST', '/billing/payments', pay(1500, 'PAYPAL-7XK29384AB'), [400]);
    await step('billing', 'record partial payment', 'owner', 'POST', '/billing/payments', pay(1500));
    await step('billing', 'record remaining payment', 'admin', 'POST', '/billing/payments', pay(2500, uuid()));
    await step('billing', 'invoice is paid after two payments', 'owner', 'GET', `/billing/invoices/${ids.invoice}/page`);
  }
  if (ids.family) await step('billing', 'family statement', 'owner', 'GET', `/billing/families/${ids.family}/statement`);
  // Known defect «duplicate guard returns 409 on valid drafts»: the next, non-overlapping period must issue; the same period must be refused.
  if (ids.subscription && ids.family) {
    const next = { ...draftBody(ids.subscription, ids.family, 4000), period_start: day(31), period_end: day(61), due_date: day(36), invoice_date: day(0) };
    const dn = await step('billing', 'draft for the next period (valid, no overlap)', 'admin', 'POST', '/billing/invoice-drafts', next);
    if (dn?.draft_id) { const cn = await step('billing', 'issue next-period invoice (valid, no overlap)', 'owner', 'POST', `/billing/invoice-drafts/${dn.draft_id}/confirm`, {}); ids.invoice3 = cn?.invoice_id; }
    // §١١ «المبيعات: تسجيل دفعة» = طلب دفعة بيتأكد من المالك/الإدارة (فصل اللي بيسجل عن اللي بيعتمد)، مش دفعة مباشرة.
    if (ids.invoice3) {
      const req = await step('billing', 'sales submits a payment request on their family', 'sales', 'POST', '/billing/payment-requests', { family_id: ids.family, amount: 4000, currency: 'USD', paid_at: new Date().toISOString(), idempotency_key: uuid(), txn_ref: uuid(), allocations: [{ invoice_id: ids.invoice3, amount: 4000 }] });
      await step('billing', 'sales sees their own requests', 'sales', 'GET', '/billing/payment-requests/mine');
      if (req?.request_id) await step('billing', 'admin confirms the sales payment request', 'admin', 'POST', `/billing/payment-requests/${req.request_id}/confirm`, {});
    }
    const ds = await step('billing', 'draft for an already-issued period', 'admin', 'POST', '/billing/invoice-drafts', draftBody(ids.subscription, ids.family, 4000));
    if (ds?.draft_id) await step('billing', 'issuing an overlapping period is refused (409 expected)', 'owner', 'POST', `/billing/invoice-drafts/${ds.draft_id}/confirm`, {}, [409]);
  }
  // Subscription lifecycle: pause then resume (coordinator)
  if (ids.subscription2) {
    const cur = await step('subscriptions', 'read subscription', 'coordinator', 'GET', `/subscriptions/${ids.subscription2}`);
    const s = cur?.subscription ?? cur;
    const paused = s?.updated_at ? await step('subscriptions', 'pause subscription', 'coordinator', 'POST', `/subscriptions/${ids.subscription2}/pause`, { return_date: day(20), expected_updated_at: s.updated_at }) : null;
    const ps = paused?.subscription;
    if (ps?.updated_at) await step('subscriptions', 'resume subscription', 'coordinator', 'POST', `/subscriptions/${ids.subscription2}/resume`, { expected_updated_at: ps.updated_at });
  }

  // 6. Tasks + reports read paths as the roles that use them daily
  await step('tasks', 'tasks list (sales own)', 'sales', 'GET', '/tasks');
  await step('reports', 'funnel report (owner)', 'owner', 'GET', `/reports/funnel?from=${month}-01&to=${day(0)}`);
  return { steps, ids };
}
