-- 0151: محاولات طلب رابط الدخول (قرار أحمد ٥:٣٧ م): الرد بقى بيقول صريح إن الإيميل متسجل،
-- فكل محاولة بتتسجل بهاش الإيميل والـ IP عشان الحد لكل إيميل ولكل IP. مفيش إيميل خام هنا.
CREATE TABLE portal_login_attempts (
  id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL,
  ip TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('sent', 'unregistered', 'cooldown', 'limited')),
  at TEXT NOT NULL
);
CREATE INDEX idx_portal_login_attempts_email ON portal_login_attempts (email_hash, at);
CREATE INDEX idx_portal_login_attempts_ip ON portal_login_attempts (ip, at);
