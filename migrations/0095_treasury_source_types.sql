-- M8/M9/M10: explicit owner-entered postings (gateway fee, opening balance, internal transfer).
-- Seeded DISABLED like every other source: the owner switches them on with the same gate as the other ledger sources (A05), so nothing posts on production before that.
INSERT INTO financial_source_types(id,code,active,created_at,created_by,updated_at) VALUES
('fs_gateway_fee','gateway_fee',0,'2026-12-01T00:00:00.000Z','system:migration_0095','2026-12-01T00:00:00.000Z'),
('fs_opening_balance','opening_balance',0,'2026-12-01T00:00:00.000Z','system:migration_0095','2026-12-01T00:00:00.000Z'),
('fs_account_transfer','account_transfer',0,'2026-12-01T00:00:00.000Z','system:migration_0095','2026-12-01T00:00:00.000Z');
