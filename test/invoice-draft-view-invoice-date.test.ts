// عيب فلوس 5 ديسمبر: بعد «حفظ كمسودة» كان الإصدار بيتقفل للأبد ببانر «المسودة مختلفة عن المعاينة».
// السبب: رد قراءة المسودة (readDraftView) مكانش بيرجّع invoice_date، والواجهة بتقارن الحقول كلها،
// فالمقارنة بتفشل دايمًا. التست ده بيقفل الباب: الرد لازم يرجع تاريخ الفاتورة، والمقارنة تنجح.
import { beforeAll, describe, expect, it } from 'vitest';
import { env, ctx, admin, jan, run, resetFamilies, active } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { ulid } from '../src/shared/ulid';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { readDraftView } from '../src/modules/billing/finance-invoice';
import { preview, sameFacts } from '../src/modules/billing/ui/invoice/validation';
import type { Policy } from '../src/modules/billing/ui/invoice/types';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); }, 120000);

describe('قراءة المسودة بعد الحفظ', () => {
  it('بترجّع تاريخ الفاتورة، والمقارنة مع المعاينة بتنجح (الإصدار مش بيتقفل)', async () => {
    const at = jan.toISOString();
    const family = (await createCard('+12125559002')).family.id;
    const teacher = ulid(), child = ulid(), sub = ulid();
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'T','male',600,?2,?2)", teacher, at);
    await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'C',?3,?3)", child, family, at);
    await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',5000,'USD','2026-01-01','Africa/Cairo',?5,?5)", sub, child, family, teacher, at);
    const body = { family_id: family, period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-01-20', invoice_date: '2026-01-15', currency: 'USD', discount: { mode: 'amount', value: 0 }, lines: [{ subscription_id: sub, currency: 'USD', amount: 5000, discount: { mode: 'amount', value: 0 } }] };
    const c = ctx(admin, env.DB, jan);
    const created = await createInvoiceDraft(c, body);
    const view = await readDraftView(c, created.draft_id as string);
    expect(view.invoice_date).toBe('2026-01-15');
    const policy = { actor_role: 'admin', cap_bps: view.cap_bps, standard_cap_bps: view.cap_bps } as Policy;
    const p = preview({ ...body, lines: view.lines.map(l => ({ subscription_id: l.subscription_id, currency: l.currency, amount: l.amount, discount: { mode: l.discount_mode, value: l.discount_value } })) } as never, policy);
    if (!p.ok) throw new Error('preview failed: ' + p.message);
    expect(sameFacts(p.facts, view as never)).toBe(true);
  }, 120000);
});
