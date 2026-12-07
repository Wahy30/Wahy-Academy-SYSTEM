// أداء 0197: الاستعلامات دي لازم تفضل ماشية بفهرس (SEARCH أو SCAN بفهرس مرتب) ومن غير TEMP B-TREE للترتيب.
// الاستعلامات منسوخة بنفس شكلها من الكود (trials/service list، families boardCardsStatement، portal login، drive-backup).
// لو حد غيّر الاستعلام أو شال الفهرس، الخطة هتتغير والتيست ده هيقول فين.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

async function plan(sql: string, n: number): Promise<string[]> {
  const args = Array.from({ length: n }, () => 'x');
  return (await env.DB.prepare('EXPLAIN QUERY PLAN ' + sql).bind(...args).all<{ detail: string }>()).results.map((r) => r.detail);
}
const noTempSort = (p: string[]) => !p.some((d) => /TEMP B-TREE FOR (ORDER BY|LAST TERM)/.test(d));

describe('0197 — فهارس السرعة', () => {
  it('قايمة التجارب من غير فلتر: بتمشي على idx_trials_starts_id ومن غير ترتيب مؤقت', async () => {
    const p = await plan('SELECT * FROM trials WHERE deleted_at IS NULL AND 1 = 1 ORDER BY starts_at, id LIMIT ?', 1);
    expect(p.some((d) => d.includes('idx_trials_starts_id')), p.join(' | ')).toBe(true);
    expect(noTempSort(p), p.join(' | ')).toBe(true);
  });
  it('قايمة التجارب بفلتر الحالة: idx_trials_status_starts_id ومن غير ترتيب مؤقت', async () => {
    const p = await plan('SELECT * FROM trials WHERE deleted_at IS NULL AND status = ? ORDER BY starts_at, id LIMIT ?', 2);
    expect(p.some((d) => /SEARCH trials USING INDEX idx_trials_status_starts_id \(status=\?\)/.test(d)), p.join(' | ')).toBe(true);
    expect(noTempSort(p), p.join(' | ')).toBe(true);
  });
  it('عمود الـKanban بالـcursor: idx_families_stage_next ومن غير ترتيب مؤقت', async () => {
    const p = await plan('SELECT id FROM families WHERE deleted_at IS NULL AND stage_key = ? AND 1 = 1 AND (next_step_at > ? OR (next_step_at = ? AND id > ?)) ORDER BY next_step_at, id LIMIT ?', 5);
    expect(p.some((d) => d.includes('idx_families_stage_next')), p.join(' | ')).toBe(true);
    expect(noTempSort(p), p.join(' | ')).toBe(true);
  });
  it('دخول البوابة بالإيميل: SEARCH على تعبير lower(trim(email)) مش لفّة على كل الأسر', async () => {
    const p = await plan('SELECT id, portal_auth_version FROM families WHERE lower(trim(email)) = ?1 AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL LIMIT 5', 1);
    expect(p.some((d) => /SEARCH families USING INDEX idx_families_email_norm \(<expr>=\?\)/.test(d)), p.join(' | ')).toBe(true);
  });
  it('آخر job من نوع معيّن: SEARCH بالنوع ومن غير ترتيب مؤقت', async () => {
    const p = await plan('SELECT status, error FROM jobs WHERE type=?1 ORDER BY created_at DESC LIMIT 1', 1);
    expect(p.some((d) => /SEARCH jobs USING INDEX idx_jobs_type_created \(type=\?\)/.test(d)), p.join(' | ')).toBe(true);
    expect(noTempSort(p), p.join(' | ')).toBe(true);
  });
});
