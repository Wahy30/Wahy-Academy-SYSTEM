// قاعدة ٧ ديسمبر ٢٠٢٦ (الأب): أي جدول بيدخل في قرار «الجدول محدّث ولا لأ» لازم يكون مسجّل ومُختبر.
// العيب اللي الملف ده بيمنعه: `FINGERPRINT_TABLES` كانت بتقرا جداول المستندات بس، وأدلة الترحيل المؤجّل
// وأفعال إقفال الفترة (اللي بتحدد ظهور `posting_date_mismatch`) مش فيها — فالـdeferrals اتكتبت والبصمة
// ما اتحركتش، والعدّاد فضل صفر و`can_close` true وفي الداتا ٥ بنود.
import { beforeAll, it } from 'vitest';
import { env, expect, resetFamilies } from './support/accounting-review-2';
import { RECON_VIEWS, FINGERPRINT_TABLES, EVIDENCE_TABLES, prepareIssueRefresh, computeFingerprint } from '../src/modules/billing/reconciliation-issues-store';

beforeAll(resetFamilies, 120000);

/** الجداول الحقيقية اللي الـ13 view بتقراها — من نص الـview في `sqlite_master`، مش من قايمة مكتوبة بالإيد. */
async function viewBaseTables(): Promise<string[]> {
  const all = (await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type IN ('view','table') AND sql IS NOT NULL").all<{ name: string; sql: string }>()).results ?? [];
  const byName = new Map(all.map((r) => [r.name, r.sql]));
  const base = new Set<string>();
  const walk = (name: string, seen: Set<string>) => {
    if (seen.has(name)) return; seen.add(name);
    const sql = byName.get(name); if (!sql) return;
    for (const m of sql.matchAll(/\b(?:FROM|JOIN)\s+([a-z_][a-z0-9_]*)/gi)) {
      const t = m[1]!; const def = byName.get(t); if (!def) continue;
      if (/^\s*CREATE\s+VIEW/i.test(def)) walk(t, seen); else base.add(t);
    }
  };
  for (const v of RECON_VIEWS) walk(v, new Set());
  return [...base].sort();
}

it('كل جدول بتقراه الـ13 view لازم يكون في البصمة — أي جدول ناقص = أحمر', async () => {
  const base = await viewBaseTables();
  expect(base.length).toBeGreaterThan(30);
  const watched = new Set(FINGERPRINT_TABLES.map((t) => t.table));
  const missing = base.filter((t) => !watched.has(t));
  expect(missing).toEqual([]);
  // جداول الدليل جزء من البصمة كمان (مش بس الجداول اللي الـviews بتقراها).
  for (const t of EVIDENCE_TABLES) expect(watched.has(t)).toBe(true);
  // البصمة بتتحسب فعلًا من غير خطأ: كل عمود وقت في القايمة موجود في جدوله.
  expect((await computeFingerprint(env.DB)).length).toBe(64);
});

it('كتابة على جدول دليل بتحرّك البصمة حتى لو المستند ما اتلمسش', async () => {
  const before = await computeFingerprint(env.DB);
  const stmts = prepareIssueRefresh(env.DB, [{ table: 'invoice_posting_deferrals', id: 'x' }], new Date('2026-12-07T01:37:00.000Z'));
  expect(stmts.length).toBeGreaterThan(0);
  await env.DB.batch(stmts);
  expect(await computeFingerprint(env.DB)).not.toBe(before);
  // وكتابة مش من جداول المصدر ولا الدليل مالهاش أي تأثير (مفيش شغل زيادة على كل قراءة).
  expect(prepareIssueRefresh(env.DB, [{ table: 'users', id: 'x' }], new Date())).toEqual([]);
}, 60000);
