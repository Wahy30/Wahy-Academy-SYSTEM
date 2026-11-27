// استعلامات قراءة بس من جداول core — الوحدات التانية بتستخدمها بدل ما تقرا الجداول مباشرة.
import type { Role } from '../../contracts/types';

export interface UserRef {
  id: string;
  role: Role;
  active: boolean;
}

/** المستخدم ده موجود؟ (من غير أي بيانات حساسة). */
export async function getUserRef(db: D1Database, id: string): Promise<UserRef | null> {
  const r = await db
    .prepare('SELECT id, role, active FROM users WHERE id = ?1 AND deleted_at IS NULL')
    .bind(id)
    .first<{ id: string; role: Role; active: number }>();
  return r ? { id: r.id, role: r.role, active: r.active === 1 } : null;
}

/** subquery للمستخدمين النشطين — للـ JOIN/IN في استعلامات قراءة وحدات تانية. */
export const ACTIVE_USER_IDS_SQL = `SELECT id FROM users WHERE active = 1 AND deleted_at IS NULL`;
