// ٨ ديسمبر ٢٠٢٦ — مستخدم مالي حقيقي في الجدول لاختبارات مسارات الفوترة.
// السبب: بوابة `finance-auth` بتقرا جدول `users`، والـresolver التجريبي بيرجّع مستخدم وهمي من غير صف،
// فكل مسارات billing كانت بترد ٤٠٣ في التست. الدالة دي بتزرع الصفوف اللي البوابة بتدور عليها.
import { env } from 'cloudflare:test';

export const FINANCE_USERS = [
  { id: 'u_owner', name: 'مالك تجريبي', role: 'owner' },
  { id: 'u_admin', name: 'إداري تجريبي', role: 'admin' },
] as const;

export async function seedFinanceUsers(): Promise<void> {
  const at = new Date().toISOString();
  const values = FINANCE_USERS.map((u) => `('${u.id}','${u.name}','${u.id}','x','${u.role}',1,?1,?1)`).join(',');
  await env.DB.prepare(
    `INSERT OR IGNORE INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES ${values}`
  ).bind(at).run();
}
