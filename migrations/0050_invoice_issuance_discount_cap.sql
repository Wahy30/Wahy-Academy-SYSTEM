-- AUD-015: enforce the existing role-sensitive discount cap at new issuance receipt insertion.
-- Same provisional settings/defaults and numeric parsing as 0036; no historical rewrite or new policy.
-- Applies to both legacy and managed-draft receipt writes; does not claim full raw invoice immutability (A06).
CREATE TRIGGER billing_issuance_discount_cap BEFORE INSERT ON invoice_issuances
WHEN NOT EXISTS(
 SELECT 1 FROM invoices i JOIN users u ON 'user:'||u.id=NEW.created_by
 CROSS JOIN (SELECT
  COALESCE((SELECT CASE WHEN json_valid(value_json) THEN CASE WHEN json_type(value_json) IN ('integer','real') AND json_extract(value_json,'$') BETWEEN 0 AND 10000 AND json_extract(value_json,'$')=CAST(json_extract(value_json,'$') AS INTEGER) THEN CAST(json_extract(value_json,'$') AS INTEGER) ELSE -1 END ELSE -1 END FROM settings WHERE key='finance.invoice_discount_cap_bps' AND deleted_at IS NULL),2000) AS standard_cap,
  COALESCE((SELECT CASE WHEN json_valid(value_json) THEN CASE WHEN json_type(value_json) IN ('integer','real') AND json_extract(value_json,'$') BETWEEN 0 AND 10000 AND json_extract(value_json,'$')=CAST(json_extract(value_json,'$') AS INTEGER) THEN CAST(json_extract(value_json,'$') AS INTEGER) ELSE -1 END ELSE -1 END FROM settings WHERE key='finance.invoice_discount_owner_cap_bps' AND deleted_at IS NULL),10000) AS owner_cap
 ) c
 WHERE i.id=NEW.invoice_id AND i.created_by=NEW.created_by AND i.deleted_at IS NULL
 AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL
 AND c.standard_cap BETWEEN 0 AND 10000 AND c.owner_cap BETWEEN 0 AND 10000
 AND i.discount_total<=(i.subtotal/10000)*(CASE WHEN u.role='owner' THEN c.owner_cap ELSE c.standard_cap END)
 +((i.subtotal%10000)*(CASE WHEN u.role='owner' THEN c.owner_cap ELSE c.standard_cap END))/10000
)
BEGIN SELECT RAISE(ABORT,'billing_issuance_conflict'); END;
