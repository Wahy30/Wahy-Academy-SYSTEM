-- قرار أحمد 6 ديسمبر 2026 (8:35 م): المحاسب ينشئ ويعدّل ويلغي مسودات الفواتير، والمالك أو الإدارة يعتمد.
-- العمود القديم actor_role عليه CHECK(IN ('owner','admin')) ومينفعش يتعدّل بـALTER، فبنضيف عمود تاني من غير قيد ضيق:
--   actor_role     = شريحة سقف الخصم المطبّقة (owner = سقف المالك، admin = السقف القياسي). المحاسب بياخد admin لأن سقفه القياسي.
--   actor_role_key = الدور الحقيقي للي عمل الصف (owner/admin/accountant). ده اللي بيتعرض في أي مراجعة.
-- actor_role مايتعرضش لوحده في أي مكان من غير actor_role_key جنبه (قرار 6 ديسمبر).
ALTER TABLE invoice_draft_history ADD COLUMN actor_role_key TEXT CHECK(actor_role_key IS NULL OR actor_role_key IN ('owner','admin','accountant'));

-- تريجر 1 من اتنين اتغيروا (0034): المحاسب يدخل مسودة أو استبدال أو إلغاء بس. التأكيد للمالك والإدارة.
DROP TRIGGER billing_draft_history_guard;
CREATE TRIGGER billing_draft_history_guard BEFORE INSERT ON invoice_draft_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL
  AND (COALESCE(u.role_key,u.role) IN ('owner','admin') OR (COALESCE(u.role_key,u.role)='accountant' AND NEW.status IN ('draft','superseded','cancelled'))))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;

-- تريجر 2 من اتنين اتغيروا (0036): الدور الحقيقي لازم يطابق actor_role_key، وشريحة السقف actor_role لازم تطابقه:
-- owner ← owner، admin ← admin، accountant ← admin (السقف القياسي). المحاسب مايسجّلش صف 'confirmed' أبدًا.
DROP TRIGGER billing_draft_discount_role;
CREATE TRIGGER billing_draft_discount_role BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('draft','confirmed') AND NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL
  AND NEW.actor_role_key IS NOT NULL AND COALESCE(u.role_key,u.role)=NEW.actor_role_key
  AND ((NEW.actor_role_key IN ('owner','admin') AND NEW.actor_role=NEW.actor_role_key)
    OR (NEW.actor_role_key='accountant' AND NEW.actor_role='admin' AND NEW.status='draft')))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
