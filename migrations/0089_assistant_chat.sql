-- شات المساعد العائم: سؤال المستخدم ← رد من Workers AI في job بعد الطلب. مفيش family_id (المساعد مبيشوفش بيانات أسر).
CREATE TABLE assistant_chats (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  question TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 1000),
  page TEXT,
  answer TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  job_id TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_assistant_chats_user ON assistant_chats (user_id, created_at);
