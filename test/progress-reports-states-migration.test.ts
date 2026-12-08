// ميجريشن 0174 (تقارير التقدم: حالتين + نسخ): السلسلة كلها بتتطبق قبل التست من test/apply-migrations.ts،
// فالتست هنا بيرجّع الجدول لشكل 0087 بالحرف، بيزرع صف لكل حالة قديمة، بيشغّل ملف 0174 نفسه، وبعدين بيتحقق
// من الخريطة والترiggerين والقيد الحيّ. (طلب الأب 06/12/2026: ميجريشن تست مش سلسلة خضرا وبس.)
// كل تست بياخد معرّفات فريدة (tag) لأن نفس الـD1 شغّال لكل التستات في الملف.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

const MIGRATION = '0174_progress_reports_states.sql';
const NOW = '2026-12-06T07:00:00.000Z';
const REDACTED = '[REDACTED]';

// شكل 0087 الحرفي (الجدول + التريجرين) — مصدر الحقيقة للي كان قبل الميجريشن.
const OLD_SCHEMA = [
  `CREATE TABLE progress_reports (
    id TEXT PRIMARY KEY,
    subscription_id TEXT NOT NULL REFERENCES subscriptions (id),
    family_id TEXT NOT NULL REFERENCES families (id),
    child_id TEXT NOT NULL REFERENCES children (id),
    teacher_id TEXT NOT NULL REFERENCES teachers (id),
    month TEXT NOT NULL CHECK (month GLOB '[2-9][0-9][0-9][0-9]-[01][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
    memorized_from TEXT, memorized_to TEXT, level_key TEXT,
    rating INTEGER NOT NULL CHECK (typeof(rating) = 'integer' AND rating BETWEEN 1 AND 5),
    surah_completed INTEGER NOT NULL DEFAULT 0 CHECK (surah_completed IN (0, 1)),
    teacher_notes TEXT,
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewed', 'sent')),
    submitted_at TEXT NOT NULL, reviewed_by TEXT, reviewed_at TEXT, sent_to_parent_at TEXT, sent_by TEXT, message_id TEXT,
    created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
    UNIQUE (subscription_id, month)
  )`,
  `CREATE INDEX idx_progress_reports_family ON progress_reports (family_id)`,
  `CREATE INDEX idx_progress_reports_child ON progress_reports (child_id)`,
  `CREATE INDEX idx_progress_reports_teacher_month ON progress_reports (teacher_id, month)`,
  `CREATE INDEX idx_progress_reports_status ON progress_reports (status, submitted_at)`,
  `CREATE TRIGGER progress_reports_family_closed BEFORE INSERT ON progress_reports
   WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
   BEGIN SELECT RAISE(ABORT, 'family_closed'); END`,
  `CREATE TRIGGER progress_reports_anonymized_update BEFORE UPDATE ON progress_reports
   WHEN ((NEW.teacher_notes IS NOT NULL AND NEW.teacher_notes <> '${REDACTED}'))
     AND EXISTS (SELECT 1 FROM families WHERE id IN (OLD.family_id, NEW.family_id) AND anonymized_at IS NOT NULL)
   BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END`,
];

type Ids = { family: string; familyClosed: string; familyAnon: string; child: string; teacher: string; subscription: string };
let seq = 0;

async function seed(tag: string): Promise<Ids> {
  const k = tag + (++seq);
  const ids: Ids = { family: `fam_${k}`, familyClosed: `famc_${k}`, familyAnon: `fama_${k}`, child: `ch_${k}`, teacher: `t_${k}`, subscription: `sub_${k}` };
  const user = `u_${k}`, pkg = `pkg_${k}`;
  await env.DB.prepare(`INSERT INTO users (id, name, username, password_hash, role, created_at, updated_at) VALUES (?1, 'مالك تجريبي', ?2, 'x', 'owner', ?3, ?3)`).bind(user, `fictional_${k}`, NOW).run();
  await env.DB.prepare(`INSERT INTO packages (id, key, lesson_minutes, lessons_per_week, created_at, updated_at) VALUES (?1, ?1, 60, 1, ?2, ?2)`).bind(pkg, NOW).run();
  for (const family of [ids.family, ids.familyClosed, ids.familyAnon]) {
    await env.DB.prepare(`INSERT INTO families (id, source_key, next_step, next_step_at, assignee_id, created_at, updated_at) VALUES (?1, 'seed', 'next', ?2, ?3, ?2, ?2)`).bind(family, NOW, user).run();
  }
  await env.DB.prepare(`UPDATE families SET deleted_at = ?1 WHERE id = ?2`).bind(NOW, ids.familyClosed).run();
  await env.DB.prepare(`UPDATE families SET anonymized_at = ?1 WHERE id = ?2`).bind(NOW, ids.familyAnon).run();
  await env.DB.prepare(`INSERT INTO children (id, family_id, name, created_at, updated_at) VALUES (?1, ?2, 'طفل تجريبي', ?3, ?3)`).bind(ids.child, ids.family, NOW).run();
  await env.DB.prepare(`INSERT INTO teachers (id, name, gender, subjects, languages, max_weekly_minutes, created_at, updated_at) VALUES (?1, 'مدرس تجريبي', 'male', '["tajweed"]', '["ar"]', 600, ?2, ?2)`).bind(ids.teacher, NOW).run();
  await env.DB.prepare(
    `INSERT INTO subscriptions (id, child_id, family_id, teacher_id, package_id, agreed_amount, currency, status, start_date, schedule_tz, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 100, 'EGP', 'active', '2026-01-01', 'Africa/Cairo', ?6, ?6)`,
  ).bind(ids.subscription, ids.child, ids.family, ids.teacher, pkg, NOW).run();
  return ids;
}

/** تقرير بالشكل القديم (0087) — حالة واحدة من الثلاثة. */
const oldReport = (id: string, ids: Ids, month: string, status: string, reviewer: string) => env.DB.prepare(
  `INSERT INTO progress_reports (id, subscription_id, family_id, child_id, teacher_id, month, rating, surah_completed, teacher_notes, status, submitted_at, reviewed_by, reviewed_at, sent_to_parent_at, sent_by, created_at, updated_at)
   VALUES (?1, ?2, ?3, ?4, ?5, ?6, 4, 0, 'ملاحظات', ?7, ?8, ?9, ?10, ?11, ?12, ?8, ?8)`,
).bind(id, ids.subscription, ids.family, ids.child, ids.teacher, month, status, NOW, status === 'submitted' ? null : reviewer, status === 'submitted' ? null : NOW, status === 'sent' ? NOW : null, status === 'sent' ? reviewer : null).run();

async function resetToOldSchema() {
  await env.DB.prepare('DROP TABLE IF EXISTS progress_reports').run();
  for (const sql of OLD_SCHEMA) await env.DB.prepare(sql).run();
}

async function applyMigration() {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name === MIGRATION);
  expect(migration, `ميجريشن ${MIGRATION} مش موجود في قائمة الميجريشنز`).toBeDefined();
  for (const sql of migration!.queries) await env.DB.prepare(sql).run();
}

const columns = async () => (await env.DB.prepare('PRAGMA table_info(progress_reports)').all()).results.map((c) => c.name as string);
const row = async (id: string) => env.DB.prepare('SELECT * FROM progress_reports WHERE id = ?1').bind(id).first<Record<string, unknown>>();

describe('0174 progress_reports: حالتين + نسخ', () => {
  let ids: Ids;
  beforeEach(async () => { ids = await seed('m'); await resetToOldSchema(); });

  it('maps every old status to the two new states and drops the derived column', async () => {
    const reviewer = (await env.DB.prepare(`SELECT assignee_id AS u FROM families WHERE id = ?1`).bind(ids.family).first<{ u: string }>())!.u;
    await oldReport('rep_submitted', ids, '2026-09', 'submitted', reviewer);
    await oldReport('rep_reviewed', ids, '2026-10', 'reviewed', reviewer);
    await oldReport('rep_sent', ids, '2026-11', 'sent', reviewer);
    await applyMigration();
    const submitted = await row('rep_submitted'), reviewed = await row('rep_reviewed'), sent = await row('rep_sent');
    expect([submitted!.content_state, submitted!.send_state]).toEqual(['draft', 'not_sent']);
    expect([reviewed!.content_state, reviewed!.send_state]).toEqual(['approved', 'not_sent']);
    expect([sent!.content_state, sent!.send_state]).toEqual(['approved', 'sent']);
    expect(sent!.sent_to_parent_at).toBe(NOW); // البيانات القديمة اتحفظت
    expect(reviewed!.approved_by).toBe(reviewer);
    const cols = await columns();
    expect(cols).not.toContain('status');
    for (const col of ['support_points', 'next_month_plan', 'attendance_json', 'metrics_json', 'content_state', 'send_state', 'approved_by', 'approved_at', 'send_error', 'version', 'supersedes_id', 'superseded_by_id', 'correction_reason']) {
      expect(cols).toContain(col);
    }
    expect(submitted!.version).toBe(1);
  });

  it('keeps both guards aborting after the rebuild, and lets the redaction update through', async () => {
    const reviewer = (await env.DB.prepare(`SELECT assignee_id AS u FROM families WHERE id = ?1`).bind(ids.family).first<{ u: string }>())!.u;
    await oldReport('rep_old', ids, '2026-09', 'reviewed', reviewer);
    await applyMigration();
    // أسرة مقفولة: إدخال تقرير جديد بيترفض
    await expect(env.DB.prepare(
      `INSERT INTO progress_reports (id, subscription_id, family_id, child_id, teacher_id, month, rating, surah_completed, submitted_at, created_at, updated_at)
       VALUES ('rep_closed', ?1, ?2, ?3, ?4, '2026-10', 4, 0, ?5, ?5, ?5)`,
    ).bind(ids.subscription, ids.familyClosed, ids.child, ids.teacher, NOW).run()).rejects.toThrow(/family_closed/);
    // أسرة متخفية: أي كتابة نص حر بترفض — وده بيغطي الأعمدة الجديدة كمان
    await env.DB.prepare(`UPDATE progress_reports SET teacher_notes = ?1 WHERE id = 'rep_old'`).bind(REDACTED).run(); // مسح الملاحظات مسموح
    await env.DB.prepare(`UPDATE progress_reports SET family_id = ?1 WHERE id = 'rep_old'`).bind(ids.familyAnon).run();
    await expect(env.DB.prepare(`UPDATE progress_reports SET support_points = 'نص حر' WHERE id = 'rep_old'`).run()).rejects.toThrow(/family_anonymized/);
    await expect(env.DB.prepare(`UPDATE progress_reports SET next_month_plan = 'خطة' WHERE id = 'rep_old'`).run()).rejects.toThrow(/family_anonymized/);
    // نفس الـUPDATE اللي بيستخدمه الإخفاء (كل النصوص '[REDACTED]' والأرقام NULL) بيعدّي
    await env.DB.prepare(
      `UPDATE progress_reports SET teacher_notes = ?2, support_points = ?2, next_month_plan = ?2, correction_reason = ?2, attendance_json = NULL, metrics_json = NULL, updated_at = ?1 WHERE id = 'rep_old'`,
    ).bind(NOW, REDACTED).run();
    expect((await row('rep_old'))!.support_points).toBe(REDACTED);
  });

  it('refuses a second live report for the same subscription and month, and allows a documented correction', async () => {
    const reviewer = (await env.DB.prepare(`SELECT assignee_id AS u FROM families WHERE id = ?1`).bind(ids.family).first<{ u: string }>())!.u;
    await oldReport('rep_v1', ids, '2026-11', 'sent', reviewer);
    await applyMigration();
    const insertLive = (id: string, version: number, supersedes: string | null, reason: string | null) => env.DB.prepare(
      `INSERT INTO progress_reports (id, subscription_id, family_id, child_id, teacher_id, month, rating, surah_completed, submitted_at, created_at, updated_at, version, supersedes_id, correction_reason)
       VALUES (?1, ?2, ?3, ?4, ?5, '2026-11', 5, 0, ?6, ?6, ?6, ?7, ?8, ?9)`,
    ).bind(id, ids.subscription, ids.family, ids.child, ids.teacher, NOW, version, supersedes, reason).run();
    // تقرير حيّ تاني لنفس (اشتراك، شهر) ← مرفوض
    await expect(insertLive('rep_dup', 1, null, null)).rejects.toThrow(/UNIQUE/);
    // تصحيح: نقفل القديمة ونضيف نسخة ٢ موثّقة بسبب
    await env.DB.prepare(`UPDATE progress_reports SET superseded_by_id = 'rep_v2' WHERE id = 'rep_v1'`).run();
    await insertLive('rep_v2', 2, 'rep_v1', 'تصحيح خطأ في التقييم');
    const v2 = await row('rep_v2');
    expect([v2!.version, v2!.supersedes_id, v2!.content_state, v2!.send_state]).toEqual([2, 'rep_v1', 'draft', 'not_sent']);
    // نسخة ٢ من غير سبب تصحيح ← مرفوضة
    await expect(insertLive('rep_v3', 2, 'rep_v1', null)).rejects.toThrow(/CHECK/);
  });
});
