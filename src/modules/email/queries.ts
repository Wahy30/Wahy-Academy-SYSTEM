// قراءة بس — لوحدات تانية (البوابة بتبعت إيميل الدخول بنفس ربط Gmail والقالب).
export { gmailSender, siteOrigin } from './connection';
export { render } from './service';

export async function readTemplate(db: D1Database, key: 'portal_login' | 'payment_link' | 'overdue_reminder' | 'followup_1' | 'followup_2') {
  return db.prepare('SELECT subject, body FROM email_templates WHERE template_key = ?1 AND deleted_at IS NULL').bind(key).first<{ subject: string; body: string }>();
}
