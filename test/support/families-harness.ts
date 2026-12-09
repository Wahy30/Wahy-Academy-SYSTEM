// أدوات اختبار مهمة ٣ — بيانات وهمية بس (أسماء وهمية وأرقام 555-01xx).
import type { Env } from '../../src/worker/env';
import { beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
import { buildRuntime } from '../../src/worker/registry';
import { MODULES } from '../../src/worker/modules';
import { call, clearTeacherSuspensions } from './harness';

export const frt = buildRuntime(MODULES);

const STAFF: [string, Role][] = [
  ['u_owner', 'owner'], ['u_owner2', 'owner'], ['u_admin', 'admin'], ['u_sales', 'sales'], ['u_marketing', 'marketing'],
  ['u_coordinator', 'coordinator'], ['u_teacher', 'teacher'], ['u_sales2', 'sales'], ['u_teacher2', 'teacher'],
];

// جداول append-only (trigger بيمنع الحذف) — الاختبارات بس بتشيل كل حراس الجدول مؤقتًا وترجّعهم زي ما كانوا.
// `prep` بيتنفّذ بين شيل الحراس والحذف — للتخلص من مراجع داخلية (زي journal_entries.reversal_of)
// اللي بتخلي الحذف في مرة واحدة يكسر FK. resetFamilies لازم تشتغل أكتر من مرة في نفس الملف (عزل كل تست).
async function clearAppendOnly(table: string, prep: string[] = []) {
  // الجدول الفاضي مش محتاج شيل حراس ولا حذف — ده بيوفر معظم تكلفة التنضيف المتكرر (عزل كل تست).
  const n = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
  if (n === 0) return;
  const rows = (
    await env.DB
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?1 AND sql IS NOT NULL ORDER BY name")
      .bind(table)
      .all<{ name: string; sql: string }>()
  ).results;
  await env.DB.batch([
    ...rows.map((r) => env.DB.prepare(`DROP TRIGGER IF EXISTS ${r.name}`)),
    ...prep.map((sql) => env.DB.prepare(sql)),
    env.DB.prepare(`DELETE FROM ${table}`),
    ...rows.map((r) => env.DB.prepare(r.sql)),
  ]);
}

export async function resetFamilies() {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  await env.DB.batch([env.DB.prepare('DELETE FROM old_chats'),env.DB.prepare('DELETE FROM old_chat_batches')]);
  // stage_history append-only (trigger) — الاختبارات بس بتشيل الـ trigger مؤقتًا عشان تفضّي الجدول.
  const trg = await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'stage_history_no_delete'").first<{ sql: string }>();
  await env.DB.batch([
    env.DB.prepare('DROP TRIGGER IF EXISTS stage_history_no_delete'),
    env.DB.prepare('DELETE FROM stage_history'),
    ...(trg ? [env.DB.prepare(trg.sql)] : []),
  ]);
  // المرحلة ٢: الرسايل والإرسال لشريحة وتقارير التقدم والموافقات والمساعد بيشاوروا على الكروت والاشتراكات ← تتمسح الأول.
  await env.DB.batch(['broadcast_recipients', 'message_log', 'broadcasts', 'segments', 'message_templates', 'whatsapp_windows', 'progress_reports',
    'referral_asks', 'testimonial_consents', 'assistant_drafts', 'assistant_usage', 'respondio_credentials',
    // المرحلة ٣: سجل تحويلات ميتا بيشاور على الكروت.
    'meta_events', 'meta_audience_runs', 'meta_capi_credentials',
    // المرحلة ٤: الإيميل واللينكات والبوابة بيشاوروا على الكروت.
    'email_log', 'payment_links', 'portal_sessions', 'portal_logins'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  // مهمة ٧: الحصص والجداول والاشتراكات بتشاور على الكروت والمدرسين (والحصص على نفسها) ← تتمسح الأول. الباقات (seed) بتفضل.
  // الفواتير وأبناؤها بيمسكوا على الاشتراكات (invoice_issuances/invoice_lines/invoice_reviews) ← يتشالوا قبلها.
  await clearAppendOnly('invoice_issuances');
  await clearAppendOnly('invoice_reviews');
  await clearAppendOnly('invoice_lines');
  // المسودات بتمسك على الاشتراكات كمان (invoice_drafts.subscription_id) ← تتشال قبل الاشتراكات.
  await clearAppendOnly('invoice_draft_lines');
  await clearAppendOnly('invoice_draft_requests');
  await clearAppendOnly('invoice_draft_history');
  await clearAppendOnly('invoice_drafts');
  await env.DB.batch([
    // قرار 7 ديسمبر 2026: التغييرات المجدولة بتمسك على الاشتراكات (FK) ← تتمسح قبلها.
    env.DB.prepare('DELETE FROM subscription_scheduled_changes'),
    env.DB.prepare('DELETE FROM lesson_conflicts'), env.DB.prepare('DELETE FROM lessons WHERE rescheduled_to_id IS NOT NULL OR makeup_of_id IS NOT NULL'), env.DB.prepare('DELETE FROM lessons'),
    env.DB.prepare('DELETE FROM schedules'), env.DB.prepare('UPDATE subscriptions SET replaces_subscription_id = NULL'), env.DB.prepare('DELETE FROM subscriptions'),
    env.DB.prepare('DELETE FROM price_list'),
  ]);
  // مهمة ٦: التجارب بتشاور على الأطفال والكروت والمدرسين ← تتمسح الأول (الـ FK لنفسها: rescheduled_from_id).
  await env.DB.batch([env.DB.prepare('UPDATE trials SET rescheduled_from_id = NULL'), env.DB.prepare('DELETE FROM trials')]);
  // سجل تأجيل ترحيل الفواتير append-only وبيمسك على invoices ← يتشال قبل الفواتير.
  await clearAppendOnly('invoice_posting_deferrals');
  // سلسلة الفلوس كلها بتمسك على invoices/families ← بتتشال قبلهم بالترتيب (الأبناء الأول).
  await clearAppendOnly('payment_posting_deferrals');
  await clearAppendOnly('refund_posting_deferrals');
  // سلسلة الفلوس كلها append-only ومرتبة **أبناء → آباء**، وبتتمسح قبل القيود وقبل الكروت والمدرسين
  // (٩ ديسمبر ٢٠٢٦: اتوسّعت تشمل المرتجعات وأوراق الدائن والمصروفات والرواتب وإعلانات الميتا — كانت بتفضل
  // في الداتابيز لما التنضيف يتكرر في نفس الملف، وتكسر FK على `period_lock_actions` و`teachers`).
  await clearAppendOnly('refund_cancellation_receipts');
  await clearAppendOnly('refund_cancellations');
  await clearAppendOnly('refund_approval_cancellations');
  await clearAppendOnly('payment_request_allocations');
  await clearAppendOnly('payment_requests');
  await clearAppendOnly('credit_note_history');
  await clearAppendOnly('credit_notes');
  await clearAppendOnly('credit_lot_restores');
  await clearAppendOnly('refunds');
  await clearAppendOnly('refund_approvals');
  await clearAppendOnly('credit_applications');
  await clearAppendOnly('credit_ledger', ['UPDATE credit_ledger SET origin_id = NULL']);
  await clearAppendOnly('payment_reversal_receipts');
  await clearAppendOnly('payment_allocation_reversals');
  await clearAppendOnly('payment_reversals');
  await clearAppendOnly('payment_allocations');
  await clearAppendOnly('payments');
  await clearAppendOnly('payroll_history');
  await clearAppendOnly('payroll_payments');
  await clearAppendOnly('payroll_documents');
  await clearAppendOnly('expense_history');
  await clearAppendOnly('expense_payments');
  await clearAppendOnly('expenses');
  await clearAppendOnly('ad_spend_postings');
  await clearAppendOnly('ad_spend_entries');
  // الدفاتر كمان append-only: القيود والأقفال بتتفضّى بنفس الطريقة عشان كل تست يبدأ بدفاتر نضيفة
  // (قيد من تست قديم من غير مستنده بيطلع «orphan» ويمنع إقفال الشهر في التست اللي بعده).
  await clearAppendOnly('journal_lines');
  await clearAppendOnly('journal_entries', ['UPDATE journal_entries SET reversal_of = NULL']);
  await clearAppendOnly('period_lock_actions');
  await clearAppendOnly('period_locks');
  // مهمة ٥: جداول المدرسين بتشاور على users ← تتمسح الأول — وبعد سلسلة الفلوس، لأن `payroll_history` بيمسك على `teachers`.
  await clearTeacherSuspensions();
  await env.DB.prepare('DELETE FROM assistant_chats').run();
  await env.DB.batch(['teacher_rates', 'teacher_availability', 'teachers'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await env.DB.batch(
    // الفواتير بتشاور على الكروت (FK) — بتتمسح قبل الأسر، والأبناء قبلها بالترتيب.
    ['invoices', 'referrals', 'ads_attribution', 'preapproved_map', 'family_objections', 'qualification_answers', 'children', 'family_contacts', 'opt_out_suppression']
      .map((t) => env.DB.prepare(`DELETE FROM ${t}`))
      .concat([
        env.DB.prepare('UPDATE families SET merged_into_id = NULL'),
        env.DB.prepare('DELETE FROM families'),
        env.DB.prepare('DELETE FROM event_handlers_done'),
        env.DB.prepare('DELETE FROM events'),
        env.DB.prepare('DELETE FROM jobs'),
        env.DB.prepare('DELETE FROM tasks'),
        env.DB.prepare('DELETE FROM user_sessions'),
        env.DB.prepare('DELETE FROM login_attempts'),
        env.DB.prepare('DELETE FROM users'),
      ]),
  );
  const at = new Date().toISOString();
  await env.DB.batch(
    STAFF.map(([id, role]) =>
      env.DB.prepare(
        `INSERT INTO users (id, name, username, email, password_hash, role, active, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 'x', ?5, 1, ?6, ?6)`,
      ).bind(id, `Fake ${role}`, id, `${id}@example.test`, role, at),
    ).concat([
      // المحاسب: الدور المخزّن coordinator + role_key='accountant' (قرار الصلاحيات 7 ديسمبر 2026: المحاسب بيسجّل دفعات
      // وبيفتح شاشة الإقفال للقراءة، وledgerAuth بيتحقق من COALESCE(role_key, role)).
      env.DB.prepare(
        `INSERT INTO users (id, name, username, email, password_hash, role, role_key, active, created_at, updated_at) VALUES ('u_accountant', 'Fake accountant', 'u_accountant', 'u_accountant@example.test', 'x', 'coordinator', 'accountant', 1, ?1, ?1)`,
      ).bind(at),
    ]),
  );
}


// ==== عزل الحالة وأرقام فريدة (٩ ديسمبر ٢٠٢٦) ====
// تستات الملف الواحد بتشارك نفس D1 (مفيش عزل بين تست وتست)، فالتنضيف في `beforeAll` مرة واحدة بيخلي أي
// معرّف ثابت (رقم موبايل مثلاً) يتعمل في تست ويتلاقى موجود في اللي بعده → 409 duplicate_record.
// الملف بينادي `isolateFamilies()` بدل `beforeAll(resetFamilies)`: كل تست يبدأ من حالة معروفة، ومفيش تسريب.
export function isolateFamilies(setup?: () => unknown | Promise<unknown>, timeout = 120000) {
  beforeEach(async () => { await resetFamilies(); await setup?.(); }, timeout);
}

// أرقام فريدة للكروت: 5001..5999 محجوزة للـharness (مفيش ملف بيستخدمها)، والعدّاد لكل ملف على حدة،
// فمفيش تصادم بين رقم متولّد ورقم مكتوب بالإيد ولا بين تست وتست. ممنوع `Math.random()` لأرقام الكروت.
let phoneSeq = 5000;
export function nextPhone(): string {
  phoneSeq += 1;
  if (phoneSeq > 5999) throw new Error('nextPhone: الأرقام خلصت (٩٩٩ رقم للملف) — راجع التست');
  return '+1202555' + String(phoneSeq);
}

export const future = (days = 1) => new Date(Date.now() + days * 86400_000).toISOString();
export const past = (days = 1) => new Date(Date.now() - days * 86400_000).toISOString();

export function cardInput(phone: string, over: Record<string, unknown> = {}) {
  return {
    parent_name: 'Fake Parent',
    email: 'fake.parent@example.test',
    contacts: [{ phone, relation: 'mother' }],
    source_key: 'whatsapp_ad',
    next_step: 'call back',
    next_step_at: future(),
    assignee_id: 'u_sales',
    ...over,
  };
}

export async function req(method: string, path: string, role: Role | null, body?: unknown, envOverride?: Partial<Env>, user?: string) {
  const res = await call(frt, method, `/api${path}`, { role: role ?? undefined, user, body, envOverride });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

export async function createCard(phone: string, over: Record<string, unknown> = {}, role: Role = 'admin') {
  const r = await req('POST', '/families', role, cardInput(phone, over));
  if (r.status !== 201) {
    // رقم متكرر = معرّف ثابت اتسرّب من تست تاني في نفس الملف. الرسالة تقول العلاج بدل ما تتوه في 409.
    const hint = r.json?.error?.reason === 'duplicate_record'
      ? ` — الرقم ${phone} موجود قبل كده في نفس الملف: استخدم nextPhone() أو isolateFamilies()`
      : '';
    throw new Error(`create failed ${r.status} ${JSON.stringify(r.json)}${hint}`);
  }
  return r.json as { family: { id: string; updated_at: string; [k: string]: unknown }; contacts: any[]; children: any[] };
}

export const n = async (sql: string, ...p: unknown[]) => (await env.DB.prepare(sql).bind(...p).first<{ n: number }>())!.n;
