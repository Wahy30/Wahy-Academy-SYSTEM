// استعلامات قراءة بس من tasks — الوحدات التانية (reports، صحة السيستم) بتستخدمها بدل ما تقرا الجدول.
export interface TaskRow {
  id: string;
  scope: 'family' | 'teacher' | 'system';
  family_id: string | null;
  subscription_id: string | null;
  teacher_id: string | null;
  type_key: string;
  title: string;
  due_at: string;
  assignee_id: string;
  status: 'open' | 'done' | 'cancelled';
  template_id: string | null;
  dedupe_key: string | null;
  created_at: string;
  updated_at: string;
}

/** المهام اللي بالـ dedupe keys دي (أي حالة). */
export async function tasksByDedupe(db: D1Database, keys: readonly string[]): Promise<TaskRow[]> {
  if (!keys.length) return [];
  const { results } = await db
    .prepare('SELECT * FROM tasks WHERE dedupe_key IN (SELECT value FROM json_each(?1)) AND deleted_at IS NULL')
    .bind(JSON.stringify(keys))
    .all<TaskRow>();
  return results;
}

/** شرط SQL: «فيه مهمة بالـ dedupe key ده» — `keyExpr` تعبير SQL (مثلًا `'group_link_timeout:' || trials.id`). */
export const taskExistsSql = (keyExpr: string) => `EXISTS (SELECT 1 FROM tasks WHERE dedupe_key = ${keyExpr})`;
