// قرار اللجنة 7 ديسمبر 2026 (بند ٤ من مراجعة جيميناي v4 ثم حكم اللجنة): عند إنشاء مسودة فاتورة فترة البداية،
// فاتورة **صادرة** بتغطي نفس الفترة لنفس الطفل = منع برسالة فيها رقمها،
// ومسودة **نشطة** بتغطي نفس الفترة = منع كذلك (الحارس على رأس الفاتورة في stageDraft).
// التحذير اللي كان بيسمح بالتكرار اتشال: اللي بيمنع التكرار لازم يمنعه، مش ينبّه عليه.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';
import { endOfMonth } from '../src/modules/subscriptions/subscription-invoice';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
});

const TODAY = localDate(new Date());
const PAST = addDays(TODAY, -30);

async function teacher() {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
  return id;
}
async function family() {
  const c = await createCard('+12025550311', { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  return { childId: (ch.json.children as { id: string }[])[0]!.id, familyId: c.family.id as string };
}
const body = (childId: string, teacherId: string, day: string, at = '16:00', over: Record<string, unknown> = {}) => ({
  child_id: childId, teacher_id: teacherId, package_id: 'pkg_m60_w2', currency: 'USD', tz: CAIRO_TZ,
  start_date: PAST, backdate_reason: 'إدخال الاشتراكات الحالية في النظام',
  schedules: [{ weekday: weekdayOf(day), start_local: at }, { weekday: weekdayOf(addDays(day, 3)), start_local: at }], ...over,
});
const ok = (r: { status: number; json: unknown }) => {
  if (r.status !== 201) throw new Error(`create ${r.status} ${JSON.stringify(r.json)}`);
  return r.json as Record<string, never>;
};

/** فاتورة صادرة حقيقية بتغطي نفس الفترة، عشان الفحص يلاقيها بالـJOIN على بنود الفاتورة. */
async function issueInvoiceFor(familyId: string, subId: string, reference: string) {
  const id = 'inv_' + reference.replace(/[^a-z0-9]/gi, '');
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO invoices (id, family_id, period_start, period_end, due_date, currency, subtotal, discount_total, total, status, created_at, created_by, updated_at, reference, invoice_date)
     VALUES (?1, ?2, ?3, ?4, ?5, 'USD', 10000, 0, 10000, 'open', ?6, 'u_owner', ?6, ?7, ?3)`,
  ).bind(id, familyId, PAST, endOfMonth(PAST), PAST, now, reference).run();
  await env.DB.prepare(
    `INSERT INTO invoice_lines (id, invoice_id, subscription_id, currency, amount, discount_amount, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, 'USD', 10000, 0, ?4, 'u_owner', ?4)`,
  ).bind('il_' + id, id, subId, now).run();
  return reference;
}

describe('تعارض فترة المسودة عند إدخال اشتراك جاري', () => {
  it('أول اشتراك ماضي بيعمل مسودة من غير تحذير', async () => {
    const t = await teacher(), f = await family();
    const r = ok(await req('POST', '/subscriptions', 'owner', body(f.childId, t, PAST)));
    const d = r.invoice_draft as { draft_id?: string; warning?: unknown; blocked?: boolean };
    expect(typeof d.draft_id).toBe('string');
    expect(d.blocked).toBeUndefined();
  });

  it('مسودة نشطة بتغطي نفس الفترة = منع برقم المسودة، والاشتراك نفسه بيتسجل', async () => {
    const t = await teacher(), f = await family();
    const first = ok(await req('POST', '/subscriptions', 'owner', body(f.childId, t, PAST)));
    const firstDraft = (first.invoice_draft as { draft_id: string }).draft_id;

    const second = ok(await req('POST', '/subscriptions', 'owner', body(f.childId, t, addDays(PAST, 1), '17:00')));
    expect(typeof (second.subscription as { id: string }).id).toBe('string');
    const d = second.invoice_draft as { draft_id?: string; blocked?: boolean; reason?: string; message?: string; existing?: { existing_id?: string; existing_kind?: string } };
    expect(d.blocked).toBe(true);
    expect(d.reason).toBe('duplicate_record');
    expect(d.draft_id).toBeUndefined();
    expect(d.message).toContain(firstDraft);
    expect(d.existing?.existing_id).toBe(firstDraft);
    expect(d.existing?.existing_kind).toBe('draft');
    const rows = await env.DB.prepare('SELECT count(*) AS n FROM invoice_draft_lines WHERE subscription_id = ?1').bind((second.subscription as { id: string }).id).first<{ n: number }>();
    expect(rows!.n).toBe(0);
  });

  it('فاتورة صادرة بتغطي نفس الفترة = منع، والرسالة فيها رقم الفاتورة', async () => {
    const t = await teacher(), f = await family();
    const first = ok(await req('POST', '/subscriptions', 'owner', body(f.childId, t, PAST)));
    const subId = (first.subscription as { id: string }).id;
    await issueInvoiceFor(f.familyId, subId, 'INV-2026-000777');

    const second = ok(await req('POST', '/subscriptions', 'owner', body(f.childId, t, addDays(PAST, 1), '17:00')));
    const d = second.invoice_draft as { draft_id?: string; blocked?: boolean; reason?: string; message?: string };
    expect(d.blocked).toBe(true);
    expect(d.reason).toBe('duplicate_record');
    expect(d.draft_id).toBeUndefined();
    expect(d.message).toContain('INV-2026-000777');
    // ومفيش مسودة اتكتبت للاشتراك التاني
    const rows = await env.DB.prepare('SELECT count(*) AS n FROM invoice_draft_lines WHERE subscription_id = ?1').bind((second.subscription as { id: string }).id).first<{ n: number }>();
    expect(rows!.n).toBe(0);
  });
});
