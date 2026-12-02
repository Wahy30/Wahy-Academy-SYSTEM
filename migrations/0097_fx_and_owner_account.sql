-- M32 FX conversion between a USD account and an EGP account, M33 owner current account (drawings, contributions).
-- Accounts and one category (additive). Source types are seeded DISABLED like every other source (same A05 gate).
INSERT INTO ledger_accounts(id,code,label,account_type,active,created_at,created_by,updated_at) VALUES
('la_fx_clearing','fx_clearing','FX conversion clearing','asset',1,'2026-12-01T00:00:00.000Z','system:migration_0097','2026-12-01T00:00:00.000Z'),
('la_owner_current','owner_current','Owner current account','equity',1,'2026-12-01T00:00:00.000Z','system:migration_0097','2026-12-01T00:00:00.000Z'),
('la_fx_difference','fx_difference','FX conversion difference','expense',1,'2026-12-01T00:00:00.000Z','system:migration_0097','2026-12-01T00:00:00.000Z');
INSERT INTO financial_categories(id,code,category_type,created_at,created_by) VALUES
('fc_fx_difference','fx_difference','expense','2026-12-01T00:00:00.000Z','system:migration_0097');
INSERT INTO financial_category_history(id,category_id,version,label,account_id,active,created_at,created_by) VALUES
('fv_fx_difference_1','fc_fx_difference',1,'FX conversion difference (loss, or gain as a credit)','la_fx_difference',1,'2026-12-01T00:00:00.000Z','system:migration_0097');
INSERT INTO financial_source_types(id,code,active,created_at,created_by,updated_at) VALUES
('fs_fx_conversion','fx_conversion',0,'2026-12-01T00:00:00.000Z','system:migration_0097','2026-12-01T00:00:00.000Z'),
('fs_owner_drawing','owner_drawing',0,'2026-12-01T00:00:00.000Z','system:migration_0097','2026-12-01T00:00:00.000Z'),
('fs_owner_contribution','owner_contribution',0,'2026-12-01T00:00:00.000Z','system:migration_0097','2026-12-01T00:00:00.000Z');
