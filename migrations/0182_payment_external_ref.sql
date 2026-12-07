-- قرار 7 ديسمبر 2026 (ميوس/المحاسب، ودوت: مطابقة البنك ناقصة): الدفعة مفيهاش مرجع عملية خارجي مقروء،
-- فقاعدة «نفس مرجع العملية مستخدم مرتين» مكانتش موجودة أصلًا، والمحاسب مش قادر يربط دفعة بكشف بنك.
-- المرجع البنكي مش بيانات كارت: بنخزنه مقروء (مش hash) عشان المطابقة والبحث، بحدود طول وحروف آمنة،
-- وتفرّده على (العملة، الحساب المستلم، المرجع) — نفس المرجع على نفس الحساب/العملة = مرفوض.
ALTER TABLE payments ADD COLUMN external_ref TEXT;
CREATE UNIQUE INDEX idx_payments_external_ref ON payments(currency, COALESCE(account_id, ''), external_ref)
 WHERE external_ref IS NOT NULL AND deleted_at IS NULL;
CREATE TRIGGER billing_payment_external_ref_format BEFORE INSERT ON payments
WHEN NEW.external_ref IS NOT NULL AND (length(NEW.external_ref) < 3 OR length(NEW.external_ref) > 64 OR NEW.external_ref GLOB '*[^A-Za-z0-9 ._/-]*')
BEGIN SELECT RAISE(ABORT, 'billing_payment_external_ref_invalid'); END;
CREATE TRIGGER billing_payment_external_ref_format_update BEFORE UPDATE OF external_ref ON payments
WHEN NEW.external_ref IS NOT NULL AND (length(NEW.external_ref) < 3 OR length(NEW.external_ref) > 64 OR NEW.external_ref GLOB '*[^A-Za-z0-9 ._/-]*')
BEGIN SELECT RAISE(ABORT, 'billing_payment_external_ref_invalid'); END;
